import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));
vi.mock('@/store/portfolioStore', async () => {
  const actual = await vi.importActual<typeof import('@/store/portfolioStore')>('@/store/portfolioStore');
  const store = actual.usePortfolioStore;
  return { ...actual, usePortfolioStore: Object.assign((selector: (s: ReturnType<typeof store.getState>) => unknown) => selector(store.getState()), store) };
});
import EditStockModal from '@/components/common/EditStockModal';
import { usePortfolioStore } from '@/store/portfolioStore';
import type { StockItem } from '@/config/constants';

const original = usePortfolioStore.getState();
afterEach(() => usePortfolioStore.setState(original));

function render(stock: StockItem, rate?: number) {
  usePortfolioStore.setState({
    stocks: { investing: [stock], watching: [], sold: [] }, editingCat: 'investing', editingIdx: 0,
    macroData: rate ? { 'USD/KRW': { value: rate, change: null, changePercent: null } } : {},
  });
  return renderToStaticMarkup(<EditStockModal />);
}
const rateInput = (html: string) => html.match(/<input[^>]*aria-label="매수 시 환율 \(USD\/KRW\)"[^>]*>/)?.[0] ?? '';

describe('edit modal purchase FX field', () => {
  it('leaves an empty purchase FX empty and shows today’s rate only as a hint', () => {
    const html = render({ symbol: 'AAPL', avgCost: 178, shares: 5, targetReturn: 0 }, 1450);
    expect(rateInput(html)).toContain('value=""');
    expect(rateInput(html)).toContain('placeholder="예: 1450"');
    expect(html).toContain('현재 환율 1,450원');
    expect(html).toContain('비워 두면 원화 손익 대신 달러 기준 손익을 보여드려요');
    expect(html).toContain('현재 환율로');
  });

  it('keeps a recorded purchase FX and never offers a placeholder rate when today’s FX is unknown', () => {
    expect(rateInput(render({ symbol: 'AAPL', avgCost: 178, shares: 5, targetReturn: 0, purchaseRate: 1360 }, 1450))).toContain('value="1360"');
    const stale = render({ symbol: 'AAPL', avgCost: 178, shares: 5, targetReturn: 0 });
    expect(rateInput(stale)).toContain('value=""');
    expect(rateInput(stale)).toContain('placeholder="살 때 환율"');
    expect(stale).not.toContain('현재 환율로');
    expect(stale).not.toContain('1,400');
  });

  it('has no purchase FX field for won-cost holdings', () => {
    expect(rateInput(render({ symbol: '005930.KS', avgCost: 70_000, shares: 2, targetReturn: 0 }, 1450))).toBe('');
  });
});

// 2026-12-15: 보유 수량은 1주 단위가 기본, 소수점 거래로 산 경우만 '소수점 수량'을 켠다.
describe('edit modal share quantity step', () => {
  const sharesInput = (html: string) => html.match(/<input[^>]*aria-label="보유 수량 \(주\)"[^>]*>/)?.[0] ?? '';
  const fractionalBox = (html: string) => html.match(/<input type="checkbox"[^>]*>(?=<span>소수점 수량)/)?.[0] ?? '';
  it('steps by whole shares and leaves the decimal option off for whole holdings', () => {
    const html = render({ symbol: 'AAPL', avgCost: 178, shares: 5, targetReturn: 0 });
    expect(sharesInput(html)).toContain('step="1"');
    expect(sharesInput(html)).toContain('inputMode="numeric"');
    expect(fractionalBox(html)).not.toContain('checked');
  });
  it('opens with the decimal option on for a fractional holding', () => {
    const html = render({ symbol: 'AAPL', avgCost: 178, shares: 0.5234, targetReturn: 0 });
    expect(sharesInput(html)).toContain('step="0.0001"');
    expect(fractionalBox(html)).toContain('checked');
  });
});

// 2026-12-23: '내 종목 등록하기'로 추가하면 관심에 담긴 채 창만 '투자 중'으로 열린다.
describe('edit modal opened as a holding', () => {
  const open = (openAs?: 'investing') => {
    usePortfolioStore.setState({ stocks: { investing: [], watching: [{ symbol: 'AAPL', avgCost: 0, shares: 0, targetReturn: 0 }], sold: [] }, editingIdx: 0, macroData: {} });
    usePortfolioStore.getState().setEditingCat('watching', openAs);
    return renderToStaticMarkup(<EditStockModal />);
  };
  it('asks for the purchase price and quantity first, while the stock is still only watched', () => {
    expect(open('investing')).toContain('aria-label="보유 수량 (주)"');
    expect(usePortfolioStore.getState().stocks.watching).toHaveLength(1);
    expect(usePortfolioStore.getState().stocks.investing).toHaveLength(0);
  });
  it('opens a watched stock as watched the next time', () => {
    open('investing');
    expect(open()).toContain('목표 매수가');
    expect(open()).not.toContain('aria-label="보유 수량 (주)"');
  });
});
