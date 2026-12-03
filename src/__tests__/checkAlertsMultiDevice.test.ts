import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * 이상 알림을 계정의 모든 기기로 보낸다 (2026-12-03).
 * 예전에는 계정당 기기 1대(마지막에 켠 기기)만 받았다.
 */
const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));
vi.mock('web-push', () => ({ default: { sendNotification: mocks.sendNotification, setVapidDetails: mocks.setVapidDetails } }));

import { POST } from '@/app/api/cron/check-alerts/route';
import { resetSupabaseServerClientsForTests } from '@/lib/supabaseServer';

const PHONE = 'https://push.example.test/phone';
const LAPTOP = 'https://push.example.test/laptop';

function makeDb(log: Array<{ delivery_status: string }>, removed: unknown[][], released: string[]) {
  return {
    from: vi.fn((table: string) => {
      if (table === 'push_subscriptions') {
        return {
          select: vi.fn().mockResolvedValue({
            data: [
              { user_id: 'user-1', endpoint: PHONE, subscription: { endpoint: PHONE }, created_at: '2026-10-01T00:00:00Z' },
              { user_id: 'user-1', endpoint: LAPTOP, subscription: { endpoint: LAPTOP }, created_at: '2026-12-02T00:00:00Z' },
            ],
            error: null,
          }),
          delete: vi.fn(() => ({
            eq: vi.fn((column: string, value: unknown) => ({
              in: vi.fn(async (inColumn: string, values: unknown) => { removed.push([column, value, inColumn, values]); return { error: null }; }),
            })),
          })),
        };
      }
      if (table === 'user_portfolios') {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({
              data: [{
                user_id: 'user-1',
                stocks: { investing: [{ symbol: '005930.KS', currency: 'KRW', avgCost: 120_000, shares: 1, targetReturn: 0, stopLoss: 100_000 }], watching: [], sold: [] },
              }],
            }),
          })),
        };
      }
      if (table === 'notification_preferences') {
        return { select: vi.fn(() => ({ in: vi.fn(() => ({ limit: vi.fn().mockResolvedValue({ data: [], error: null }) })) })) };
      }
      if (table === 'stock_listings') {
        return { select: vi.fn(() => ({ in: vi.fn().mockResolvedValue({ data: [] }) })) };
      }
      if (table === 'sent_alerts') {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ data: [] }) })) })),
          upsert: vi.fn((rows: Array<{ symbol: string; alert_type: string }>) => ({ select: vi.fn().mockResolvedValue({ data: rows, error: null }) })),
          delete: vi.fn(() => {
            const chain = { eq: vi.fn((column: string, value: string) => { if (column === 'alert_type') released.push(value); return chain; }) };
            return chain;
          }),
        };
      }
      if (table === 'alert_log') {
        return { insert: vi.fn((rows: Array<{ delivery_status: string }>) => { log.push(...rows); return Promise.resolve({ error: null }); }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  };
}

async function run(sendImpl: (subscription: { endpoint: string }) => Promise<unknown>) {
  const log: Array<{ delivery_status: string }> = [];
  const removed: unknown[][] = [];
  const released: string[] = [];
  mocks.createClient.mockReturnValue(makeDb(log, removed, released));
  mocks.sendNotification.mockImplementation(sendImpl);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('USDKRW=X')) return new Response(null, { status: 503 });
    if (url.includes('005930.KS')) return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 90_000 } }] } }), { status: 200 });
    throw new Error(`Unexpected request: ${url}`);
  }));
  const response = await POST(new NextRequest('http://localhost/api/cron/check-alerts', {
    method: 'POST', headers: { authorization: 'Bearer test-cron-secret' },
  }));
  return { response, body: await response.json() as { sent: number }, log, removed, released };
}

describe('check-alerts — 계정의 모든 기기', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSupabaseServerClientsForTests();
    process.env.CRON_SECRET = 'test-cron-secret';
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
    process.env.VAPID_PRIVATE_KEY = 'test-private-key';
    process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    delete process.env.QSTASH_CURRENT_SIGNING_KEY;
  });

  it('휴대폰과 컴퓨터 모두에 보내고, 한 번 보낸 것으로 기록한다', async () => {
    const { body, log, removed } = await run(async () => ({}));
    expect(mocks.sendNotification.mock.calls.map(call => (call[0] as { endpoint: string }).endpoint).sort()).toEqual([LAPTOP, PHONE]);
    expect(body.sent).toBe(1);
    expect(log.map(row => row.delivery_status)).toEqual(['sent']);
    expect(removed).toEqual([]);
  });

  it('한 기기가 만료돼도 다른 기기가 받으면 보낸 것이고, 만료된 기기만 지운다', async () => {
    const { body, log, removed, released } = await run(async subscription => {
      if (subscription.endpoint === LAPTOP) throw { statusCode: 410 };
      return {};
    });
    expect(body.sent).toBe(1);
    expect(log.map(row => row.delivery_status)).toEqual(['sent']);
    expect(removed).toEqual([['user_id', 'user-1', 'endpoint', [LAPTOP]]]);
    expect(released).toEqual([]);
  });

  it('모든 기기가 일시 오류면 보내지 않은 것으로 되돌려 다음 실행에 다시 보낸다', async () => {
    const { body, log, released } = await run(async () => { throw { statusCode: 503 }; });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
    expect(body.sent).toBe(0);
    expect(log.map(row => row.delivery_status)).toEqual(['failed']);
    expect(released.length).toBeGreaterThan(0);
  });

  it('모든 기기가 만료면 만료로 기록하고 두 기기 행을 지운다', async () => {
    const { body, log, removed } = await run(async () => { throw { statusCode: 410 }; });
    expect(body.sent).toBe(0);
    expect(log.map(row => row.delivery_status)).toEqual(['expired_subscription']);
    expect(removed).toHaveLength(1);
    expect((removed[0][3] as string[]).sort()).toEqual([LAPTOP, PHONE]);
  });
});
