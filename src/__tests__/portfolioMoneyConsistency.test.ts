import { describe, expect, it } from 'vitest';
import type { StockItem } from '@/config/constants';
import { editPosition } from '@/utils/stockEditPosition';
import { holdingAmounts, holdingTotals } from '@/utils/mergedHoldings';
import { holdingRowView } from '@/utils/holdingRowView';
import { summarizePortfolioCurrency } from '@/utils/stockCurrency';
import { buildPortfolioShareSummary } from '@/lib/portfolioShare';
import { buildBenchmarkComparison } from '@/lib/benchmarkComparison';
import { GUEST_DEMO_STOCKS, SAMPLE_PORTFOLIO_STOCKS } from '@/lib/guestDemo';
import { defaultDetailRecordKey, getDetailRecords, resolveDetailRecordKey, TOTAL_RECORD_KEY } from '@/lib/stockDetailRecords';
import { buildComposition } from '@/utils/portfolioComposition';
import { checkAllAlerts } from '@/utils/alertsEngine';
import { normalizePortfolioSyncPayload } from '@/lib/portfolioSyncOutbox';
import { getSnapshotKrwTotals, type DailySnapshot } from '@/utils/dailySnapshot';

const s = (overrides: Partial<StockItem> = {}): StockItem => ({ symbol: 'AAPL', shares: 1, avgCost: 100, targetReturn: 0, ...overrides });
const fx = { rate: 1450, stale: false };
const staleFx = { rate: 1400, stale: true };
const quotes = (price: number, extra: Record<string, unknown> = {}) => ({ AAPL: { c: price, d: 0 }, 'USD/KRW': { value: 1450 }, ...extra });
const round = (value: number | null | undefined) => value === null || value === undefined ? value : Math.round(value * 100) / 100;

describe('edit modal: additional foreign purchase and purchase FX', () => {
  const base = { avgCost: '100', shares: '1', purchaseRate: '1200', addBuyPrice: '300', addBuyShares: '1', addBuyRate: '1600', usdCost: true };

  it('weights the purchase FX by amount so the won cost is preserved (1 × $100 @1,200 + 1 × $300 @1,600)', () => {
    const result = editPosition(base);
    expect(result).toMatchObject({ avgCost: 200, shares: 2, purchaseRate: 1500, rateNote: 'weighted', error: null });
    const totals = holdingTotals([s({ avgCost: result.avgCost, shares: result.shares, purchaseRate: result.purchaseRate })], quotes(200));
    expect(totals).toMatchObject({ value: 580_000, cost: 600_000, pnl: -20_000 });
    // Same as keeping the two purchases as separate records.
    expect(holdingTotals([s({ purchaseRate: 1200 }), s({ avgCost: 300, purchaseRate: 1600 })], quotes(200))).toMatchObject({ cost: 600_000, pnl: -20_000 });
  });

  it('keeps an empty purchase FX empty when the record is saved without changes', () => {
    expect(editPosition({ ...base, purchaseRate: '', addBuyPrice: '', addBuyShares: '', addBuyRate: '' }))
      .toMatchObject({ avgCost: 100, shares: 1, purchaseRate: undefined, error: null });
    expect(editPosition({ ...base, addBuyPrice: '', addBuyShares: '', addBuyRate: '' }).purchaseRate).toBe(1200);
  });

  it('never stores an FX for won-cost stocks', () => {
    expect(editPosition({ ...base, usdCost: false }).purchaseRate).toBeUndefined();
    expect(editPosition({ ...base, usdCost: false, addBuyPrice: '', addBuyShares: '' }).purchaseRate).toBeUndefined();
  });

  it('asks for the added purchase FX instead of inventing one or dropping the recorded one', () => {
    expect(editPosition({ ...base, addBuyRate: '' }).error).toContain('추가로 산 날의 환율');
    const unknownOld = editPosition({ ...base, purchaseRate: '' });
    expect(unknownOld).toMatchObject({ avgCost: 200, shares: 2, purchaseRate: undefined, rateNote: 'old-rate-missing', error: null });
    expect(editPosition({ ...base, shares: '0', avgCost: '' })).toMatchObject({ avgCost: 300, shares: 1, purchaseRate: 1600, rateNote: 'first-buy' });
  });

  it('does not average an unknown existing price as 0', () => {
    expect(editPosition({ ...base, avgCost: '' }).error).toContain('기존 평균 매수 단가');
  });
});

