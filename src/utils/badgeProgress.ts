import type { PortfolioStocks } from '@/config/constants';
import { resolveUsdKrwState } from '@/utils/koreanNumber';
import { holdingAmounts, holdingQuoteOf, isRegisteredHolding, type HoldingFx } from '@/utils/mergedHoldings';
import { getStockCurrency } from '@/utils/stockCurrency';

export interface BadgeHoldingProgress {
  /** 실제로 등록한 종목 수(보유·관심·매도 완료). 샘플(demo)은 세지 않는다. */
  totalStocks: number;
  /** 손익을 확인할 수 있고 이익인 보유 종목 수 */
  profitCount: number;
  /** 보유 종목이 하나 이상이고, 모두 손익을 확인할 수 있으며 모두 이익 */
  allProfit: boolean;
  /** 목표 수익률을 정한 보유 종목 중 하나라도 도달 */
  targetHit: boolean;
}

/**
 * 성취 배지의 종목·수익 조건.
 *
 * 2026-12-02 재감사(P-14a·N3): 샘플 보유가 실제 배지를 열었고, 수익 판정은 현재가와 평균 매수가를
 * 통화·환율 없이 바로 비교했다(원화로 기록한 미국 종목은 늘 이익·손실이 뒤집힐 수 있었다).
 * 이제 샘플은 빼고, 손익은 홈과 같은 규칙(holdingAmounts)으로 기록한 통화 기준에서 계산한다.
 * 시세·매수가·환율이 없어 계산할 수 없으면 이익으로 세지 않는다.
 */
export function badgeHoldingProgress(
  stocks: PortfolioStocks,
  quotes: Record<string, unknown>,
  fx: HoldingFx = resolveUsdKrwState(quotes),
): BadgeHoldingProgress {
  const real = [...(stocks.investing || []), ...(stocks.watching || []), ...(stocks.sold || [])].filter(stock => !stock.demo);
  const holdings = (stocks.investing || []).filter(isRegisteredHolding);
  let profitCount = 0;
  let allProfit = holdings.length > 0;
  let targetHit = false;
  for (const stock of holdings) {
    const amounts = holdingAmounts(stock, holdingQuoteOf(stock.symbol, quotes), fx, getStockCurrency(stock.symbol, stock.currency));
    if (amounts.pnl === null || amounts.pnlPct === null) { allProfit = false; continue; }
    if (amounts.pnl > 0) profitCount++;
    else allProfit = false;
    if (stock.targetReturn > 0 && amounts.pnlPct >= stock.targetReturn) targetHit = true;
  }
  return { totalStocks: real.length, profitCount, allProfit, targetHit };
}
