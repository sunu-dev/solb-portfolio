import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EconomicEvent } from '@/lib/economicEvents';
import { GUEST_WATCHLIST_KEY } from '@/lib/guestWatchlist';
import { formatAmountInput, looksLikeWon, parseAmountInput, pickMarketStory, saveStarterStocks, starterPosition } from '@/lib/starterStocks';
import { MAX_STOCK_PICKS, togglePick, type StockPick } from '@/lib/stockPicks';
import { usePortfolioStore } from '@/store/portfolioStore';

const samsung = { symbol: '005930.KS', name: '삼성전자' }, nvidia = { symbol: 'NVDA', name: '엔비디아' };
const initial = usePortfolioStore.getState();
let storage: Map<string, string>;
const alert = vi.fn();

beforeEach(() => {
  storage = new Map([[GUEST_WATCHLIST_KEY, JSON.stringify({ v: 1, items: [samsung, nvidia] })]]);
  const local = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value); }, removeItem: (key: string) => { storage.delete(key); }, key: () => null, length: 0, clear: () => storage.clear() };
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { alert, localStorage: local }));
  vi.stubGlobal('alert', alert);
  alert.mockReset();
  usePortfolioStore.setState({ ...initial, portfolioOwnerId: 'member', portfolioCloudLoadStatus: 'ready', stocks: { investing: [], watching: [], sold: [] } }, true);
});
afterEach(() => { usePortfolioStore.setState(initial, true); vi.unstubAllGlobals(); });
const stocks = () => usePortfolioStore.getState().stocks;

describe('첫 안내 저장', () => {
  it('산 가격을 적은 종목은 보유로, 나머지는 관심으로 담고 브라우저 목록을 정리한다', () => {
    expect(saveStarterStocks([{ ...samsung, held: { avgCost: 175000, shares: 10 } }, nvidia])).toEqual({ ok: true, holding: 1, watching: 1 });
    expect(stocks().investing).toMatchObject([{ symbol: '005930.KS', avgCost: 175000, shares: 10 }]);
    expect(stocks().watching.map(stock => stock.symbol)).toEqual(['NVDA']);
    expect(storage.has(GUEST_WATCHLIST_KEY)).toBe(false);
  });

  it('묻지 않은 매수 환율을 지어내지 않는다', () => {
    saveStarterStocks([{ ...nvidia, held: { avgCost: 150.5, shares: 0.25 } }]);
    expect(stocks().investing[0]).toMatchObject({ avgCost: 150.5, shares: 0.25 });
    expect(stocks().investing[0].purchaseRate).toBeUndefined();
  });

  it('두 번 눌러도 같은 종목이 두 번 들어가거나 알림창이 뜨지 않는다', () => {
    const picks = [{ ...samsung, held: { avgCost: 175000, shares: 10 } }, nvidia];
    saveStarterStocks(picks);
    expect(saveStarterStocks(picks)).toEqual({ ok: true, holding: 0, watching: 0 });
    expect(stocks().investing).toHaveLength(1);
    expect(stocks().watching).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
  });

  it.each([
    ['불러오는 중', { portfolioCloudLoadStatus: 'loading' as const }, '기존 기록을 불러온 뒤'],
    ['저장 충돌', { portfolioSyncStatus: 'conflict' as const }, '충돌'],
    ['로그아웃', { portfolioOwnerId: null }, '다시 로그인'],
  ])('%s이면 아무것도 넣거나 지우지 않고 이유를 돌려준다', (_, change, reason) => {
    usePortfolioStore.setState(change);
    const result = saveStarterStocks([{ ...samsung, held: { avgCost: 1, shares: 1 } }, nvidia]);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(reason) });
    expect(stocks()).toEqual({ investing: [], watching: [], sold: [] });
    expect(storage.has(GUEST_WATCHLIST_KEY)).toBe(true);
    expect(alert).not.toHaveBeenCalled();
  });
});

