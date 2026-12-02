import type { MacroEntry, StockItem } from '@/config/constants';
import { findCanonicalSnapshotNearDate, getDateDaysAgo, type DailySnapshot } from '@/utils/dailySnapshot';
import { holdingQuoteOf, holdingTotals, holdingsForTotals } from '@/utils/mergedHoldings';
import { getStockIdentityKey } from '@/utils/stockCurrency';

export type BenchmarkComparison =
  | { status: 'ready'; myTodayPct: number; spTodayPct: number; alpha: number; cumulativeReturn: number | null; hasYesterdaySnap: boolean }
  /** 일부 종목 시세나 현재 환율이 없어 오늘 비교를 보류. 몇 종목(회사 기준)이 빠졌는지 화면에 밝힌다. */
  | { status: 'withheld'; reason: 'missing-prices' | 'missing-fx' | 'missing-change'; missingPrices: number; holdingCount: number };

/**
 * '오늘 시장 대비' — 포트폴리오 오늘 변동률과 S&P 500 오늘 변동률(같은 시간 축).
 * 홈과 같은 holdingTotals를 쓴다. 시세 없는 종목을 조용히 빼고 비교하면 남은 종목만의 변동률이
 * 내 포트폴리오처럼 보이므로, 하나라도 비면 비교를 보류하고 빠진 종목 수를 알린다.
 */
export function buildBenchmarkComparison(investing: StockItem[], macroData: Record<string, unknown>, dailySnapshots: DailySnapshot[]): BenchmarkComparison | null {
  const holdings = holdingsForTotals(investing);
  if (holdings.length === 0) return null;
  const sp = macroData['S&P 500'] as MacroEntry | undefined;
  const spTodayPct = sp?.changePercent;
  // An unknown index comparison must not imply a flat market or fabricated alpha.
  if (typeof spTodayPct !== 'number' || !Number.isFinite(spTodayPct)) return null;

  const totals = holdingTotals(holdings, macroData, 'KRW');
  // 같은 회사를 여러 계좌에 등록해도 한 종목으로 센다 — holdingCount(회사 수)와 같은 단위.
  const missingCompanies = new Set(holdings.filter(stock => holdingQuoteOf(stock.symbol, macroData) === null)
    .map(stock => getStockIdentityKey(stock.symbol))).size;
  if (missingCompanies > 0) return { status: 'withheld', reason: 'missing-prices', missingPrices: missingCompanies, holdingCount: totals.count };
  if (totals.missingFx) return { status: 'withheld', reason: 'missing-fx', missingPrices: 0, holdingCount: totals.count };
  if (totals.dayPct === null) return { status: 'withheld', reason: 'missing-change', missingPrices: 0, holdingCount: totals.count };

  const ySnap = findCanonicalSnapshotNearDate(dailySnapshots, getDateDaysAgo(1), 2);
  return {
    status: 'ready',
    myTodayPct: totals.dayPct,
    spTodayPct,
    alpha: totals.dayPct - spTodayPct,
    // 홈과 같은 원화 손익률 — 매수 환율·매수가가 비면 보류(null).
    cumulativeReturn: totals.pnlPct,
    hasYesterdaySnap: !!ySnap,
  };
}
