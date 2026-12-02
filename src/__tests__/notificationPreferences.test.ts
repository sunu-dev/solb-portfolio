import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StockItem } from '@/config/constants';

/**
 * 2026-12-01 재감사 #3·#6·N2 — 알림 끄기가 서버 푸시에도 적용되고, 크론이 DB를 읽지 못하면 보내지 않는다.
 */

const dependencyMocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: dependencyMocks.createClient }));
vi.mock('web-push', () => ({
  default: { sendNotification: dependencyMocks.sendNotification, setVapidDetails: dependencyMocks.setVapidDetails },
}));

import {
  DEFAULT_ALERT_PREFS, getAlertPrefs, getAlertPrefsOwner, isAlertCategoryAllowed, isQuietHourKst, normalizeAlertPrefs, setAlertPrefs,
} from '@/utils/alertPrefs';
import { syncAlertPrefsForOwner } from '@/lib/notificationPreferencesCloud';
import { POST as checkAlerts } from '@/app/api/cron/check-alerts/route';
import { GET as monthlyD3 } from '@/app/api/cron/monthly-d3-reminder/route';
import { resetSupabaseServerClientsForTests } from '@/lib/supabaseServer';

const OFF_PRICE = { categories: { price: false }, quiet_hours: false };

describe('알림 설정 값 검증', () => {
  it('모르는 키와 불리언이 아닌 값은 버리고 기본값을 채운다', () => {
    expect(normalizeAlertPrefs({ categories: { price: false, market: 'no', hacked: false }, quietHours: 'yes' })).toEqual({
      categories: { ...DEFAULT_ALERT_PREFS.categories, price: false },
      quietHours: false,
    });
    expect(normalizeAlertPrefs(null)).toEqual(DEFAULT_ALERT_PREFS);
    expect(normalizeAlertPrefs({ categories: [false] })).toEqual(DEFAULT_ALERT_PREFS);
  });

  it('무음 시간대는 한국 시간 22시부터 다음 날 7시 전까지다', () => {
    expect(isQuietHourKst(new Date('2026-12-02T12:59:00Z'))).toBe(false); // 21:59 KST
    expect(isQuietHourKst(new Date('2026-12-02T13:00:00Z'))).toBe(true); // 22:00 KST
    expect(isQuietHourKst(new Date('2026-12-02T21:59:00Z'))).toBe(true); // 06:59 KST
    expect(isQuietHourKst(new Date('2026-12-02T22:00:00Z'))).toBe(false); // 07:00 KST
    const prefs = normalizeAlertPrefs({ categories: { digest: false }, quietHours: true });
    expect(isAlertCategoryAllowed(prefs, 'digest', new Date('2026-12-02T03:00:00Z'))).toBe(false);
    expect(isAlertCategoryAllowed(prefs, 'price', new Date('2026-12-02T03:00:00Z'))).toBe(true);
    expect(isAlertCategoryAllowed(prefs, 'price', new Date('2026-12-02T14:00:00Z'))).toBe(false);
  });
});

