import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));
vi.mock('@/hooks/useNow', () => ({ useNow: () => Date.parse('2026-12-01T05:00:00Z') }));
vi.mock('@/store/portfolioStore', async () => {
  const actual = await vi.importActual<typeof import('@/store/portfolioStore')>('@/store/portfolioStore');
  const store = actual.usePortfolioStore;
  return { ...actual, usePortfolioStore: Object.assign((selector?: (s: ReturnType<typeof store.getState>) => unknown) => selector ? selector(store.getState()) : store.getState(), store) };
});
import PortfolioSection from '@/components/portfolio/PortfolioSection';
import Dashboard from '@/components/portfolio/Dashboard';
import PortfolioDNA from '@/components/portfolio/PortfolioDNA';
import ConversationalTimeline from '@/components/portfolio/ConversationalTimeline';
import { SAMPLE_PORTFOLIO_STOCKS } from '@/lib/guestDemo';
import { usePortfolioStore } from '@/store/portfolioStore';
import type { PortfolioStocks, StockItem } from '@/config/constants';

const original = usePortfolioStore.getState();
afterEach(() => usePortfolioStore.setState(original));
const s = (o: Partial<StockItem>): StockItem => ({ symbol: 'AAPL', shares: 1, avgCost: 100, targetReturn: 0, ...o });
const quote = (c: number) => ({ c, d: 0, dp: 0, h: c, l: c, o: c, pc: c, t: 1796100000 });

function rows(stocks: PortfolioStocks, macroData: Record<string, unknown>, currency: 'KRW' | 'USD' = 'KRW') {
  usePortfolioStore.setState({ stocks, macroData: macroData as never, currency, currentTab: 'all', alerts: [], rawCandles: {}, dailySnapshots: [] });
  const html = renderToStaticMarkup(<PortfolioSection />);
  return html.split('stock-row stock-table-row').slice(1).map(row => row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400));
}

const fx = { 'USD/KRW': { value: 1450, change: 0, changePercent: 0 } };
const pf = (investing: StockItem[], sold: StockItem[] = []): PortfolioStocks => ({ investing, watching: [], sold });

describe('holdings list rows follow the home rule', () => {
  it('withholds a won profit without purchase FX and labels the dollar profit (F3)', () => {
    const [row] = rows(pf([s({ shares: 2 })]), { AAPL: quote(110), ...fx });
    expect(row).toContain('+$20.00 (+10.00%) 매수 환율 없음 · 달러 기준');
    expect(row).toContain('평단 $100.00');
    expect(row).not.toContain('+₩29,000');
  });

  it('shows the won profit with its share/FX split when the purchase FX is recorded (F2)', () => {
    const [row] = rows(pf([s({ shares: 2, purchaseRate: 1200 })]), { AAPL: quote(110), ...fx });
    expect(row).toContain('+₩79,000 (+32.92%)');
    expect(row).toContain('주식 +₩29,000');
    expect(row).toContain('환율 +₩50,000');
    expect(row).toContain('평단 ₩120,000');
  });

  it('reads a won-recorded US holding with the dollar quote (F10)', () => {
    const [row] = rows(pf([s({ shares: 2, avgCost: 280_000, currency: 'KRW' })]), { AAPL: quote(200), ...fx });
    expect(row).toContain('₩290,000 $200.00');
    expect(row).toContain('+₩20,000 (+3.57%)');
    expect(row).not.toContain('₩200 ');
    expect(row).not.toContain('-99.');
  });

  it('keeps sold-out rows out of live profit and weight (F6)', () => {
    const list = rows(pf([s({ purchaseRate: 1450 })], [s({ symbol: 'MSFT', shares: 3, avgCost: 380, purchaseRate: 1450 })]), { AAPL: quote(200), MSFT: quote(400), ...fx });
    const sold = list.find(row => row.includes('MSFT'))!;
    // P/L cell says 매도 완료, goal and weight cells stay empty: no live +₩87,000 or 300% weight.
    expect(sold).toContain('- 매도 완료 - —');
    expect(sold).not.toContain('₩87,000');
    expect(sold).not.toContain('300.0%');
    expect(list.find(row => row.includes('AAPL'))).toContain('100.0%');
  });

  it('gives each account its own profit and weights that add up (F4)', () => {
    const list = rows(pf([s({ broker: 'toss', purchaseRate: 1200 }), s({ broker: 'kiwoom', avgCost: 300, purchaseRate: 1600 })]), { AAPL: quote(200), ...fx });
    expect(list[0]).toContain('+₩170,000'); expect(list[0]).toContain('50.0%');
    expect(list[1]).toContain('-₩190,000'); expect(list[1]).toContain('50.0%');
  });

  it('shows prices in their own currency rather than a default 1,400원 when FX is missing (F7)', () => {
    const [row] = rows(pf([s({ shares: 2, purchaseRate: 1200 })]), { AAPL: quote(110) });
    expect(row).toContain('$110.00');
    expect(row).toContain('+$20.00 (+10.00%) 환율 미확인');
    expect(row).not.toContain('₩154,000');
  });
});

