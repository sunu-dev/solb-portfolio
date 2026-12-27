import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ feed: vi.fn(), policies: vi.fn(), companies: vi.fn(), options: undefined as unknown }));
vi.mock('@/lib/apiRoute', () => ({ defineRoute: (options: { handler: (context: unknown) => Promise<Response> }) => { m.options = options; return (req: NextRequest) => options.handler({ req }); } }));
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: m.feed }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: m.policies }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: m.companies }));
import { GET } from '@/app/api/market-watch/route';

const feed = { runs: [{ scope: 'market', checkedAt: '2026-12-24T00:00:00Z', coverage: [], warnings: [] }], briefs: [], servedAt: '2026-12-24T00:00:00.000Z',
  events: [{ id: 'news:1', kind: 'market-news', market: 'us', title: '제목', summary: '', history: [], sources: [], sectors: [], asOf: '2026-12-24T00:00:00Z' }] };
const policies = { cards: [{ id: 'policy' }], warnings: [] };
const never = () => new Promise<never>(() => {});
const ask = () => GET(new NextRequest('http://localhost/api/market-watch'), undefined as never);
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers(); logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  m.feed.mockResolvedValue(feed); m.policies.mockResolvedValue(policies); m.companies.mockResolvedValue({ cards: [], warnings: [] });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('answers with everything and lets the CDN keep it for five minutes', async () => {
  const response = await ask();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('public, s-maxage=300, stale-while-revalidate=600');
  expect(await response.json()).toMatchObject({ officialPolicies: policies, events: [{ id: 'news:1' }] });
  expect(m.options).toMatchObject({ deferLog: true });
  expect(logged).not.toHaveBeenCalled();
});
it('sends the market news without an extra that hangs, and keeps that answer only briefly', async () => {
  m.policies.mockImplementation(never);
  const response = ask();
  await vi.advanceTimersByTimeAsync(4_000);
  const answer = await response;
  expect(answer.status).toBe(200);
  expect(answer.headers.get('Cache-Control')).toBe('public, s-maxage=30, stale-while-revalidate=60');
  expect(await answer.json()).toMatchObject({ officialPolicies: { cards: [] }, events: [{ id: 'news:1' }] });
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('without an extra'), 'Request deadline exceeded');
});
it('fails before the browser gives up at 12 seconds, and leaves the reason in the log', async () => {
  m.feed.mockImplementation(never);
  const response = ask();
  await vi.advanceTimersByTimeAsync(10_000);
  const answer = await response;
  expect(answer.status).toBe(503);
  expect(answer.headers.get('Cache-Control')).toBe('no-store');
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('no answer'), 'Request deadline exceeded');
});
it('writes down why the storage refused', async () => {
  m.feed.mockRejectedValue(new AggregateError([new Error('socket closed'), new Error('Market watch storage unavailable: timeout')]));
  expect((await ask()).status).toBe(503);
  expect(logged).toHaveBeenCalledWith(expect.any(String), 'socket closed / Market watch storage unavailable: timeout');
});
