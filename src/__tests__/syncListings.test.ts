import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Row = { symbol: string; exchange: string; status: string };
type Catalog = { stocks: { symbol: string; description: string; sourceFile: string }[]; sources: { file: string; fallback: boolean }[] };
const state = vi.hoisted(() => ({ rows: [] as Row[], writes: [] as { op: string; rows: unknown }[], failWrite: false,
  catalog: null as Catalog | Error | null }));
vi.mock('@/lib/stockCatalog', () => ({ getStockCatalog: async () => {
  if (state.catalog instanceof Error) throw state.catalog;
  return state.catalog;
} }));
vi.mock('@/lib/apiRoute', () => ({ defineRoute: ({ handler }: { handler: () => Promise<Response> }) => handler }));
vi.mock('@/lib/supabaseServer', () => ({ requireServiceClient: () => ({
  from: () => {
    let op = 'select';
    let value: unknown;
    let take = Infinity;
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      select: () => query,
      order: () => query,
      limit: (n: number) => { take = n; return query; },
      gt: (_: string, cursor: string) => { filters.push(row => row.symbol > cursor); return query; },
      in: (_: string, symbols: string[]) => { filters.push(row => symbols.includes(row.symbol)); return query; },
      neq: (_: string, status: string) => { filters.push(row => row.status !== status); return query; },
      eq: (_: string, status: string) => { filters.push(row => row.status === status); return query; },
      insert: (rows: unknown) => { op = 'insert'; value = rows; return query; },
      update: (patch: unknown) => { op = 'update'; value = patch; return query; },
      then: (resolve: (result: unknown) => unknown) => {
        const rows = state.rows.filter(row => filters.every(filter => filter(row)))
          .sort((a, b) => a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0).slice(0, take);
        if (op !== 'select') state.writes.push({ op, rows: op === 'insert' ? value : { value, symbols: rows.map(row => row.symbol) } });
        return Promise.resolve(resolve({ data: op === 'select' ? rows : null, error: op !== 'select' && state.failWrite ? { message: 'test failure' } : null }));
      },
    };
    return query;
  },
}) }));
import { GET } from '@/app/api/cron/sync-listings/route';
const run = () => GET(new NextRequest('https://example.test/api/cron/sync-listings'));