describe('one rule for home, list and detail', () => {
  it('reads a US stock recorded with a won cost with the dollar quote converted (F10)', () => {
    const wonCost = s({ shares: 2, avgCost: 280_000, currency: 'KRW' });
    expect(holdingTotals([wonCost], quotes(200))).toMatchObject({ value: 580_000, cost: 560_000, pnl: 20_000 });
    const usd = holdingTotals([wonCost], quotes(200), 'USD');
    expect([usd.value, round(usd.cost), round(usd.pnl)]).toEqual([400, 386.21, 13.79]);
    expect(summarizePortfolioCurrency([{ ...wonCost, currentPrice: 200 }], 1450)).toMatchObject({ totalValueKrw: 580_000, totalCostKrw: 560_000 });
    const row = holdingRowView(wonCost, 'investing', { c: 200 }, fx, 'KRW', 580_000);
    expect(row.pnl).toMatchObject({ value: 20_000, unit: 'KRW', basis: 'display' });
    expect(round(row.goalPct)).toBe(3.57);
    expect(row.price).toEqual({ value: 290_000, unit: 'KRW' });
    // One company is one holding even if accounts recorded its cost in different currencies.
    expect(holdingTotals([wonCost, s()], quotes(200)).count).toBe(1);
  });

  it('withholds a won profit without purchase FX and shows the labelled dollar profit (F3)', () => {
    const noRate = s({ shares: 2 });
    expect(holdingTotals([noRate], quotes(110)).pnl).toBeNull();
    const row = holdingRowView(noRate, 'investing', { c: 110 }, fx, 'KRW', 319_000);
    expect(row.pnl).toMatchObject({ value: 20, unit: 'USD', pct: 10, basis: 'usd-no-purchase-rate' });
    expect(row.avgCost).toEqual({ value: 100, unit: 'USD' });
    expect(holdingRowView(noRate, 'investing', { c: 110 }, fx, 'USD', 220).pnl).toMatchObject({ value: 20, unit: 'USD', basis: 'display' });
  });

  it('splits the won profit into share and FX parts only with a recorded purchase FX (F2)', () => {
    const row = holdingRowView(s({ shares: 2, purchaseRate: 1200 }), 'investing', { c: 110 }, fx, 'KRW', 319_000);
    expect(row.pnl).toMatchObject({ value: 79_000, unit: 'KRW' });
    expect(row.split).toEqual({ stock: 29_000, fx: 50_000 });
    expect(row.weightPct).toBe(100);
  });

  it('gives each account row its own figures and weights that add up (F4)', () => {
    const toss = s({ broker: 'toss', purchaseRate: 1200 }), kiwoom = s({ broker: 'kiwoom', avgCost: 300, purchaseRate: 1600 });
    const total = holdingTotals([toss, kiwoom], quotes(200)).value;
    const rows = [toss, kiwoom].map(stock => holdingRowView(stock, 'investing', { c: 200 }, fx, 'KRW', total));
    expect(rows.map(row => row.pnl?.value)).toEqual([170_000, -190_000]);
    expect(rows.reduce((sum, row) => sum + (row.weightPct ?? 0), 0)).toBeCloseTo(100);
  });

  it('shows no live profit or weight on sold-out and watch rows (F6)', () => {
    const sold = holdingRowView(s({ symbol: '005930.KS', shares: 7, avgCost: 90_000 }), 'sold', { c: 100_000 }, fx, 'KRW', 500_000);
    expect(sold).toMatchObject({ pnl: null, weightPct: null, goalPct: null, pnlNote: '매도 완료' });
    expect(holdingRowView(s({ shares: 0 }), 'watching', { c: 200 }, fx, 'KRW', 1).pnlNote).toBe('미보유');
  });

  it('keeps values in their own currency when the current FX is missing (F7)', () => {
    const row = holdingRowView(s({ shares: 2, purchaseRate: 1200 }), 'investing', { c: 110 }, staleFx, 'KRW', null);
    expect(row.price).toEqual({ value: 110, unit: 'USD' });
    expect(row.pnl).toMatchObject({ value: 20, unit: 'USD', basis: 'native-no-fx' });
    expect(row.split).toBeNull();
    expect(holdingAmounts(s({ symbol: '005930.KS', avgCost: 70_000 }), { c: 80_000 }, staleFx, 'USD').missingFx).toBe(true);
  });

  it('explains missing prices and costs instead of inventing a profit (F8, F9)', () => {
    expect(holdingRowView(s(), 'investing', null, fx, 'KRW', null)).toMatchObject({ pnl: null, pnlNote: '시세 확인 중' });
    const noCost = holdingRowView(s({ symbol: '005930.KS', shares: 2, avgCost: 0 }), 'investing', { c: 70_000 }, fx, 'KRW', 140_000);
    expect(noCost).toMatchObject({ pnl: null, pnlNote: '매입가 미입력', weightPct: 100, avgCost: null });
  });
});

