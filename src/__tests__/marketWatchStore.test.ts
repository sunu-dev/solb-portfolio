import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), collect: vi.fn(), record: vi.fn(), alert: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => ({ requireServiceClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock('@/lib/cronAlert', () => ({ sendCronAlert: mocks.alert }));
vi.mock('@/lib/serverLogger', () => ({ logServerApi: mocks.record }));
vi.mock('@/lib/marketWatchCollector', () => ({ collectMarketWatch: mocks.collect }));
import { readMarketWatch, refreshMarketWatch } from '@/lib/marketWatchStore';

const quiet = { searches: 42, failed: [], recovered: [] };
const settled = (value: unknown) => Object.assign(Promise.resolve(value), { abortSignal: () => Promise.resolve(value) });
beforeEach(() => { vi.clearAllMocks(); });
describe('shared publication store', () => {
  it('public reads never collect or regenerate market content', async () => {
    const builder = { gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn(() => settled({ data: [], error: null })) };
    mocks.from.mockImplementation((table: string) => ({ select: () => table === 'market_watch_events' ? builder
      : settled({ data: [{ scope: 'market', last_run: { scope: 'market', checkedAt: '2026-10-15T03:00:00Z', coverage: [], warnings: [] }, last_error: 'failed' }], error: null }) }));
    const feed = await readMarketWatch();
    expect(mocks.collect).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
    expect(feed.runs[0].warnings[0]).toContain('마지막 확인 기록');
    expect(feed.runs[0].failed).toBe(true);
  });
  it('reads the storage again when the first read fails, and says why when both do', async () => {
    vi.resetModules();
    const { readMarketWatch: fresh } = await import('@/lib/marketWatchStore');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const events = vi.fn().mockResolvedValueOnce({ data: null, error: { message: 'socket closed' } }).mockResolvedValue({ data: [], error: null });
    mocks.from.mockImplementation((table: string) => ({ select: () => table === 'market_watch_events'
      ? { gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: () => ({ abortSignal: events }) }
      : settled({ data: [{ scope: 'market', last_run: { scope: 'market', checkedAt: '2026-10-15T03:00:00Z', coverage: [], warnings: [] } }], error: null }) }));
    expect((await fresh()).runs).toHaveLength(1);
    expect(events).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('again'), 'Market watch storage unavailable: socket closed');
    events.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(fresh(Date.now() + 60_000)).rejects.toMatchObject({ errors: [{ message: 'Market watch storage unavailable: down' }, { message: 'Market watch storage unavailable: down' }] });
    logged.mockRestore();
  });
  it('does not start a second collection when another instance holds the lease', async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    expect(await refreshMarketWatch('market')).toMatchObject({ skipped: true });
    expect(mocks.collect).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
  });
  it('preserves prior publication and releases its lease on total source failure', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }), maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) });
    mocks.collect.mockResolvedValue({ candidates: [], coverage: [{ id: 'krx', available: 0, total: 1 }], warnings: ['failed'], newsTrouble: quiet });
    await expect(refreshMarketWatch('market')).rejects.toThrow('All market watch sources unavailable');
    expect(mocks.rpc.mock.calls[1][0]).toBe('publish_market_watch');
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_error: 'collection_failed', p_events: [], p_run: null });
  });
  it('publishes source coverage and events together, without holding-level data', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }), maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) });
    mocks.collect.mockResolvedValue({ candidates: [], coverage: [{ id: 'industry-news', available: 42, total: 42 }], warnings: [], newsTrouble: quiet });
    const result = await refreshMarketWatch('industries');
    expect(result).toMatchObject({ skipped: false, count: 0 });
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_scope: 'industries', p_events: [], p_run: { coverage: [{ available: 42, total: 42 }] } });
  });
  it('reads an older row by id so a returning event keeps its history (2026-12-09)', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const prior = { id: 'old-event', asOf: '2026-11-01T00:00:00.000Z', fingerprint: 'same', firstSeenAt: '2026-11-01T00:00:00.000Z', history: [{ asOf: '2026-11-01T00:00:00.000Z', status: 'x' }] };
    const byId = vi.fn().mockResolvedValue({ data: [{ id: 'old-event', payload: prior }], error: null });
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({
      order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }),
      in: byId,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    }) }) });
    mocks.collect.mockResolvedValue({ candidates: [{ ...prior, priority: 1, kind: 'news' }], coverage: [{ id: 'industry-news', available: 1, total: 1 }], warnings: [], newsTrouble: quiet });
    await refreshMarketWatch('industries');
    expect(byId).toHaveBeenCalledWith('id', ['old-event']);
    const published = mocks.rpc.mock.calls.find(call => call[0] === 'publish_market_watch')![1] as { p_events: { firstSeenAt?: string }[] };
    expect(published.p_events[0].firstSeenAt).toBe('2026-11-01T00:00:00.000Z');
  });
  describe('기사 검색이 실패한 까닭', () => {
    const run = async (scope: 'market' | 'industries', available: number, newsTrouble: object, prior: object | null = null) => {
      const spy = { warn: vi.spyOn(console, 'warn').mockImplementation(() => {}), error: vi.spyOn(console, 'error').mockImplementation(() => {}) };
      mocks.rpc.mockResolvedValue({ data: true, error: null });
      mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }), maybeSingle: () => Promise.resolve({ data: prior && { last_run: prior }, error: null }) }) }) });
      mocks.collect.mockResolvedValue({ candidates: [], coverage: [{ id: 'industry-news', available, total: 42 }], warnings: ['산업 소식 검색 미완료: 통신·미디어'], newsTrouble });
      const done = await refreshMarketWatch(scope).catch((error: Error) => error);
      const lines = { warn: spy.warn.mock.calls, error: spy.error.mock.calls }; spy.warn.mockRestore(); spy.error.mockRestore();
      return { done, lines, published: mocks.rpc.mock.calls.find(call => call[0] === 'publish_market_watch')![1] };
    };
    const failed = ['통신·미디어 Source returned 429 / Source returned 429'], recovered = ['에너지 Source returned 503'];
    it('서버 기록과 api_logs에 남기고, 모두에게 보이는 자료에는 넣지 않는다', async () => {
      const { done, lines, published } = await run('industries', 41, { searches: 42, failed, recovered });
      expect(lines).toEqual({ error: [], warn: [['[news] industries 1 of 42 searches failed:', failed[0]], ['[news] industries 1 of 42 answered when asked again:', recovered[0]]] });
      expect(mocks.record.mock.calls).toEqual([['cron_news', { scope: 'industries', searches: 42, why: failed, recovered }]]);
      expect(Object.keys((published as { p_run: object }).p_run).sort()).toEqual(['checkedAt', 'coverage', 'scope', 'warnings']);
      expect(JSON.stringify([done, published])).not.toContain('429');
      expect(mocks.alert).not.toHaveBeenCalled();
    });
    it('모두 찾았으면 아무것도 남기지 않는다', async () => {
      const { lines } = await run('industries', 42, quiet);
      expect(lines).toEqual({ error: [], warn: [] }); expect(mocks.record).not.toHaveBeenCalled();
    });
    it('하나도 받지 못해 멈출 때도 까닭은 남는다', async () => {
      const both = ['한국 시장 fetch failed (ENOTFOUND)', '미국 시장·정책 fetch failed (ENOTFOUND)'];
      const { done, lines } = await run('market', 0, { searches: 2, failed: both, recovered: [] });
      expect(done).toMatchObject({ message: 'All market watch sources unavailable' });
      expect(lines).toEqual({ warn: [], error: [['[news] market 2 of 2 searches failed:', both.join(' | ')]] });
      expect(mocks.record).toHaveBeenCalledExactlyOnceWith('cron_news', { scope: 'market', searches: 2, why: both, recovered: [] });
    });
    it('30분 넘게 이어져 알림을 보낼 때는 까닭도 함께 보낸다', async () => {
      const prior = { coverage: [{ id: 'industry-news', available: 41, total: 42, failureSince: new Date(Date.now() - 7_200_000).toISOString() }] };
      await run('industries', 41, { searches: 42, failed, recovered: [] }, prior);
      expect(mocks.alert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ stage: 'source-degraded', context: { sources: ['industry-news'], failedSearches: failed } }));
    });
  });
});

