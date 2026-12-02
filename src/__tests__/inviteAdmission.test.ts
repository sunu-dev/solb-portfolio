import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkInviteAdmission, inviteAdmissionDenied, INVITE_READ_DEADLINE_MS } from '@/lib/inviteAdmission';

type Result = { data: unknown; error: { code?: string; message?: string } | null };
type Reply = Result | Promise<Result>;

const noSignupUse = (): Result => ({ data: null, error: null });

const issuedCode = (): Result => ({ data: { code: 'JOOBI-1234ABCD' }, error: null });

/** Fake service client: one reply each for the invitation row, app_config, the issued-code lookup and the signup-code use. */
function fakeClient(invitation: () => Reply, config: () => Reply, signupUse: () => Reply = noSignupUse, issued: () => Reply = issuedCode) {
  const tables: string[] = [];
  const filters: unknown[][] = [];
  const signals: AbortSignal[] = [];
  const client = {
    from: vi.fn((table: string) => {
      tables.push(table);
      const query = {
        select: () => query,
        eq: (...args: unknown[]) => { filters.push(['eq', ...args]); return query; },
        in: (...args: unknown[]) => { filters.push(['in', ...args]); return query; },
        limit: () => query,
        abortSignal: (signal: AbortSignal) => {
          signals.push(signal);
          if (table === 'app_config') return config();
          if (table === 'code_uses') return { maybeSingle: signupUse };
          if (table === 'codes') return { maybeSingle: issued };
          return { maybeSingle: invitation };
        },
      };
      return query;
    }),
  } as unknown as SupabaseClient;
  return { client, tables, filters, signals };
}