describe('산 가격 적기', () => {
  it.each([['175000', '175,000'], ['1234.50', '1,234.50'], ['0.25', '0.25'], ['.5', '0.5'], ['1.2.3', '1.23'], ['12원', '12'], ['007', '7'], ['', '']])('%s → %s', (typed, shown) => {
    expect(formatAmountInput(typed)).toBe(shown);
  });
  it('0과 빈칸은 값으로 보지 않는다', () => {
    expect(parseAmountInput('1,234.5')).toBe(1234.5);
    for (const text of ['', '0', '0.', '.']) expect(parseAmountInput(text)).toBeNull();
  });
  it('지금 금액과 차이를 계산한다', () => {
    const quote = { price: 178900, change: 1900, changePct: 1.07, asOf: '' };
    const position = starterPosition(quote, 175000, 10);
    expect(position).toMatchObject({ value: 1789000, diff: 39000, sinceClose: 19000 });
    expect(position.diffPct).toBeCloseTo(2.23, 2);
  });
  it('미국 주식 가격을 원화로 적으면 알아챈다. 많이 오른 종목은 의심하지 않는다', () => {
    const quote = { price: 180, change: 0, changePct: 0, asOf: '' };
    expect(looksLikeWon(quote, 250000)).toBe(true);
    expect(looksLikeWon(quote, 900)).toBe(false);
    expect(looksLikeWon({ ...quote, price: 5 }, 700)).toBe(false);
  });
});

describe('종목 고르기', () => {
  it('다시 누르면 빼고, 한도를 넘으면 더하지 않는다', () => {
    let picks: StockPick[] = [];
    for (let i = 0; i < MAX_STOCK_PICKS + 1; i++) picks = togglePick(picks, { symbol: `S${i}`, name: `${i}` });
    expect(picks).toHaveLength(MAX_STOCK_PICKS);
    expect(togglePick(picks, picks[0])).toHaveLength(MAX_STOCK_PICKS - 1);
  });
});

describe('시장 이야기 고르기', () => {
  const now = Date.parse('2026-12-24T01:00:00Z');
  const event = (kind: EconomicEvent['kind'], at: string, actual?: string, previous?: string) =>
    ({ key: `${kind}-${at}`, kind, title: kind, at, timeKnown: true, ...(actual ? { result: { headline: `${kind} 결과`, actual, previous, sourceUrl: 'https://example.com' } } : {}) }) as unknown as EconomicEvent;

  it('최근 7일 안에 숫자가 나온 가장 최근 발표를 고른다', () => {
    const story = pickMarketStory([event('cpi', '2026-12-18T13:30:00Z', '2.9%'), event('pce', '2026-12-23T13:30:00Z', '3.8%', '3.9%'), event('jobs', '2026-12-23T14:00:00Z')], now);
    expect(story?.event.kind).toBe('pce');
    expect(story?.steps.length).toBeGreaterThan(1);
  });
  it('휴장과 개별 회사 실적, 오래된 발표만 있으면 고르지 않는다', () => {
    expect(pickMarketStory([event('holiday', '2026-12-23T00:00:00Z', '휴장'), event('earnings', '2026-12-23T21:00:00Z', '$1'), event('cpi', '2026-12-01T13:30:00Z', '2.9%')], now)).toBeNull();
  });
  it.each([['4.00~4.25%', '3.75~4.00%', '올려'], ['3.50~3.75%', '3.75~4.00%', '내려'], ['3.75~4.00%', '3.75~4.00%', '']])('금리 결정 %s(이전 %s)에 맞는 설명을 쓴다', (actual, previous, word) => {
    const story = pickMarketStory([event('fomc', '2026-12-22T19:00:00Z', actual, previous)], now);
    if (word) expect(story?.steps[0][0]).toContain(word);
    else expect(story?.steps[0][0]).not.toMatch(/올려|내려/);
  });
  it('이전 금리를 모르면 올렸는지 내렸는지 지어내지 않는다', () => {
    expect(pickMarketStory([event('fomc', '2026-12-22T19:00:00Z', '3.75~4.00%')], now)).toBeNull();
  });
});