describe('guest sample mode', () => {
  it('shows the same won profit on the sample home and the sample list', () => {
    const samples = SAMPLE_PORTFOLIO_STOCKS.map(stock => ({ ...stock, demo: true }));
    const macro = { NVDA: quote(120), AAPL: quote(200), MSFT: quote(400), ...fx };
    const list = rows(pf(samples), macro);
    usePortfolioStore.setState({ stocks: pf(samples), macroData: macro as never, currency: 'KRW' });
    const home = renderToStaticMarkup(<Dashboard />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(home).not.toContain('환율이 비어 있어');
    // value 4,930,000원 − cost (950×1,330 + 875×1,360 + 1,140×1,310 = 3,946,900원)
    expect(home).toContain('+983,100원');
    const listTotal = list.reduce((sum, row) => sum + Number(row.match(/\+₩([\d,]+) \(/)?.[1].replace(/,/g, '') ?? NaN), 0);
    expect(listTotal).toBe(983_100);
  });
});

describe('weights and stories use the same currency rule', () => {
  it('weights a won-recorded US holding by its dollar quote and leaves dollar holdings out when FX is unknown', () => {
    const holdings = pf([s({ shares: 2, avgCost: 280_000, currency: 'KRW' }), s({ symbol: '005930.KS', shares: 2, avgCost: 70_000 })]);
    usePortfolioStore.setState({ stocks: holdings, macroData: { AAPL: quote(200), '005930.KS': quote(145_000), ...fx } as never });
    const withFx = renderToStaticMarkup(<PortfolioDNA />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    // 580,000원 vs 290,000원 → 66.7% / 33.3% (before: $200 read as 200원)
    expect(withFx).toContain('66.7%'); expect(withFx).toContain('33.3%');
    usePortfolioStore.setState({ macroData: { AAPL: quote(200), '005930.KS': quote(145_000) } as never });
    const stale = renderToStaticMarkup(<PortfolioDNA />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(stale).toContain('100.0%');
    expect(stale).toContain('시세·현재 환율 또는 수량이 없는 1개 기록은 계산에서 제외했어요');
  });

  it('measures the timeline’s target progress in the record currency', () => {
    usePortfolioStore.setState({ currency: 'KRW', rawCandles: {},
      stocks: pf([s({ shares: 2, avgCost: 280_000, currency: 'KRW', targetReturn: 3.5 })]),
      macroData: { AAPL: { ...quote(200), d: 0, dp: 0.1 }, ...fx } as never });
    const html = renderToStaticMarkup(<ConversationalTimeline />);
    // 290,000원 vs 280,000원 = +3.6% → '거의 다 왔어요' (old rule read $200 as 200원 → −99.9%, no target story).
    expect(html).toContain('애플 목표 수익률까지 거의 다 왔어요');
    expect(html).not.toContain('-99.');
  });
});

