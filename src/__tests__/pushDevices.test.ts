import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { classifyPushError, earliestDeviceAt, groupDevicesByUser, sendToDevices, type PushDevice } from '@/lib/pushDevices';

const device = (endpoint: string, createdAt: string | null = null): PushDevice => ({
  endpoint, subscription: { endpoint, keys: { p256dh: 'k', auth: 'a' } }, createdAt,
});

function fakeDb() {
  const removed: unknown[][] = [];
  const db = {
    from: (table: string) => ({
      delete: () => ({
        eq: (column: string, value: unknown) => ({
          in: async (inColumn: string, values: unknown) => { removed.push([table, column, value, inColumn, values]); return { error: null }; },
        }),
      }),
    }),
  };
  return { db: db as unknown as SupabaseClient, removed };
}

describe('계정 하나의 여러 기기', () => {
  it('계정별로 묶고 같은 주소는 한 번만, 주소 없는 행은 뺀다', () => {
    const byUser = groupDevicesByUser([
      { user_id: 'u1', endpoint: 'https://p/a', subscription: { endpoint: 'https://p/a' }, created_at: '2026-12-01T00:00:00Z' },
      { user_id: 'u1', endpoint: 'https://p/b', subscription: { endpoint: 'https://p/b' }, created_at: '2026-11-20T00:00:00Z' },
      { user_id: 'u2', endpoint: 'https://p/a', subscription: { endpoint: 'https://p/a' } },
      { user_id: 'u2', endpoint: null, subscription: { endpoint: 'https://p/c' } },
      { user_id: 'u3', subscription: { keys: {} } },
      { user_id: null, endpoint: 'https://p/d', subscription: { endpoint: 'https://p/d' } },
    ]);
    expect(byUser.get('u1')?.map(d => d.endpoint)).toEqual(['https://p/a', 'https://p/b']);
    expect(byUser.get('u2')?.map(d => d.endpoint)).toEqual(['https://p/c']);
    expect(byUser.has('u3')).toBe(false);
  });

  it('신규 7일 기준은 가장 먼저 켠 기기 시각 — 기기를 더 켜도 다시 시작하지 않는다', () => {
    expect(earliestDeviceAt([device('a', '2026-12-01T00:00:00Z'), device('b', '2026-11-20T00:00:00Z'), device('c', null)])).toBe('2026-11-20T00:00:00Z');
    expect(earliestDeviceAt([device('a', null)])).toBeNull();
  });

  it('실패를 만료·다시 보낼 수 있음·거절·모름으로 나눈다', () => {
    expect(classifyPushError({ statusCode: 410 }).outcome).toBe('expired');
    expect(classifyPushError({ statusCode: 404 }).outcome).toBe('expired');
    expect(classifyPushError({ statusCode: 429 }).outcome).toBe('retryable');
    expect(classifyPushError({ statusCode: 503 }).outcome).toBe('retryable');
    expect(classifyPushError({ statusCode: 403 }).outcome).toBe('rejected');
    expect(classifyPushError(new Error('timeout')).outcome).toBe('unknown');
  });

  it('모든 기기에 보내고, 만료된 기기의 행만 그 계정 범위에서 지운다', async () => {
    const { db, removed } = fakeDb();
    const send = vi.fn(async (subscription: { endpoint: string }) => {
      if (subscription.endpoint === 'https://p/old') throw { statusCode: 410 };
      if (subscription.endpoint === 'https://p/busy') throw { statusCode: 503 };
    });
    const result = await sendToDevices(db, 'u1', [device('https://p/phone'), device('https://p/old'), device('https://p/busy')], '{}', undefined, send);
    expect(send).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ devices: 3, sent: 1, expired: 1, retryable: 1, rejected: 0, unknown: 0 });
    expect(removed).toEqual([['push_subscriptions', 'user_id', 'u1', 'endpoint', ['https://p/old']]]);
  });

  it('기기가 모두 만료면 sent 0·expired 전부, 정리 실패가 결과를 바꾸지 않는다', async () => {
    const db = { from: () => ({ delete: () => ({ eq: () => ({ in: async () => { throw new Error('down'); } }) }) }) } as unknown as SupabaseClient;
    const result = await sendToDevices(db, 'u1', [device('https://p/a'), device('https://p/b')], '{}', undefined, async () => { throw { statusCode: 410 }; });
    expect(result).toMatchObject({ devices: 2, sent: 0, expired: 2, firstErrorCode: 410 });
  });
});