describe('share card and market comparison without guessed FX', () => {
  it('switches to a labelled dollar basis instead of a default 1,400원 won return when the current FX is missing', () => {
    const result = buildPortfolioShareSummary([s({ shares: 2, purchaseRate: 1200 })], { AAPL: { c: 110 } });
    expect(result).toMatchObject({ basis: 'USD', basisReason: 'missing-current-fx', totalPnlPct: 10 });
  });

  it('agrees with home when a purchase FX is missing (no current-FX won return)', () => {
    const result = buildPortfolioShareSummary([s({ shares: 2 })], quotes(110));
    expect(result).toMatchObject({ basis: 'USD', basisReason: 'missing-purchase-fx', totalPnlPct: 10 });
  });

  it('withholds the share return when neither basis can be computed', () => {
    const result = buildPortfolioShareSummary([s({ purchaseRate: 1200 }), s({ symbol: '005930.KS', avgCost: 70_000 })], { AAPL: { c: 110 }, '005930.KS': { c: 80_000 } });
    expect(result).toMatchObject({ basis: null, totalPnlPct: null, gainRatio: null, basisReason: 'missing-current-fx' });
  });

  it('uses the won basis with real FX and purchase FX', () => {
    const result = buildPortfolioShareSummary([s({ purchaseRate: 1600 }), s({ avgCost: 300, purchaseRate: 1600, broker: 'kiwoom' })], quotes(200));
    expect(result.basis).toBe('KRW');
    expect(result.totalPnlPct).toBeCloseTo(-9.375);
  });

  it('withholds the market comparison and counts holdings without prices', () => {
    const stocks = [s({ symbol: '005930.KS' }), s({ symbol: '000660.KS', shares: 2 })];
    const result = buildBenchmarkComparison(stocks, { '005930.KS': { c: 110, d: 1 }, 'S&P 500': { changePercent: -1 } }, []);
    expect(result).toEqual({ status: 'withheld', reason: 'missing-prices', missingPrices: 1, holdingCount: 2 });
  });

  it('compares today’s change with all holdings priced, and withholds when the FX is missing', () => {
    const stocks = [s({ symbol: '005930.KS', avgCost: 100 }), s({ purchaseRate: 1300 })];
    const macro = { '005930.KS': { c: 110, d: 10 }, AAPL: { c: 200, d: 0 }, 'S&P 500': { changePercent: -1 } };
    expect(buildBenchmarkComparison(stocks, macro, [])).toMatchObject({ status: 'withheld', reason: 'missing-fx' });
    const ready = buildBenchmarkComparison(stocks, { ...macro, 'USD/KRW': { value: 1450 } }, []);
    expect(ready?.status).toBe('ready');
    if (ready?.status === 'ready') {
      // 10원 / (100원 + $200 × 1,450) previous value
      expect(round(ready.myTodayPct)).toBe(round(10 / (100 + 290_000) * 100));
      expect(round(ready.alpha)).toBe(round(ready.myTodayPct + 1));
    }
  });
});

