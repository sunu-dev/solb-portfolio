import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ updates: [] as string[], pending: [] as { symbol: string; exchange: string; enrich_attempts: number }[] }));
vi.mock('@/lib/apiRoute', () => ({ defineRoute: ({ handler }: { handler: () => Promise<Response> }) => handler }));
vi.mock('@/lib/supabaseServer', () => ({ requireServiceClient: () => ({
  from: () => {
    let updating = false;
    const query: Record<string, unknown> = {};
    for (const name of ['select', 'is', 'in', 'lt', 'order', 'limit']) query[name] = () => query;
    query.update = () => { updating = true; return query; };
    query.eq = (_: string, value: string) => { if (updating) state.updates.push(value); return query; };
    query.then = (resolve: (result: unknown) => unknown) =>
      Promise.resolve(resolve(updating ? { error: null } : { data: state.pending, error: null }));
    return query;
  },
}) }));
import { GET } from '@/app/api/cron/enrich-listings/route';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('stops starting new rows once 45 seconds have passed, keeping what it saved', async () => {
  vi.stubEnv('FINNHUB_API_KEY', 'test-only');
  state.updates = [];
  state.pending = ['AAA', 'BBB', 'CCC', 'DDD'].map(symbol => ({ symbol, exchange: 'US', enrich_attempts: 0 }));
  let clock = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as unknown as typeof setTimeout);
  // Each Finnhub answer takes 30 seconds.
  vi.stubGlobal('fetch', vi.fn(async () => { clock += 30_000; return Response.json({ marketCapitalization: 10, ipo: '2020-01-01', name: 'Test Inc' }); }));

  const body = await (await GET(new NextRequest('https://example.test/api/cron/enrich-listings'))).json();
  expect(body).toMatchObject({ requested: 4, processed: 2, stoppedEarly: true });
  expect(state.updates).toEqual(['AAA', 'BBB']);
});