describe('계정 값과 이 기기 사본 맞추기', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function cloudClient(row: unknown, options: { readError?: boolean; writeOk?: boolean } = {}) {
    const upsert = vi.fn(() => ({
      select: () => ({ abortSignal: () => Promise.resolve(options.writeOk === false
        ? { data: null, error: { code: '42501' } } : { data: [{ user_id: 'user-a' }], error: null }) }),
    }));
    const client = {
      from: vi.fn(() => ({
        select: () => ({ eq: () => ({ abortSignal: () => ({
          maybeSingle: () => Promise.resolve(options.readError ? { data: null, error: { code: '500' } } : { data: row, error: null }),
        }) }) }),
        upsert,
      })),
    } as unknown as SupabaseClient;
    return { client, upsert };
  }

  it('계정 행이 있으면 계정 값이 이 기기 사본보다 우선한다', async () => {
    setAlertPrefs({ categories: { ...DEFAULT_ALERT_PREFS.categories, market: false } });
    const { client, upsert } = cloudClient(OFF_PRICE);
    const result = await syncAlertPrefsForOwner(client, 'user-a');
    expect(result).toEqual({ ok: true, prefs: normalizeAlertPrefs({ categories: { price: false } }) });
    expect(getAlertPrefs().categories.market).toBe(true);
    expect(getAlertPrefsOwner()).toBe('user-a');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('배포 전에 이 기기에서만 꺼 둔 알림은 계정에 한 번 올린다', async () => {
    setAlertPrefs({ categories: { ...DEFAULT_ALERT_PREFS.categories, price: false } });
    const { client, upsert } = cloudClient(null);
    const result = await syncAlertPrefsForOwner(client, 'user-a');
    expect(result.ok).toBe(true);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect((upsert.mock.calls[0] as unknown[])[0]).toMatchObject({ user_id: 'user-a', categories: { price: false } });
    expect(getAlertPrefsOwner()).toBe('user-a');
  });

  it('다른 계정의 사본은 올리지 않고 기본값으로 되돌린다', async () => {
    setAlertPrefs({ categories: { ...DEFAULT_ALERT_PREFS.categories, price: false } }, 'user-b');
    const { client, upsert } = cloudClient(null);
    const result = await syncAlertPrefsForOwner(client, 'user-a');
    expect(result).toEqual({ ok: true, prefs: DEFAULT_ALERT_PREFS });
    expect(upsert).not.toHaveBeenCalled();
    expect(getAlertPrefs()).toEqual(DEFAULT_ALERT_PREFS);
  });

  it('계정 값을 읽지 못하거나 올리지 못하면 성공으로 보고하지 않는다', async () => {
    setAlertPrefs({ categories: { ...DEFAULT_ALERT_PREFS.categories, price: false } });
    expect((await syncAlertPrefsForOwner(cloudClient(null, { readError: true }).client, 'user-a')).ok).toBe(false);
    expect((await syncAlertPrefsForOwner(cloudClient(null, { writeOk: false }).client, 'user-a')).ok).toBe(false);
    expect(getAlertPrefsOwner()).toBeUndefined();
  });
});

// ─── 크론 ───────────────────────────────────────────────────────────────────

interface DbOptions {
  prefsRows?: unknown[];
  prefsError?: boolean;
  subsError?: boolean;
  sentReadError?: boolean;
  reserveError?: boolean;
  /** 겹친 실행이 이미 잡은 경우처럼, 새로 잡힌 행만 돌려준다. */
  reserveReturns?: Array<{ symbol: string; alert_type: string }>;
  stocks?: StockItem[];
}

function makeDb(options: DbOptions, calls: { deletes: unknown[][]; reserves: unknown[] }) {
  const stocks = options.stocks ?? [{ symbol: 'AAPL', currency: 'USD', avgCost: 100, shares: 1, targetReturn: 0, stopLoss: 90 } as StockItem];
  const generic = () => {
    const chain: Record<string, unknown> = {};
    for (const key of ['select', 'eq', 'in', 'limit', 'order', 'gte', 'lte', 'abortSignal']) chain[key] = vi.fn(() => chain);
    chain.insert = vi.fn().mockResolvedValue({ error: null });
    chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
    return chain;
  };
  return {
    from: vi.fn((table: string) => {
      if (table === 'push_subscriptions') {
        const result = options.subsError ? { data: null, error: { code: '500' } }
          : { data: [{ user_id: 'user-1', subscription: { endpoint: 'https://push.example.test/s' }, created_at: null }], error: null };
        return { select: vi.fn().mockResolvedValue(result), delete: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })) };
      }
      if (table === 'email_subscriptions') {
        return { select: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ data: [], error: null }) })) };
      }
      if (table === 'user_portfolios') {
        return { select: vi.fn(() => ({ in: vi.fn().mockResolvedValue({
          data: [{ user_id: 'user-1', stocks: { investing: stocks, watching: [], sold: [] }, daily_snapshots: [] }], error: null,
        }) })) };
      }
      if (table === 'notification_preferences') {
        return { select: vi.fn(() => ({ in: vi.fn(() => ({ limit: vi.fn().mockResolvedValue(options.prefsError
          ? { data: null, error: { code: 'PGRST205' } }
          : { data: options.prefsRows ?? [], error: null }) })) })) };
      }
      if (table === 'stock_listings') {
        return { select: vi.fn(() => ({ in: vi.fn().mockResolvedValue({ data: [] }) })) };
      }
      if (table === 'sent_alerts') {
        const deleteChain = (args: unknown[]) => {
          const chain = { eq: vi.fn((...more: unknown[]) => { args.push(...more); return chain; }), then: (resolve: (value: unknown) => unknown) => { calls.deletes.push(args); return resolve({ error: null }); } };
          return chain;
        };
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue(options.sentReadError
            ? { data: null, error: { code: '500' } } : { data: [], error: null }) })) })),
          upsert: vi.fn((rows: Array<{ symbol: string; alert_type: string }>) => {
            calls.reserves.push(rows);
            return { select: vi.fn().mockResolvedValue(options.reserveError
              ? { data: null, error: { code: '500' } }
              : { data: options.reserveReturns ?? rows.map(r => ({ symbol: r.symbol, alert_type: r.alert_type })), error: null }) };
          }),
          delete: vi.fn(() => deleteChain([])),
        };
      }
      return generic();
    }),
  };
}

function quoteFetch(price: number) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('USDKRW=X')) return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 1_400 } }] } }));
    if (url.includes('/AAPL?')) return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price } }] } }));
    throw new Error(`Unexpected request: ${url}`);
  });
}

async function runCheckAlerts(options: DbOptions) {
  const calls = { deletes: [] as unknown[][], reserves: [] as unknown[] };
  dependencyMocks.createClient.mockReturnValue(makeDb(options, calls));
  vi.stubGlobal('fetch', quoteFetch(80));
  const response = await checkAlerts(new NextRequest('http://localhost/api/cron/check-alerts', {
    method: 'POST', headers: { authorization: 'Bearer test-cron-secret' },
  }));
  return { response, body: await response.json() as Record<string, unknown>, calls };
}