describe('guest sample portfolio', () => {
  it('gives every sample US holding a purchase FX so the sample home shows a won profit like the list', () => {
    for (const sample of [...GUEST_DEMO_STOCKS, ...SAMPLE_PORTFOLIO_STOCKS]) {
      if (!/^\d{6}/.test(sample.symbol)) expect(sample.purchaseRate).toBeGreaterThan(1000);
    }
    const prices = { NVDA: { c: 120 }, AAPL: { c: 200 }, MSFT: { c: 400 }, 'USD/KRW': { value: 1450 } };
    const totals = holdingTotals(SAMPLE_PORTFOLIO_STOCKS.map(stock => ({ ...stock })), prices);
    expect(totals.missingPurchaseRates).toBe(0);
    expect(totals.pnl).not.toBeNull();
  });
});

describe('stock detail default record', () => {
  it('defaults to the all-account total for several holdings, to a tapped account when given, and recovers stale keys', () => {
    const stocks = { investing: [s({ broker: 'toss' }), s({ broker: 'kiwoom' })], watching: [], sold: [s({ broker: 'toss' })] };
    const records = getDetailRecords(stocks, 'AAPL');
    expect(defaultDetailRecordKey(records)).toBe(TOTAL_RECORD_KEY);
    expect(defaultDetailRecordKey(records, { symbol: 'AAPL', category: 'investing', index: 1 })).toBe('investing:kiwoom:1');
    expect(defaultDetailRecordKey(records, { symbol: 'MSFT', category: 'investing', index: 1 })).toBe(TOTAL_RECORD_KEY);
    expect(resolveDetailRecordKey(records, 'investing:nh:1')).toBe(TOTAL_RECORD_KEY);
    const single = getDetailRecords({ investing: [s()], watching: [], sold: [] }, 'AAPL');
    expect(resolveDetailRecordKey(single, TOTAL_RECORD_KEY)).toBe(single[0].key);
  });
});

describe('review follow-up: one currency rule on the remaining surfaces', () => {
  it('counts market-comparison gaps per company, in the same unit as the holding count', () => {
    const stocks = [s({ symbol: 'MSFT', broker: 'toss' }), s({ symbol: 'MSFT', broker: 'kiwoom' }), s({ symbol: '005930.KS', avgCost: 100 })];
    const result = buildBenchmarkComparison(stocks, { '005930.KS': { c: 110, d: 1 }, 'S&P 500': { changePercent: -1 } }, []);
    expect(result).toEqual({ status: 'withheld', reason: 'missing-prices', missingPrices: 1, holdingCount: 2 });
  });

  it('keeps composition weights and returns on the home rule', () => {
    const wonCost = { symbol: 'AAPL', shares: 2, avgCost: 280_000, currency: 'KRW' as const, targetReturn: 0 };
    const known = buildComposition([wonCost], { AAPL: { c: 200 } }, { rate: 1450, stale: false }, 'KRW');
    expect(known.items[0]).toMatchObject({ value: 580_000, cost: 560_000 });
    expect(known.items[0].pnl).toBeCloseTo(20_000 / 560_000 * 100);
    // Missing purchase FX → no won return; a stale FX never weights dollar holdings.
    const noRate = buildComposition([{ symbol: 'AAPL', shares: 1, avgCost: 100, targetReturn: 0 }], { AAPL: { c: 200 } }, { rate: 1450, stale: false }, 'KRW');
    expect(noRate.items[0].pnl).toBeNull();
    const stale = buildComposition([{ symbol: 'AAPL', shares: 1, avgCost: 100, targetReturn: 0, purchaseRate: 1300 }, { symbol: '005930.KS', shares: 1, avgCost: 70_000, targetReturn: 0 }],
      { AAPL: { c: 200 }, '005930.KS': { c: 70_000 } }, { rate: 1400, stale: true }, 'KRW');
    expect(stale.missing).toBe(1);
    expect(stale.items.map(item => item.symbol)).toEqual(['005930.KS']);
  });

  it('keeps a cost-unknown daily record valid for sync and out of profit comparisons', () => {
    const snap: DailySnapshot = { date: '2026-12-01', schemaVersion: 2, valuationCurrency: 'KRW', totalValue: 348_000, totalCost: 0,
      totalValueKrw: 348_000, totalCostKrw: 0, costKnown: false, stocks: [{ symbol: 'AAPL', avgCost: 100, shares: 2, currentPrice: 120 }] };
    expect(normalizePortfolioSyncPayload({ stocks: { investing: [], watching: [], sold: [] }, snapshots: [snap], history: [] })?.snapshots[0]).toMatchObject({ costKnown: false });
    expect(getSnapshotKrwTotals(snap)).toEqual({ totalValueKrw: 348_000, totalCostKrw: null });
    expect(getSnapshotKrwTotals({ ...snap, totalCostKrw: 240_000, totalCost: 240_000, costKnown: undefined })?.totalCostKrw).toBe(240_000);
  });
});

