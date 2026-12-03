import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CandleRaw, PortfolioStocks, StockItem } from '@/config/constants';
import type { DailySnapshot } from '@/utils/dailySnapshot';

const state = vi.hoisted(() => ({
  stocks: { investing: [], watching: [], sold: [] } as PortfolioStocks,
  macroData: {} as Record<string, unknown>,
  rawCandles: {} as Record<string, CandleRaw>,
  dailySnapshots: [] as DailySnapshot[],
  currency: 'KRW' as const,
}));
vi.mock('@/store/portfolioStore', () => ({
  usePortfolioStore: (select?: (value: typeof state) => unknown) => (select ? select(state) : state),
}));

import {
  bestRecordedDay,
  buildChapterStats,
  coverageNote,
  monthPriceChange,
  periodPriceChange,
} from '@/utils/monthlyChapter';
import {
  archiveChapters,
  isLegacyChapter,
  isShelfVisible,
  loadChapters,
  saveChapter,
  type ArchivedChapter,
} from '@/utils/chapterArchive';
import MonthlyWrapped, { archivedView } from '@/components/portfolio/MonthlyWrapped';
import { parseTradeAction } from '@/components/portfolio/TradePatternMirror';

const values = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  } satisfies Storage,
});
beforeEach(() => values.clear());

/** 한국 종목 일봉 — 실제 일봉처럼 09:00 KST(00:00 UTC) 시각 */
const krCandles = (rows: Array<[string, number]>): CandleRaw => ({
  s: 'ok',
  t: rows.map(([day]) => Date.parse(`${day}T00:00:00Z`) / 1000),
  c: rows.map(([, close]) => close), o: rows.map(([, close]) => close), h: rows.map(([, close]) => close), l: rows.map(([, close]) => close),
  v: rows.map(() => 1),
});
/** 미국 종목 일봉 — 09:30 ET(겨울 14:30 UTC) 시각 */
const usCandles = (rows: Array<[string, number]>): CandleRaw => ({
  s: 'ok',
  t: rows.map(([day]) => Date.parse(`${day}T14:30:00Z`) / 1000),
  c: rows.map(([, close]) => close), o: rows.map(([, close]) => close), h: rows.map(([, close]) => close), l: rows.map(([, close]) => close),
  v: rows.map(() => 1),
});
const holding = (symbol: string, shares: number, extra: Partial<StockItem> = {}): StockItem => ({ symbol, shares, avgCost: 10_000, targetReturn: 0, ...extra });
const fx = { rate: 1400, stale: false };