let snapshots: Record<string, unknown>;
beforeEach(() => {
  state.rows = []; state.writes = []; state.failWrite = false;
  state.catalog = korea([], { fallback: true });
  snapshots = { US: [] };
  vi.stubEnv('FINNHUB_API_KEY', 'test-only');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.startsWith('https://finnhub.io/')) return Response.json({ ok: true });
    const value = snapshots[new URL(url).searchParams.get('exchange')!];
    return value instanceof Response ? value : Response.json(value);
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const symbol = (name: string) => ({ symbol: name, description: name, type: 'Common Stock' });
/** KIS master catalog: each Korean symbol's file follows its suffix; `fallback` marks the bundled snapshot. */
function korea(symbols: string[], { fallback = false, fallbackFiles = [] as string[] } = {}): Catalog {
  const fileOf = (s: string) => s.endsWith('.KQ') ? 'kosdaq_code.mst' : 'kospi_code.mst';
  return {
    stocks: symbols.map(s => ({ symbol: s, description: s, sourceFile: fileOf(s) })),
    sources: ['kospi_code.mst', 'kosdaq_code.mst', 'nasmst.cod'].map(file => ({ file, fallback: fallback || fallbackFiles.includes(file) })),
  };
}

it('reads all 24,400 unchanged listings without writing any row', async () => {
  state.rows = Array.from({ length: 24400 }, (_, i) => ({ symbol: `S${String(i).padStart(5, '0')}`, exchange: 'US', status: 'watch' }));
  snapshots.US = state.rows.map(row => symbol(row.symbol));
  const response = await run();
  expect(response.status).toBe(200);
  expect((await response.json()).diagnostics).toMatchObject({ readBatches: 25, writeBatches: 0, unchangedCount: 24400 });
  expect(state.writes).toEqual([]);
});

it('preserves new listing detection, delisting, and universe protection', async () => {
  state.rows = [
    { symbol: 'KEEP', exchange: 'US', status: 'watch' },
    { symbol: 'GONE', exchange: 'US', status: 'watch' },
    { symbol: 'PROTECTED', exchange: 'US', status: 'universe' },
    { symbol: 'OLD', exchange: 'US', status: 'delisted' },
  ];
  snapshots.US = [symbol('KEEP'), symbol('NEW')];
  const result = await (await run()).json();
  expect(result.diff).toEqual({ newCount: 1, delistedCount: 2, universeDelisted: ['PROTECTED'], baselineCount: 0, revivedCount: 0 });
  expect(state.writes).toEqual([
    { op: 'insert', rows: [expect.objectContaining({ symbol: 'NEW', status: 'watch' })] },
    { op: 'update', rows: { value: { status: 'delisted' }, symbols: ['GONE'] } },
  ]);
});

it.each(['http-error', 'empty', 'malformed', 'unsupported'])('does not delist a market with an %s snapshot', async failure => {
  state.rows = [{ symbol: 'KEEP', exchange: 'US', status: 'watch' }];
  snapshots.US = failure === 'http-error' ? new Response('', { status: 503 })
    : failure === 'malformed' ? [{ description: 'missing symbol' }]
      : failure === 'unsupported' ? [{ ...symbol('KEEP'), type: 'UNKNOWN' }] : [];
  state.catalog = korea(['005930.KS']);
  const result = await (await run()).json();
  expect(result.diff.delistedCount).toBe(0);
  expect(result.diagnostics.skippedExchanges).toContain('US');
  expect(state.writes.every(write => write.op === 'insert')).toBe(true);
});

it('never asks Finnhub for the Korean lists it does not serve', async () => {
  snapshots.US = [symbol('NEW')];
  await run();
  const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter(url => url.startsWith('https://finnhub.io/'));
  expect(urls).toHaveLength(1);
  expect(urls[0]).toContain('exchange=US');
});

it('reads Korean listings from the KIS master and stores a first connection as a silent baseline', async () => {
  state.rows = [{ symbol: 'KEEP', exchange: 'US', status: 'watch' }, { symbol: '340810.KQ', exchange: 'KQ', status: 'watch' }];
  snapshots.US = [symbol('KEEP'), symbol('NEW')];
  state.catalog = korea(['005930.KS', '000660.KS', '340810.KQ', '247540.KQ', '086520.KQ', '196170.KQ']);
  const result = await (await run()).json();
  expect(result.fetched).toMatchObject({ ks: 2, kq: 4 });
  // Only the US listing is announced; 5 Korean rows are the baseline (KQ knew 1 of 4).
  expect(result.diff).toMatchObject({ newCount: 1, baselineCount: 5 });
  expect(result.diagnostics.baselineExchanges).toEqual(['KS', 'KQ']);
  expect(state.writes[0]).toEqual({ op: 'insert', rows: expect.arrayContaining([
    expect.objectContaining({ symbol: '005930.KS', exchange: 'KS', status: 'watch' }),
    expect.objectContaining({ symbol: '247540.KQ', exchange: 'KQ', status: 'watch' }),
  ]) });
});

it('announces a Korean listing as new once the market has its baseline', async () => {
  state.rows = ['005930.KS', '000660.KS', '000270.KS'].map(symbol => ({ symbol, exchange: 'KS', status: 'watch' }));
  state.catalog = korea(['005930.KS', '000660.KS', '000270.KS', '0249A0.KS']);
  const result = await (await run()).json();
  expect(result.diff).toMatchObject({ newCount: 1, baselineCount: 0 });
});

it('restores rows wrongly marked delisted once a complete list shows them listed', async () => {
  state.rows = [
    { symbol: '005930.KS', exchange: 'KS', status: 'delisted' },
    { symbol: '000660.KS', exchange: 'KS', status: 'delisted' },
    { symbol: '247540.KQ', exchange: 'KQ', status: 'delisted' },
  ];
  state.catalog = korea(['005930.KS', '000660.KS'], { fallbackFiles: ['kosdaq_code.mst'] });
  const result = await (await run()).json();
  expect(result.diff.revivedCount).toBe(2);
  expect(state.writes).toContainEqual({ op: 'update', rows: { value: { status: 'watch' }, symbols: ['000660.KS', '005930.KS'] } });
  // KOSDAQ came from the fallback snapshot, so its row is left untouched.
  expect(result.diagnostics.skippedExchanges).toContain('KQ');
});

it.each([
  ['the fallback snapshot', () => korea(['005930.KS'], { fallback: true })],
  ['a load error', () => new Error('master down')],
])('neither delists nor baselines Korea from %s', async (_, catalog) => {
  state.rows = [{ symbol: 'KEEP', exchange: 'US', status: 'watch' },
    { symbol: '005930.KS', exchange: 'KS', status: 'watch' }, { symbol: '000660.KS', exchange: 'KS', status: 'watch' }];
  snapshots.US = [symbol('KEEP'), symbol('NEW')];
  state.catalog = catalog();
  const result = await (await run()).json();
  expect(result.diff).toMatchObject({ delistedCount: 0, revivedCount: 0, baselineCount: 0 });
  expect(result.diagnostics.skippedExchanges).toEqual(expect.arrayContaining(['KS', 'KQ']));
});

it('returns unavailable and makes no writes when all market snapshots fail', async () => {
  expect((await run()).status).toBe(503);
  expect(state.writes).toEqual([]);
});

it('reports failed persistence instead of announcing successful synchronization', async () => {
  snapshots.US = [symbol('NEW')]; state.failWrite = true;
  expect((await run()).status).toBe(500);
});
