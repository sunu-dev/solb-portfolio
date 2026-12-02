import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { analysisDailyLimitFrom, resetAiDailyLimitCache, resolveAnalysisDailyLimit } from '@/lib/aiDailyLimit';

const base = { fallback: 10, totalCap: 250 };
// 2026-12-02 운영 값: 베타 10 · 일반 20 · 관리자 0(무제한), 모드 beta
const prod = { service_mode: 'beta', ai_beta_limit: '10', ai_daily_limit: '20', ai_admin_limit: '0' };

describe('관리자 화면 AI 하루 횟수 판정', () => {
  it('베타·대기자·점검 모드 회원은 베타 유저 한도, 오픈 모드 회원은 일반 유저 한도', () => {
    expect(analysisDailyLimitFrom(prod, { ...base, isAdmin: false })).toBe(10);
    expect(analysisDailyLimitFrom({ ...prod, service_mode: 'waitlist' }, { ...base, isAdmin: false })).toBe(10);
    expect(analysisDailyLimitFrom({ ...prod, service_mode: 'open' }, { ...base, isAdmin: false })).toBe(20);
  });

  it('관리자 0은 개인 한도 없음이지만 전체 일일 상한은 넘지 않는다', () => {
    expect(analysisDailyLimitFrom(prod, { ...base, isAdmin: true })).toBe(250);
    expect(analysisDailyLimitFrom({ ...prod, ai_admin_limit: '30' }, { ...base, isAdmin: true })).toBe(30);
    expect(analysisDailyLimitFrom({ ...prod, ai_admin_limit: '9999' }, { ...base, isAdmin: true })).toBe(250);
  });

  it('관리자가 낮추면 그대로 적용하고 회원 0은 그날 질문을 쉬게 한다', () => {
    expect(analysisDailyLimitFrom({ ...prod, ai_beta_limit: '2' }, { ...base, isAdmin: false })).toBe(2);
    expect(analysisDailyLimitFrom({ ...prod, ai_beta_limit: '0' }, { ...base, isAdmin: false })).toBe(0);
  });

  it('값이 없거나 이상하면 환경값 기본 한도로 돌아가고 늘리지 않는다', () => {
    for (const bad of ['', ' ', '-3', '2.5', 'ten', null, undefined, {}]) {
      expect(analysisDailyLimitFrom({ ...prod, ai_beta_limit: bad }, { ...base, isAdmin: false })).toBe(10);
    }
    expect(analysisDailyLimitFrom(null, { ...base, isAdmin: false })).toBe(10);
    expect(analysisDailyLimitFrom(null, { ...base, isAdmin: true })).toBe(10);
    expect(analysisDailyLimitFrom({ ...prod, ai_admin_limit: 'x' }, { ...base, isAdmin: true })).toBe(10);
  });
});

describe('설정 읽기', () => {
  beforeEach(() => { resetAiDailyLimitCache(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  const clientWith = (result: () => Promise<{ data: unknown; error: unknown }>) => {
    const read = vi.fn(result);
    const client = { from: () => ({ select: () => ({ in: () => ({ abortSignal: read }) }) }) } as unknown as SupabaseClient;
    return { client, read };
  };

  it('app_config의 값을 읽어 쓰고 1분 동안은 다시 읽지 않는다', async () => {
    const { client, read } = clientWith(async () => ({
      data: Object.entries({ ...prod, ai_beta_limit: '3' }).map(([key, value]) => ({ key, value })), error: null,
    }));
    expect(await resolveAnalysisDailyLimit(client, { ...base, isAdmin: false, now: 1_000 })).toBe(3);
    expect(await resolveAnalysisDailyLimit(client, { ...base, isAdmin: false, now: 30_000 })).toBe(3);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await resolveAnalysisDailyLimit(client, { ...base, isAdmin: false, now: 62_000 })).toBe(3);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('읽기 실패나 서버 키 없음은 기본 한도로 돌아가고 실패를 캐시하지 않는다', async () => {
    const { client, read } = clientWith(async () => ({ data: null, error: { message: 'down' } }));
    expect(await resolveAnalysisDailyLimit(client, { ...base, isAdmin: false, now: 1_000 })).toBe(10);
    expect(await resolveAnalysisDailyLimit(client, { ...base, isAdmin: false, now: 2_000 })).toBe(10);
    expect(read).toHaveBeenCalledTimes(2);
    expect(await resolveAnalysisDailyLimit(null, { ...base, isAdmin: true })).toBe(10);
  });
});