describe('한 달 주가 변화 — 같은 종목들의 기준가로 나눈다', () => {
  it('두 종목 중 한 종목만 자료가 있으면 그 종목 기준으로 +10%이고, 전체 원금으로 나눈 +1%가 아니다', () => {
    state.stocks = { investing: [holding('005930.KS', 10, { avgCost: 9_000 }), holding('000660.KS', 10, { avgCost: 90_000 })], watching: [], sold: [] };
    state.macroData = { '005930.KS': { c: 11_000 }, '000660.KS': { c: 95_000 } };
    state.rawCandles = { '005930.KS': krCandles([['2026-10-30', 10_000], ['2026-11-27', 11_000]]) };
    const stats = buildChapterStats({ ...state, snapshots: [], now: new Date('2026-11-28T07:00:00Z') })!;
    expect(stats.totalAbsReturn).toBe(10_000);
    expect(stats.totalPctReturn).toBeCloseTo(10, 6);
    expect(stats.coveredCount).toBe(1);
    expect(stats.holdingCount).toBe(2);
    expect(coverageNote(stats.coveredCount, stats.holdingCount)).toBe('전체 2개 중 1개 종목 기준');
  });

  it('기준가는 전달 마지막 거래일 종가다 — 이달 첫 종가로 잡아 첫 거래일 움직임을 빼지 않는다', () => {
    const change = monthPriceChange({
      chapterId: '2026-11',
      holdings: [{ symbol: '005930.KS', shares: 1 }],
      rawCandles: { '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-02', 110], ['2026-11-30', 121]]) },
      fx, end: { kind: 'closed' },
    })!;
    expect(change.pct).toBeCloseTo(21, 6);
  });

  it('미국 종목은 뉴욕 거래일로 달을 나눈다 — 11월 30일 장은 11월, 12월 1일 장은 12월', () => {
    const rawCandles = { AAPL: usCandles([['2026-10-30', 100], ['2026-11-30', 120], ['2026-12-01', 150]]) };
    const change = monthPriceChange({ chapterId: '2026-11', holdings: [{ symbol: 'AAPL', shares: 1 }], rawCandles, fx, end: { kind: 'closed' } })!;
    expect(change.pct).toBeCloseTo(20, 6);
    expect(change.amountKrw).toBe(20 * 1400);
  });

  it('환율을 모르면 다른 통화 종목은 빼고 몇 개 종목 기준인지 남긴다', () => {
    const change = monthPriceChange({
      chapterId: '2026-11',
      holdings: [{ symbol: 'AAPL', shares: 1 }, { symbol: '005930.KS', shares: 1 }],
      rawCandles: { AAPL: usCandles([['2026-10-30', 100], ['2026-11-30', 120]]), '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-30', 105]]) },
      fx: { rate: 1400, stale: true }, end: { kind: 'closed' },
    })!;
    expect(change.covered).toBe(1);
    expect(change.total).toBe(2);
    expect(change.pct).toBeCloseTo(5, 6);
  });

  it('어제 장 마감 값도 같은 계산이라 하루 차이를 %p로 비교할 수 있다', () => {
    state.stocks = { investing: [holding('005930.KS', 1)], watching: [], sold: [] };
    state.macroData = { '005930.KS': { c: 121 } };
    state.rawCandles = { '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-26', 105], ['2026-11-27', 110]]) };
    const stats = buildChapterStats({ ...state, snapshots: [], now: new Date('2026-11-28T05:00:00Z') })!;
    expect(stats.totalPctReturn).toBeCloseTo(21, 6);
    expect(stats.prevTotalPctReturn).toBeCloseTo(10, 6);
  });

  it('등록한 보유가 있으면 체험용 샘플은 빼고, 샘플만 있으면 샘플이라고 표시한다', () => {
    const rawCandles = { '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-27', 110]]), AAPL: usCandles([['2026-10-30', 100], ['2026-11-27', 300]]) };
    const mixed = buildChapterStats({
      stocks: { investing: [holding('005930.KS', 1), holding('AAPL', 5, { demo: true })], watching: [], sold: [] },
      macroData: { '005930.KS': { c: 110 }, AAPL: { c: 300 }, 'USD/KRW': { value: 1400 } }, rawCandles, snapshots: [],
      now: new Date('2026-11-28T05:00:00Z'),
    })!;
    expect(mixed.holdingCount).toBe(1);
    expect(mixed.totalPctReturn).toBeCloseTo(10, 6);
    expect(mixed.sample).toBe(false);
    const sampleOnly = buildChapterStats({
      stocks: { investing: [holding('005930.KS', 1, { demo: true })], watching: [], sold: [] },
      macroData: { '005930.KS': { c: 110 } }, rawCandles, snapshots: [], now: new Date('2026-11-28T05:00:00Z'),
    })!;
    expect(sampleOnly.sample).toBe(true);
  });

  it('홈 최근 31일과 차트 1개월은 같은 함수·같은 규칙이라 같은 숫자다', () => {
    const now = Date.parse('2026-12-02T05:00:00Z');
    const holdings = [{ symbol: '005930.KS', shares: 2 }, { symbol: 'AAPL', shares: 1 }];
    const rawCandles = {
      '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-02', 102], ['2026-12-01', 120]]),
      AAPL: usCandles([['2026-10-30', 200], ['2026-10-31', 210], ['2026-12-01', 180]]),
    };
    const quotes = { '005930.KS': { c: 121 }, AAPL: { c: 181 } };
    const change = periodPriceChange({ holdings, rawCandles, quotes, fx, nowMs: now, days: 31 })!;
    // 홈 '최근 31일'의 규칙을 그대로 손으로 계산: 31일 전 시각(11월 1일 05:00 UTC)까지의 마지막 종가 → 지금 시세.
    // 11월 2일 한국 일봉은 그 뒤라 10월 30일 종가가, 미국은 10월 31일 일봉이 기준이다.
    const past = 100 * 2 + 210 * 1400;
    const current = 121 * 2 + 181 * 1400;
    expect(change.pct).toBeCloseTo(((current - past) / past) * 100, 9);
  });
});

