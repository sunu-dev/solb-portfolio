import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isAdminIdentity, type AdminIdentity } from '@/lib/adminAuth';
import { withAbortDeadline } from '@/lib/withAbortDeadline';

/**
 * 초대제 베타 입장 판정 — **서버 전용 SSOT**.
 *
 * 2026-12-01 재감사 N1: 초대 여부를 클라이언트만 확인했고, 클라이언트는 본인이 쓸 수 있는
 * `user_portfolios.invited_by_code`에 아무 값만 있으면 통과시켰다. 카카오 로그인만으로 전체 서비스와
 * AI 일일 예산을 쓸 수 있었다.
 *
 * 이제 초대 기록은 서버 가입 함수만 쓴다(migration 20261202000100). 이 모듈은 그 기록과 서비스 모드를
 * 서버에서 읽어 판정하고, 비용 API와 `/api/me/access`(화면 진입 판정)가 같은 결과를 쓴다.
 *
 * 판정 순서
 *  1. 관리자(adminAuth 허용목록) → 허용. 입출력 없음.
 *  2. 초대 기록이 있으면 → 허용. 서비스 모드를 읽지 못해도 기존 회원은 막지 않는다.
 *  3. 서비스 모드가 beta가 아니거나 invite_required가 'false' → 허용(공개 모드, 기존 클라이언트 규칙과 동일).
 *  4. beta + invite_required 'true' + 초대 기록 없음 → required(403).
 *  5. 그 밖에 확인하지 못한 경우 → unavailable(503). 설정 조회 실패를 공개 모드로 간주하지 않는다.
 */

export type InviteAdmission =
  | { status: 'allowed'; reason: 'admin' | 'invited' | 'open' }
  | { status: 'required' }
  | { status: 'unavailable'; reason: 'storage' | 'invitation' | 'config' };

export const INVITE_READ_DEADLINE_MS = 3000;

type Read<T> = { ok: true; value: T } | { ok: false };

async function readInvitation(client: SupabaseClient, userId: string): Promise<Read<boolean>> {
  try {
    const { data, error } = await withAbortDeadline(signal => client
      .from('user_portfolios')
      .select('invited_by_code')
      .eq('user_id', userId)
      .abortSignal(signal)
      .maybeSingle(), INVITE_READ_DEADLINE_MS);
    if (error) return { ok: false };
    const code = (data as { invited_by_code?: unknown } | null)?.invited_by_code;
    if (typeof code === 'string' && code.trim().length > 0) {
      // Rows written before the write guard may hold a self-made value. Only a code that was actually issued counts;
      // anything else falls through to the signup-use check below.
      const { data: issued, error: issuedError } = await withAbortDeadline(signal => client
        .from('codes')
        .select('code')
        .eq('code', code.trim().toUpperCase())
        .limit(1)
        .abortSignal(signal)
        .maybeSingle(), INVITE_READ_DEADLINE_MS);
      if (issuedError) return { ok: false };
      if (issued) return { ok: true, value: true };
    }
    // '전체 초기화' deletes the user's portfolio row, invitation included, and apply_signup_code then refuses the
    // same code again. The signup use row is written only by that server function (users have no insert policy),
    // so it proves the invitation on its own.
    const { data: use, error: useError } = await withAbortDeadline(signal => client
      .from('code_uses')
      .select('id')
      .eq('used_by', userId)
      .eq('context', 'signup')
      .limit(1)
      .abortSignal(signal)
      .maybeSingle(), INVITE_READ_DEADLINE_MS);
    if (useError) return { ok: false };
    return { ok: true, value: !!use };
  } catch {
    return { ok: false };
  }
}

/** true = 초대 필요, false = 공개. 알 수 없는 값은 실패로 돌려 닫는다. */
async function readInviteRequired(client: SupabaseClient): Promise<Read<boolean>> {
  try {
    const { data, error } = await withAbortDeadline(signal => client
      .from('app_config')
      .select('key, value')
      .in('key', ['service_mode', 'invite_required'])
      .abortSignal(signal), INVITE_READ_DEADLINE_MS);
    if (error || !Array.isArray(data)) return { ok: false };
    const config = new Map<string, unknown>();
    for (const row of data as { key?: unknown; value?: unknown }[]) {
      if (typeof row?.key === 'string') config.set(row.key, row.value);
    }
    const mode = config.get('service_mode');
    if (typeof mode !== 'string') return { ok: false };
    if (mode !== 'beta') return { ok: true, value: false };
    const required = config.get('invite_required');
    if (required === 'false') return { ok: true, value: false };
    if (required === 'true') return { ok: true, value: true };
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function unavailable(reason: 'storage' | 'invitation' | 'config'): InviteAdmission {
  // 열거값만 남긴다. 계정·토큰·DB 응답은 기록하지 않는다.
  console.warn('[invite-admission]', JSON.stringify({ outcome: 'unavailable', reason }));
  return { status: 'unavailable', reason };
}

export async function checkInviteAdmission(
  client: SupabaseClient | null,
  user: AdminIdentity,
): Promise<InviteAdmission> {
  if (isAdminIdentity(user)) return { status: 'allowed', reason: 'admin' };
  if (!client) return unavailable('storage');
  if (!user.id) return { status: 'required' };

  const [invitation, inviteRequired] = await Promise.all([
    readInvitation(client, user.id),
    readInviteRequired(client),
  ]);
  if (invitation.ok && invitation.value) return { status: 'allowed', reason: 'invited' };
  if (!inviteRequired.ok) return unavailable('config');
  if (!inviteRequired.value) return { status: 'allowed', reason: 'open' };
  if (!invitation.ok) return unavailable('invitation');
  return { status: 'required' };
}

export const INVITE_REQUIRED_MESSAGE = '초대받은 회원만 이용할 수 있는 베타 기간이에요. 초대 코드를 등록한 뒤 이용해 주세요.';
export const INVITE_UNAVAILABLE_MESSAGE = '초대 확인을 마치지 못했어요. 잠시 후 다시 시도해 주세요.';

/** 비용 API 공통 거절 응답. 허용이면 null. 쿼터·레이트리밋·모델 호출보다 먼저 쓴다. */
export function inviteAdmissionDenied(outcome: InviteAdmission): NextResponse | null {
  if (outcome.status === 'allowed') return null;
  const headers = { 'Cache-Control': 'private, no-store' };
  if (outcome.status === 'required') {
    return NextResponse.json({ error: INVITE_REQUIRED_MESSAGE, code: 'invite_required', inviteRequired: true },
      { status: 403, headers });
  }
  return NextResponse.json({ error: INVITE_UNAVAILABLE_MESSAGE, code: 'invite_check_unavailable' },
    { status: 503, headers: { ...headers, 'Retry-After': '5' } });
}