const config = (service_mode: unknown, invite_required?: unknown) => (): Result => ({
  data: [
    ...(service_mode === undefined ? [] : [{ key: 'service_mode', value: service_mode }]),
    ...(invite_required === undefined ? [] : [{ key: 'invite_required', value: invite_required }]),
  ],
  error: null,
});
const invited = (code: unknown) => (): Result => ({ data: code === undefined ? null : { invited_by_code: code }, error: null });
const failed = (): Result => ({ data: null, error: { code: '57014', message: 'private db details' } });
const never = () => new Promise<Result>(() => {});
const beta = config('beta', 'true');
const user = { id: 'user-1', email: 'member@example.test' };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubEnv('ADMIN_EMAILS', 'operator@example.test');
  vi.stubEnv('ADMIN_IDS', 'admin-id-1');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('초대제 베타 서버 판정', () => {
  it('초대 기록이 있는 본인은 허용하고, 검증된 신원의 행만 읽는다', async () => {
    const s = fakeClient(invited('JOOBI-1234ABCD'), beta);
    expect(await checkInviteAdmission(s.client, user)).toEqual({ status: 'allowed', reason: 'invited' });
    expect(s.tables.sort()).toEqual(['app_config', 'codes', 'user_portfolios']);
    expect(s.filters).toContainEqual(['eq', 'code', 'JOOBI-1234ABCD']);
    expect(s.filters).toContainEqual(['eq', 'user_id', 'user-1']);
    expect(s.filters).toContainEqual(['in', 'key', ['service_mode', 'invite_required']]);
  });

  it('초대 기록이 없는 사용자는 베타 초대 필수 모드에서 required', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), beta).client, user)).toEqual({ status: 'required', mode: 'beta' });
    expect(await checkInviteAdmission(fakeClient(invited(null), beta).client, user)).toEqual({ status: 'required', mode: 'beta' });
  });

  it('차단 전에 직접 써 넣은 가짜 초대 값은 발급된 코드가 아니면 인정하지 않는다', async () => {
    const forged = fakeClient(invited('SELF-MADE'), beta, noSignupUse, () => ({ data: null, error: null }));
    expect(await checkInviteAdmission(forged.client, user)).toEqual({ status: 'required', mode: 'beta' });
    expect(forged.filters).toContainEqual(['eq', 'code', 'SELF-MADE']);
    // 같은 계정에 서버 가입 기록이 있으면 여전히 초대 회원이다.
    const repaired = fakeClient(invited('SELF-MADE'), beta, () => ({ data: { id: 'use-1' }, error: null }), () => ({ data: null, error: null }));
    expect(await checkInviteAdmission(repaired.client, user)).toEqual({ status: 'allowed', reason: 'invited' });
    // 발급 코드 조회가 실패하면 초대 필수 모드에서 닫는다.
    expect(await checkInviteAdmission(fakeClient(invited('JOOBI-1234ABCD'), beta, noSignupUse, failed).client, user))
      .toEqual({ status: 'unavailable', reason: 'invitation' });
  });

  it('전체 초기화로 초대 기록 칸이 지워져도 서버가 남긴 가입 코드 사용 기록이 있으면 허용한다', async () => {
    const s = fakeClient(invited(undefined), beta, () => ({ data: { id: 'use-1' }, error: null }));
    expect(await checkInviteAdmission(s.client, user)).toEqual({ status: 'allowed', reason: 'invited' });
    expect(s.tables).toContain('code_uses');
    expect(s.filters).toContainEqual(['eq', 'used_by', 'user-1']);
    expect(s.filters).toContainEqual(['eq', 'context', 'signup']);
  });

  it('가입 코드 사용 기록을 읽지 못하면 초대 필수 모드에서 닫는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), beta, failed).client, user))
      .toEqual({ status: 'unavailable', reason: 'invitation' });
  });

  it('공백뿐인 값이나 문자열이 아닌 값은 초대 증거로 보지 않는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited('   '), beta).client, user)).toEqual({ status: 'required', mode: 'beta' });
    expect(await checkInviteAdmission(fakeClient(invited(true), beta).client, user)).toEqual({ status: 'required', mode: 'beta' });
  });

  it('관리자 허용목록(이메일·ID)은 DB를 읽지 않고 면제한다', async () => {
    const s = fakeClient(invited(undefined), beta);
    expect(await checkInviteAdmission(s.client, { id: 'user-2', email: 'Operator@Example.test' }))
      .toEqual({ status: 'allowed', reason: 'admin' });
    expect(await checkInviteAdmission(null, { id: 'admin-id-1', email: null }))
      .toEqual({ status: 'allowed', reason: 'admin' });
    expect(s.client.from).not.toHaveBeenCalled();
  });

  it('대기자 모드는 초대 필수 스위치와 상관없이 새 가입을 막고 초대받은 회원만 들인다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('waitlist', 'false')).client, user))
      .toEqual({ status: 'required', mode: 'waitlist' });
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('waitlist')).client, user))
      .toEqual({ status: 'required', mode: 'waitlist' });
    expect((await checkInviteAdmission(fakeClient(invited('LEGIT-1'), config('waitlist', 'false')).client, user)).status)
      .not.toBe('required');
  });

  it('점검 모드는 초대받은 회원도 쉬게 하고 관리자만 들인다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('maintenance')).client, user))
      .toEqual({ status: 'maintenance' });
    expect(await checkInviteAdmission(fakeClient(invited('LEGIT-1'), config('maintenance', 'true')).client, user))
      .toEqual({ status: 'maintenance' });
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('maintenance')).client,
      { id: 'someone', email: 'operator@example.test' })).toEqual({ status: 'allowed', reason: 'admin' });
  });

  it('모르는 모드 값은 공개로 보지 않는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('closed', 'false')).client, user))
      .toEqual({ status: 'unavailable', reason: 'config' });
  });

  it('초대 필수가 꺼졌거나 베타가 아닌 모드는 초대 없이 허용한다 (기존 화면 규칙과 동일)', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('beta', 'false')).client, user))
      .toEqual({ status: 'allowed', reason: 'open' });
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('open', 'true')).client, user))
      .toEqual({ status: 'allowed', reason: 'open' });
    // 초대 행을 읽지 못해도 공개 모드면 초대가 필요 없다.
    expect(await checkInviteAdmission(fakeClient(failed, config('open')).client, user))
      .toEqual({ status: 'allowed', reason: 'open' });
  });

  it('설정 조회 실패는 공개 모드로 간주하지 않고 닫는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), failed).client, user))
      .toEqual({ status: 'unavailable', reason: 'config' });
  });

  it('설정 행이 없거나 값이 이상하면 닫는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config(undefined)).client, user))
      .toEqual({ status: 'unavailable', reason: 'config' });
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('beta')).client, user))
      .toEqual({ status: 'unavailable', reason: 'config' });
    expect(await checkInviteAdmission(fakeClient(invited(undefined), config('beta', 'TRUE')).client, user))
      .toEqual({ status: 'unavailable', reason: 'config' });
  });

  it('설정 조회가 실패해도 초대받은 회원은 막지 않는다', async () => {
    expect(await checkInviteAdmission(fakeClient(invited('JOOBI-1234ABCD'), failed).client, user))
      .toEqual({ status: 'allowed', reason: 'invited' });
  });

  it('초대 필수인데 초대 행을 읽지 못하면 required로 오인하지 않고 unavailable', async () => {
    expect(await checkInviteAdmission(fakeClient(failed, beta).client, user))
      .toEqual({ status: 'unavailable', reason: 'invitation' });
  });

  it('서버 키가 없으면 관리자 외에는 닫는다', async () => {
    expect(await checkInviteAdmission(null, user)).toEqual({ status: 'unavailable', reason: 'storage' });
  });

  it('조회가 멈추면 마감 시간에 요청을 취소하고 닫는다', async () => {
    vi.useFakeTimers();
    const s = fakeClient(never, never);
    const pending = checkInviteAdmission(s.client, user);
    await vi.advanceTimersByTimeAsync(INVITE_READ_DEADLINE_MS);
    expect(await pending).toEqual({ status: 'unavailable', reason: 'config' });
    expect(s.signals).toHaveLength(2);
    expect(s.signals.every(signal => signal.aborted)).toBe(true);
  });

  it('조회 실패 로그에는 열거값만 남기고 DB 오류 원문·계정을 남기지 않는다', async () => {
    await checkInviteAdmission(fakeClient(failed, failed).client, user);
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain('unavailable');
    expect(logged).not.toContain('private db details');
    expect(logged).not.toContain('user-1');
    expect(logged).not.toContain('member@example.test');
  });
});