describe('alerts follow the same currency rule', () => {
  const quote = (c: number) => ({ c, d: 0, dp: 0, h: c, l: c, o: c, pc: c, t: 0 });
  const fxEntry = { 'USD/KRW': { value: 1450, change: 0, changePercent: 0 } };
  const ids = (alerts: ReturnType<typeof checkAllAlerts>) => alerts.map(alert => alert.id.replace(/^[^-]+-[a-z]+-/, '')).sort();

  it('compares a won-recorded US holding’s stop price with the dollar quote converted at live FX', () => {
    const stock = s({ shares: 2, avgCost: 280_000, currency: 'KRW', stopLoss: 300_000 });
    const withFx = checkAllAlerts({ investing: [stock], watching: [], sold: [] }, { AAPL: quote(200), ...fxEntry }, {}, {});
    expect(withFx.find(alert => alert.id.endsWith('stoploss-hit'))?.detail).toContain('₩290,000');
    expect(withFx.some(alert => alert.id.endsWith('below-avgcost'))).toBe(false);
    const noFx = checkAllAlerts({ investing: [stock], watching: [], sold: [] }, { AAPL: quote(200) }, {}, {});
    expect(ids(noFx).filter(id => /stoploss|avgcost|target/.test(id))).toEqual([]);
  });

  it('withholds won-profit and portfolio-loss alerts when a purchase FX is missing (home withholds too)', () => {
    const noRate = s({ shares: 10, avgCost: 100, targetProfitKRW: 100_000 });
    const macro = { AAPL: quote(110), ...fxEntry };
    expect(checkAllAlerts({ investing: [noRate], watching: [], sold: [] }, macro, {}, {}).some(alert => alert.id.endsWith('target-profit-krw'))).toBe(false);
    const rated = { ...noRate, purchaseRate: 1000 };
    expect(checkAllAlerts({ investing: [rated], watching: [], sold: [] }, macro, {}, {}).find(alert => alert.id.endsWith('target-profit-krw'))?.detail).toContain('₩595,000');
    // Portfolio −10%: $100 → $50 with a purchase FX is a real loss; without it, no won return is made.
    const loss = { AAPL: quote(50), ...fxEntry };
    expect(checkAllAlerts({ investing: [s({ purchaseRate: 1450 })], watching: [], sold: [] }, loss, {}, {}).some(alert => alert.id.endsWith('portfolio-down'))).toBe(true);
    expect(checkAllAlerts({ investing: [s()], watching: [], sold: [] }, loss, {}, {}).some(alert => alert.id.endsWith('portfolio-down'))).toBe(false);
  });
});

