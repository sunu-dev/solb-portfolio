import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { betaSeatCheck } from '@/lib/betaSeats';

type Fake = { config?: Record<string, string> | 'error'; mine?: boolean | 'error'; taken?: number | 'error' };

function fakeClient({ config = {}, mine = false, taken = 0 }: Fake) {
  return {
    from: (table: string) => {
      if (table === 'app_config') {
        return { select: () => ({ in: () => ({ abortSignal: async () => config === 'error'
          ? { data: null, error: { message: 'down' } }
          : { data: Object.entries(config).map(([key, value]) => ({ key, value })), error: null } }) }) };
      }
      const filters: string[] = [];
      const query = {
        select: () => query,
        eq: (field: string) => { filters.push(field); return query; },
        limit: () => query,
        abortSignal: () => filters.includes('used_by') ? query : Promise.resolve(taken === 'error'
          ? { count: null, error: { message: 'down' } } : { count: taken, error: null }),
        maybeSingle: async () => mine === 'error' ? { data: null, error: { message: 'down' } } : { data: mine ? { id: 'u' } : null, error: null },
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

describe('베타 정원', () => {
  it('오픈 모드나 0(무제한)이면 세지 않는다', async () => {
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'open', beta_max_users: '1' }, taken: 99 }), 'u')).toBe('ok');
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '0' }, taken: 99 }), 'u')).toBe('ok');
  });
  it('베타·대기자 모드에서 가입 기록 수가 정원에 닿으면 새 등록을 막는다', async () => {
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '50' }, taken: 49 }), 'u')).toBe('ok');
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '50' }, taken: 50 }), 'u')).toBe('full');
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'waitlist', beta_max_users: '5' }, taken: 7 }), 'u')).toBe('full');
  });
  it('이미 등록한 계정의 재시도는 정원과 무관하게 통과한다', async () => {
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '5' }, mine: true, taken: 9 }), 'u')).toBe('ok');
  });
  it('설정이나 기록을 읽지 못하면 등록을 열지 않는다', async () => {
    expect(await betaSeatCheck(fakeClient({ config: 'error' }), 'u')).toBe('unavailable');
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '5' }, mine: 'error' }), 'u')).toBe('unavailable');
    expect(await betaSeatCheck(fakeClient({ config: { service_mode: 'beta', beta_max_users: '5' }, taken: 'error' }), 'u')).toBe('unavailable');
  });
});