describe('check-alerts — 설정과 발송 기록을 확인한 뒤에만 보낸다', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    resetSupabaseServerClientsForTests();
    process.env.CRON_SECRET = 'test-cron-secret';
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
    process.env.VAPID_PRIVATE_KEY = 'test-private-key';
    process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    delete process.env.QSTASH_CURRENT_SIGNING_KEY;
    dependencyMocks.sendNotification.mockResolvedValue({});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T03:00:00Z')); // 12:00 KST
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('설정 행이 없으면 기본값(모두 켬)으로 보내고, 보내기 전에 기록을 잡는다', async () => {
    const { response, calls } = await runCheckAlerts({});
    expect(response.status).toBe(200);
    expect(calls.reserves).toHaveLength(1);
    expect(dependencyMocks.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('가격 알림을 끈 계정에는 보내지 않는다', async () => {
    const { response, calls } = await runCheckAlerts({ prefsRows: [{ user_id: 'user-1', ...OFF_PRICE }] });
    expect(response.status).toBe(200);
    expect(calls.reserves).toHaveLength(0);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('무음 시간대를 켠 계정에는 한국 시간 밤에 보내지 않는다', async () => {
    vi.setSystemTime(new Date('2026-12-02T14:00:00Z')); // 23:00 KST
    await runCheckAlerts({ prefsRows: [{ user_id: 'user-1', categories: {}, quiet_hours: true }] });
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('설정을 읽지 못하면 아무에게도 보내지 않고 503', async () => {
    const { response } = await runCheckAlerts({ prefsError: true });
    expect(response.status).toBe(503);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('구독 목록을 읽지 못하면 0명/200이 아니라 503', async () => {
    const { response, body } = await runCheckAlerts({ subsError: true });
    expect(response.status).toBe(503);
    expect(body.error).toBe('push_subscriptions_unavailable');
  });

  it('오늘 발송 기록을 읽지 못하면 보내지 않는다', async () => {
    const { response, body } = await runCheckAlerts({ sentReadError: true });
    expect(response.status).toBe(200);
    expect(body.held).toBe(1);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('발송 기록을 먼저 잡지 못하면 보내지 않는다', async () => {
    const { body } = await runCheckAlerts({ reserveError: true });
    expect(body.held).toBe(1);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('겹친 실행이 이미 잡은 알림은 다시 보내지 않는다', async () => {
    await runCheckAlerts({ reserveReturns: [] });
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('일시적인 발송 실패면 잡아 둔 기록을 풀어 다음 실행이 다시 시도하게 한다', async () => {
    dependencyMocks.sendNotification.mockRejectedValue(Object.assign(new Error('gateway'), { statusCode: 502 }));
    const { calls } = await runCheckAlerts({});
    expect(calls.deletes).toHaveLength(1);
    expect(calls.deletes[0]).toEqual(expect.arrayContaining(['user_id', 'user-1', 'symbol', 'AAPL', 'alert_type', 'stoploss-price']));
  });
});

describe('monthly-d3-reminder — 정기 알림 설정을 따른다', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    resetSupabaseServerClientsForTests();
    process.env.CRON_SECRET = 'test-cron-secret';
    process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    dependencyMocks.sendNotification.mockResolvedValue({});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T11:00:00Z')); // 12/28 20:00 KST = 월말 D-3
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function runD3(options: DbOptions) {
    const calls = { deletes: [] as unknown[][], reserves: [] as unknown[] };
    dependencyMocks.createClient.mockReturnValue(makeDb(options, calls));
    const response = await monthlyD3(new NextRequest('http://localhost/api/cron/monthly-d3-reminder', {
      headers: { authorization: 'Bearer test-cron-secret' },
    }));
    return { response, body: await response.json() as Record<string, unknown> };
  }

  it('설정 행이 없으면 보낸다', async () => {
    const { response, body } = await runD3({});
    expect(response.status).toBe(200);
    expect(body.sent).toBe(1);
  });

  it('정기 알림을 끈 계정에는 푸시하지 않는다', async () => {
    const { response, body } = await runD3({ prefsRows: [{ user_id: 'user-1', categories: { digest: false }, quiet_hours: false }] });
    expect(response.status).toBe(200);
    expect(body.skippedByPrefs).toBe(1);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('설정을 읽지 못하면 푸시를 보류하고 200이 아니다', async () => {
    const { response } = await runD3({ prefsError: true });
    expect(response.status).toBe(503);
    expect(dependencyMocks.sendNotification).not.toHaveBeenCalled();
  });

  it('구독 목록을 읽지 못하면 구독자 없음이 아니라 503', async () => {
    const { response, body } = await runD3({ subsError: true });
    expect(response.status).toBe(503);
    expect(body.note).toBeUndefined();
  });
});
