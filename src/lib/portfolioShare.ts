import type { StockItem } from '@/config/constants';
import { resolveUsdKrwState } from '@/utils/koreanNumber';
import { holdingQuoteOf, holdingTotals } from '@/utils/mergedHoldings';
import { getStockIdentityKey, type StockCurrency } from '@/utils/stockCurrency';

export type ShareBasisReason = 'missing-current-fx' | 'missing-purchase-fx';

/**
 * 공유 수치는 실제 보유와 샘플을 섞지 않고, 시세가 확인된 종목만 계산한다.
 * 수익률은 홈과 같은 계산(holdingTotals)이다. 원화 수익률에는 현재 환율과 미국 종목의 매수 환율이
 * 모두 필요하다. 하나라도 없으면 임시 환율(1,400원)로 원화 수익률을 만들지 않고, 주가 변화만 본
 * 달러 기준으로 바꿔 그 사실을 밝힌다. 달러 기준도 만들 수 없으면(한국 종목 + 환율 미확인) 보류한다.
 */
export function buildPortfolioShareSummary(stocks: StockItem[], quotes: Record<string, unknown>) {
  const holdings = stocks.filter(stock => stock.avgCost > 0 && stock.shares > 0);
  const realHoldings = holdings.filter(stock => !stock.demo);
  const isSample = realHoldings.length === 0 && holdings.length > 0;
  // holdingTotals는 샘플을 실제 합계에서 빼므로, 샘플만 공유할 때는 표시를 떼고 계산한다.
  const selected = (isSample ? holdings : realHoldings).map(stock => ({ ...stock, demo: false }));
  const fx = resolveUsdKrwState(quotes);
  const grouped = new Map<string, StockItem[]>();
  for (const stock of selected) {
    const key = getStockIdentityKey(stock.symbol);
    grouped.set(key, [...(grouped.get(key) ?? []), stock]);
  }
  const priced = [...grouped.values()].filter(lots => lots.every(lot => holdingQuoteOf(lot.symbol, quotes) !== null));

  const totalsIn = (currency: StockCurrency) => {
    const groups = priced.map(lots => holdingTotals(lots, quotes, currency, fx));
    return groups.every(group => group.pnl !== null && group.cost !== null && group.cost > 0) ? groups : null;
  };
  const krw = priced.length ? totalsIn('KRW') : null;
  const usd = krw ? null : priced.length ? totalsIn('USD') : null;
  const groups = krw ?? usd;
  const basis: StockCurrency | null = krw ? 'KRW' : usd ? 'USD' : null;
  const basisReason: ShareBasisReason | null = basis === 'KRW' || !priced.length ? null
    : fx.stale ? 'missing-current-fx' : 'missing-purchase-fx';

  const totalCost = groups?.reduce((sum, group) => sum + (group.cost ?? 0), 0) ?? 0;
  const totalPnl = groups?.reduce((sum, group) => sum + (group.pnl ?? 0), 0) ?? 0;
  const gainCount = groups?.filter(group => (group.pnl ?? 0) > 0).length ?? 0;

  return {
    isSample,
    sampleExcluded: !isSample && holdings.some(stock => stock.demo),
    holdingCount: grouped.size,
    quotedHoldingCount: priced.length,
    missingQuoteCount: grouped.size - priced.length,
    /** 'KRW' = 원화 환산, 'USD' = 주가만 본 달러 기준, null = 계산 보류 */
    basis,
    basisReason,
    totalPnlPct: groups && totalCost > 0 ? totalPnl / totalCost * 100 : null,
    gainCount,
    gainRatio: groups && priced.length > 0 ? Math.round(gainCount / priced.length * 100) : null,
  };
}