describe('평가금액이 가장 많이 늘어난 날', () => {
  const snap = (date: string, shares: number, value: number): DailySnapshot => ({
    date, schemaVersion: 2, valuationCurrency: 'KRW', totalValue: value, totalCost: 0, totalValueKrw: value, totalCostKrw: 100_000,
    valueScope: 'all-holdings', stocks: [{ symbol: '005930.KS', avgCost: 10_000, shares, currentPrice: value / shares }],
  });
  it('보유 수량이 바뀐 날(추가 매수)은 가격 변화가 아니라서 고르지 않는다', () => {
    const best = bestRecordedDay([snap('2026-11-10', 10, 100_000), snap('2026-11-11', 20, 210_000), snap('2026-11-12', 20, 220_000)], '2026-11-01', '2026-11-30');
    expect(best?.date).toBe('2026-11-12');
    expect(best?.pctChange).toBeCloseTo((10_000 / 210_000) * 100, 6);
  });
});

describe('챕터 책장 저장·다시 계산', () => {
  const stocks = (): PortfolioStocks => ({ investing: [holding('005930.KS', 10), holding('000660.KS', 10)], watching: [], sold: [] });
  const both = {
    '005930.KS': krCandles([['2026-10-30', 10_000], ['2026-11-30', 11_000]]),
    '000660.KS': krCandles([['2026-10-30', 20_000], ['2026-11-30', 21_000]]),
  };
  const one = { '005930.KS': both['005930.KS'] };

  it('끝난 달이라도 일부 종목 자료만 왔으면 바로 저장하지 않고, 3일이 지나면 일부 기준으로 저장한 뒤 자료가 모이면 다시 계산한다', () => {
    expect(archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: one, snapshots: [], now: new Date('2026-12-01T03:00:00Z') })).toEqual([]);
    expect(loadChapters()).toEqual([]);

    const partial = archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: one, snapshots: [], now: new Date('2026-12-04T03:00:00Z') });
    expect(partial).toHaveLength(1);
    expect(partial[0]).toMatchObject({ chapterId: '2026-11', version: 2, coverage: { covered: 1, total: 2 }, quantitySource: 'holdings-at-archive', quantityDate: '2026-12-04' });
    expect(partial[0].totalPctReturn).toBeCloseTo(10, 6);

    const repaired = archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: both, snapshots: [], now: new Date('2026-12-05T03:00:00Z') });
    expect(repaired[0]).toMatchObject({ coverage: { covered: 2, total: 2 } });
    expect(repaired[0].totalAbsReturn).toBe(20_000);
    expect(repaired[0].totalPctReturn).toBeCloseTo((20_000 / 300_000) * 100, 6);

    // 모든 종목을 계산한 기록은 다시 계산하지 않는다(자료가 바뀌어도 그대로).
    const changed = { ...both, '005930.KS': krCandles([['2026-10-30', 10_000], ['2026-11-30', 30_000]]) };
    expect(archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: changed, snapshots: [], now: new Date('2026-12-06T03:00:00Z') })).toEqual([]);
    expect(loadChapters()[0].totalAbsReturn).toBe(20_000);
  });

  it('예전 방식으로 저장된 11월 기록은 앱을 열면 지금 방식으로 다시 계산하고 키워드는 지킨다', () => {
    const legacy: ArchivedChapter = {
      chapterId: '2026-11', monthLabel: '11월', keyword: '분할 매수의 달', totalPctReturn: 1.0, totalAbsReturn: 10_000,
      valuationCurrency: 'KRW', championSymbol: '005930.KS', championPctReturn: 10, notesCount: 0, memoStreak: 0,
      bestDayDate: null, bestDayPctChange: null, archivedAt: '2026-12-01T00:00:00.000Z',
    };
    saveChapter(legacy);
    expect(isLegacyChapter(loadChapters()[0])).toBe(true);
    const saved = archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: one, snapshots: [], now: new Date('2026-12-03T03:00:00Z') });
    expect(saved).toHaveLength(1);
    const stored = loadChapters()[0];
    expect(stored).toMatchObject({ chapterId: '2026-11', version: 2, keyword: '분할 매수의 달', coverage: { covered: 1, total: 2 } });
    expect(stored.totalPctReturn).toBeCloseTo(10, 6);
  });

  it('그 달 기록이 있으면 그 달 마지막 기록의 보유 수량으로 계산한다', () => {
    const record: DailySnapshot = {
      date: '2026-11-28', schemaVersion: 2, valuationCurrency: 'KRW', totalValue: 0, totalCost: 0, totalValueKrw: 0, totalCostKrw: 0,
      valueScope: 'all-holdings', stocks: [{ symbol: '005930.KS', avgCost: 10_000, shares: 3, currentPrice: 11_000 }],
    };
    const [saved] = archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: both, snapshots: [record], now: new Date('2026-12-02T03:00:00Z') });
    expect(saved).toMatchObject({ quantitySource: 'month-record', quantityDate: '2026-11-28', coverage: { covered: 1, total: 1 } });
    expect(saved.totalAbsReturn).toBe(3_000);
  });

  it('체험용 샘플만 있으면 책장을 만들지 않고, 다시 계산할 수 없는 예전 빈 기록은 책장에 보이지 않는다', () => {
    const sampleOnly: PortfolioStocks = { investing: [holding('005930.KS', 10, { demo: true })], watching: [], sold: [] };
    expect(archiveChapters({ stocks: sampleOnly, macroData: {}, rawCandles: both, snapshots: [], now: new Date('2026-12-02T03:00:00Z') })).toEqual([]);
    const oldEmpty: ArchivedChapter = {
      chapterId: '2026-09', monthLabel: '9월', keyword: null, totalPctReturn: 3, totalAbsReturn: 3, championSymbol: null, championPctReturn: null,
      notesCount: 0, memoStreak: 0, bestDayDate: null, bestDayPctChange: null, archivedAt: '2026-10-01T00:00:00.000Z',
    };
    saveChapter(oldEmpty);
    archiveChapters({ stocks: stocks(), macroData: {}, rawCandles: both, snapshots: [], now: new Date('2026-12-02T03:00:00Z') });
    const september = loadChapters().find(chapter => chapter.chapterId === '2026-09')!;
    expect(isLegacyChapter(september)).toBe(true);
    expect(isShelfVisible(september)).toBe(false);
    expect(isShelfVisible({ ...september, keyword: '첫 투자' })).toBe(true);
  });
});