it('shares public reads, isolates consumer mutations, and invalidates after publication', async () => {
  vi.resetModules();
  const store = await import('@/lib/marketWatchStore');
  const run = { scope: 'market', checkedAt: new Date().toISOString(), coverage: [], warnings: [] };
  const events = { gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn(() => settled({ data: [], error: null })), eq: vi.fn().mockReturnThis() };
  mocks.from.mockImplementation((table: string) => ({ select: () => table === 'market_watch_events' ? events : Object.assign(settled({ data: [{ last_run: run }], error: null }), { eq: () => ({ maybeSingle: async () => ({ data: { last_run: run }, error: null }) }) }) }));
  const now = Date.now();
  const first = await store.readMarketWatch(now);
  first.runs[0].warnings.push('consumer mutation');
  const second = await store.readMarketWatch(now);
  expect(second.runs[0].warnings).toEqual([]);
  expect(events.limit).toHaveBeenCalledTimes(1);
  mocks.rpc.mockResolvedValue({ data: true, error: null });
  mocks.collect.mockResolvedValue({ candidates: [], coverage: [{ id: 'industry-news', available: 1, total: 1 }], warnings: [], newsTrouble: quiet });
  await store.refreshMarketWatch('industries');
  await store.readMarketWatch(now);
  // One initial read, one collection read, one read after invalidation.
  expect(events.limit).toHaveBeenCalledTimes(3);
});