describe('비용 API 공통 거절 응답', () => {
  it('허용이면 응답을 만들지 않는다', () => {
    expect(inviteAdmissionDenied({ status: 'allowed', reason: 'invited' })).toBeNull();
  });
  it('미초대는 403 invite_required와 한국어 안내', async () => {
    const response = inviteAdmissionDenied({ status: 'required', mode: 'beta' })!;
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = await response.json();
    expect(body).toMatchObject({ code: 'invite_required', inviteRequired: true });
    expect(body.error).toContain('초대 코드');
  });
  it('점검 모드는 503 service_maintenance', async () => {
    const response = inviteAdmissionDenied({ status: 'maintenance' })!;
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'service_maintenance' });
  });
  it('확인 불가는 503 invite_check_unavailable', async () => {
    const response = inviteAdmissionDenied({ status: 'unavailable', reason: 'config' })!;
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toMatchObject({ code: 'invite_check_unavailable' });
  });
});

// The behaviour itself is proven on a throwaway PostgreSQL with supabase/tests/invite_code_write_guard.sql.
// This keeps the declaration from silently drifting. SQL sources are not shipped with the Vercel app
// (.vercelignore), and a skipped describe body still runs while tests are collected, so read the file inside each test.
const migrationSql = () => readFileSync('supabase/migrations/20261202000100_invite_code_write_guard.sql', 'utf8');
describe.skipIf(process.env.VERCEL === '1')('초대 기록 쓰기 보호 migration', () => {
  it('브라우저 역할의 초대 기록 쓰기를 트리거로 거절하고 서버 역할만 통과시킨다', () => {
    const sql = migrationSql();
    expect(sql).toContain('before insert or update on public.user_portfolios');
    expect(sql).toContain("current_user = 'service_role'");
    expect(sql).toContain('new.invited_by_code is distinct from old.invited_by_code');
    expect(sql).toContain("errcode = '42501'");
    expect(sql).toContain('security invoker');
  });
  it('반복 적용 가능하고 거절을 조용한 값 복원으로 바꾸지 않는다', () => {
    const sql = migrationSql();
    expect(sql).toContain('drop trigger if exists user_portfolios_invitation_guard');
    expect(sql).toContain('create or replace function public.guard_user_portfolio_invitation()');
    expect(sql).toContain('add column if not exists invited_by_code');
    expect(sql).not.toMatch(/new\.invited_by_code\s*:=/);
    expect(sql).not.toMatch(/\b(delete|truncate)\b/i);
  });
});