describe('책장에서 고른 달의 회고', () => {
  const november: ArchivedChapter = {
    chapterId: '2026-11', monthLabel: '11월', keyword: null, totalPctReturn: 10, totalAbsReturn: 10_000, valuationCurrency: 'KRW',
    championSymbol: '005930.KS', championPctReturn: 10, notesCount: 2, memoStreak: 2, bestDayDate: null, bestDayPctChange: null,
    archivedAt: '2026-12-02T00:00:00.000Z', version: 2, coverage: { covered: 1, total: 2 }, quantityDate: '2026-11-28', quantitySource: 'month-record',
  };

  it('지난 달을 고르면 그 달 저장 기록으로 그리고, 이번 달 숫자로 대신하지 않는다', () => {
    saveChapter(november);
    state.stocks = { investing: [holding('005930.KS', 1)], watching: [], sold: [] };
    state.macroData = { '005930.KS': { c: 50 } };
    state.rawCandles = { '005930.KS': krCandles([['2026-10-30', 100], ['2026-11-30', 100]]) };
    const html = renderToStaticMarkup(<MonthlyWrapped isOpen chapterId="2026-11" onClose={() => {}} />);
    expect(html).toContain('지난 달 돌아보기');
    expect(html).toContain('2026년 11월의 기록');
    expect(html).not.toContain('이번 달 돌아보기');
  });

  it('저장 기록의 숫자·보유 수량 날짜·일부 종목 기준을 그대로 보여주고, 예전 방식 기록은 숫자를 비운다', () => {
    const view = archivedView(november);
    expect(view.change).toMatchObject({ pct: 10, amountKrw: 10_000, basis: '11월 28일 보유 수량 기준', coverage: '전체 2개 중 1개 종목 기준' });
    const legacy = archivedView({ ...november, version: undefined, coverage: undefined });
    expect(legacy.change).toBeNull();
    expect(legacy.mover).toBeNull();
  });
});

describe('매매 메모 머리말', () => {
  it.each([
    ['[0.5주 추가 매수] 반도체 비중', 'buy'],
    ['[+0.30000000000000004주 매수] 소수점', 'buy'],
    ['[3주 추가 매수] 정수', 'buy'],
    ['[1.25주 매도] 일부 정리', 'sell'],
    ['[첫 매수] 시작', 'buy'],
    ['그냥 메모', 'other'],
  ] as const)('%s → %s', (text, action) => {
    expect(parseTradeAction(text)).toBe(action);
  });
});
