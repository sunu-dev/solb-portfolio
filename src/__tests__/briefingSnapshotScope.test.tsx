import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
const clock = vi.hoisted(() => ({ now: Date.parse('2026-12-02T00:00:00Z') }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));
vi.mock('@/hooks/useNow', () => ({ useNow: () => clock.now }));
vi.mock('@/store/portfolioStore', async () => {
  const actual = await vi.importActual<typeof import('@/store/portfolioStore')>('@/store/portfolioStore');
  const store = actual.usePortfolioStore;
  return { ...actual, usePortfolioStore: Object.assign((selector?: (s: ReturnType<typeof store.getState>) => unknown) => selector ? selector(store.getState()) : store.getState(), store) };
});
import MorningBriefing from '@/components/portfolio/MorningBriefing';
import { usePortfolioStore } from '@/store/portfolioStore';
import { buildBrief } from '@/lib/digestBrief';
import { sameSnapshotScope, type DailySnapshot } from '@/utils/dailySnapshot';
import type { PortfolioStocks, QuoteData } from '@/config/constants';

const original = usePortfolioStore.getState();
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(clock.now)); });
afterEach(() => { vi.useRealTimers(); usePortfolioStore.setState(original); });

// 삼성전자 10주(매수가 있음) + SK하이닉스 5주(매수가 0)
const stocks: PortfolioStocks = { investing: [
  { symbol: '005930.KS', shares: 10, avgCost: 55_000, targetReturn: 0 },
  { symbol: '000660.KS', shares: 5, avgCost: 0, targetReturn: 0 },
], watching: [], sold: [] };
const quote = (c: number, d = 0): QuoteData => ({ c, d, dp: c - d > 0 ? d / (c - d) * 100 : 0, h: c, l: c, o: c, pc: c - d, t: clock.now / 1000 - 600 });
const today = { '005930.KS': quote(61_000, 1_000), '000660.KS': quote(200_000) };
// Yesterday's record made by the new snapshot rule: both holdings, 1,600,000원.
const yesterday: DailySnapshot = { date: '2026-12-01', schemaVersion: 2, valuationCurrency: 'KRW', totalValue: 1_600_000, totalCost: 0,
  totalValueKrw: 1_600_000, totalCostKrw: 0, costKnown: false, valueScope: 'all-holdings', stocks: [
    { symbol: '005930.KS', shares: 10, avgCost: 55_000, currentPrice: 60_000 },
    { symbol: '000660.KS', shares: 5, avgCost: 0, currentPrice: 200_000 },
  ] };
// The same day recorded by the old rule (priced-cost holdings only): 600,000원.
const oldScope: DailySnapshot = { ...yesterday, totalValue: 600_000, totalValueKrw: 600_000, totalCost: 550_000, totalCostKrw: 550_000,
  costKnown: undefined, valueScope: undefined, stocks: [yesterday.stocks[0]] };

function briefing(snapshots: DailySnapshot[]) {
  usePortfolioStore.setState({ stocks, macroData: today as never, dailySnapshots: snapshots, currency: 'KRW', alerts: [] });
  return renderToStaticMarkup(<MorningBriefing onClose={() => {}} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

describe('briefing compares the same holdings scope as the daily record', () => {
  it('sums a holding without a purchase price, like the record (no −1,000,000원 / −62.5%)', () => {
    const text = briefing([yesterday]);
    // 1,610,000 − 1,600,000 = +10,000원 (+0.63%)
    expect(text).toContain('+1만원');
    expect(text).toContain('(+0.63%)');
    expect(text).not.toContain('62.5');
    expect(text).not.toContain('100만');
  });

  it('never shows a change against a record whose holdings scope differs', () => {
    const text = briefing([oldScope]);
    expect(text).not.toContain('(+0.63%)');
    expect(text).not.toMatch(/\(-?\d+\.\d\d%\)/);
  });

  it('keeps the server morning summary on the same rule', async () => {
    const prices = { '005930.KS': { c: 61_000, d: 1_000, dp: 1.67 }, '000660.KS': { c: 200_000, d: 0, dp: 0 } };
    const brief = await buildBrief(stocks, [yesterday], 1450, prices, 'morning');
    expect(brief).toMatchObject({ totalValue: 1_610_000, yesterdayDelta: 10_000 });
    expect((await buildBrief(stocks, [oldScope], 1450, prices, 'morning'))?.yesterdayDelta).toBeNull();
  });

  it('only compares records of the same scope with each other', () => {
    expect(sameSnapshotScope(oldScope, yesterday)).toBe(false);
    expect(sameSnapshotScope(yesterday, { ...yesterday, date: '2026-12-02' })).toBe(true);
    // An old record with the same holdings as a new one is the same scope.
    const allCosted = { ...oldScope, stocks: [yesterday.stocks[0]] };
    expect(sameSnapshotScope(allCosted, { ...yesterday, stocks: [yesterday.stocks[0]] })).toBe(true);
  });
});
