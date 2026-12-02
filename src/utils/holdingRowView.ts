import type { StockItem } from '@/config/constants';
import { amountIn, holdingAmounts, quoteCurrencyOf, type HoldingFx } from './mergedHoldings';
import { getStockCurrency, type StockCurrency } from './stockCurrency';

export type RowCategory = 'investing' | 'watching' | 'sold';
export interface Money { value: number; unit: StockCurrency }

export interface HoldingRowView {
  /** 현재 보유 행의 평가 손익. 매도 완료·관심 행에는 현재가 손익을 만들지 않는다. */
  pnl: (Money & { pct: number; basis: 'display' | 'usd-no-purchase-rate' | 'native-no-fx' }) | null;
  /** pnl이 없을 때 칸에 보여줄 말 */
  pnlNote: string;
  /** 원화 손익을 주가 몫과 환율 몫으로 나눈 값(매수 환율이 있는 달러 매입만) */
  split: { stock: number; fx: number } | null;
  /** 매입 통화 기준 수익률 — 목표 수익률과 비교 */
  goalPct: number | null;
  /** 보유 비중(%). 매도 완료·관심·합계 미확정이면 null */
  weightPct: number | null;
  price: Money | null;
  change: Money | null;
  avgCost: Money | null;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** 표시 통화로 바꿀 수 없으면(현재 환율 미확인) 원래 통화 그대로 보여준다. */
export function displayMoney(value: number, from: StockCurrency, to: StockCurrency, fx: HoldingFx): Money {
  const converted = amountIn(value, from, to, fx);
  return converted === null ? { value, unit: from } : { value: converted, unit: to };
}

/** 평균 매수가 표시: 달러 매입을 원화로 볼 때는 매수 환율이 있을 때만 환산한다. */
export function avgCostMoney(stock: StockItem, currency: StockCurrency, fx: HoldingFx): Money | null {
  if (!positive(stock.avgCost)) return null;
  const costUnit = getStockCurrency(stock.symbol, stock.currency);
  if (costUnit === 'USD' && currency === 'KRW') {
    return positive(stock.purchaseRate) ? { value: stock.avgCost * stock.purchaseRate, unit: 'KRW' } : { value: stock.avgCost, unit: 'USD' };
  }
  return displayMoney(stock.avgCost, costUnit, currency, fx);
}

/**
 * 보유 목록 한 행의 숫자 — 홈(holdingTotals)·상세와 같은 holdingAmounts 규칙.
 * @param portfolioValue 같은 통화로 계산한 현재 보유 전체 평가액(합계를 확정하지 못하면 null)
 */
export function holdingRowView(stock: StockItem, category: RowCategory, quote: { c: number; d?: unknown } | null,
  fx: HoldingFx, currency: StockCurrency, portfolioValue: number | null): HoldingRowView {
  const quoteUnit = quoteCurrencyOf(stock.symbol);
  const costUnit = getStockCurrency(stock.symbol, stock.currency);
  const price = quote && positive(quote.c) ? quote.c : null;
  const change = price !== null && typeof quote?.d === 'number' && Number.isFinite(quote.d) ? quote.d : null;
  const base = {
    price: price === null ? null : displayMoney(price, quoteUnit, currency, fx),
    change: change === null ? null : displayMoney(Math.abs(change), quoteUnit, currency, fx),
    avgCost: avgCostMoney(stock, currency, fx),
  };
  if (category !== 'investing' || !positive(stock.shares)) {
    return { ...base, pnl: null, split: null, goalPct: null, weightPct: null,
      pnlNote: category === 'sold' ? '매도 완료' : '미보유' };
  }
  const shown = holdingAmounts(stock, quote, fx, currency);
  let pnl: HoldingRowView['pnl'] = shown.pnl !== null && shown.pnlPct !== null
    ? { value: shown.pnl, unit: currency, pct: shown.pnlPct, basis: 'display' } : null;
  if (!pnl && !shown.missingPrice && !shown.missingCost) {
    // 홈과 같은 규칙: 원화 손익에는 매수 환율이 필요하다. 없으면 주가로만 본 달러 손익을 밝혀서 보여준다.
    const fallbackUnit: StockCurrency = currency === 'KRW' && shown.missingPurchaseRate ? 'USD' : quoteUnit;
    const fallback = fallbackUnit === currency ? null : holdingAmounts(stock, quote, fx, fallbackUnit);
    if (fallback?.pnl != null && fallback.pnlPct !== null) {
      pnl = { value: fallback.pnl, unit: fallbackUnit, pct: fallback.pnlPct,
        basis: currency === 'KRW' && shown.missingPurchaseRate ? 'usd-no-purchase-rate' : 'native-no-fx' };
    }
  }
  const pnlNote = shown.missingPrice ? '시세 확인 중' : shown.missingCost ? '매입가 미입력' : shown.missingFx ? '환율 미확인' : '-';
  const rateKnown = !fx.stale && positive(fx.rate);
  const split = currency === 'KRW' && costUnit === 'USD' && quoteUnit === 'USD' && positive(stock.purchaseRate)
    && rateKnown && price !== null && positive(stock.avgCost)
    ? { stock: (price - stock.avgCost) * stock.shares * fx.rate, fx: stock.avgCost * stock.shares * (fx.rate - stock.purchaseRate) }
    : null;
  const priceInCost = price === null ? null : amountIn(price, quoteUnit, costUnit, fx);
  const goalPct = priceInCost !== null && positive(stock.avgCost) ? (priceInCost - stock.avgCost) / stock.avgCost * 100 : null;
  const weightPct = shown.value !== null && portfolioValue !== null && portfolioValue > 0 ? shown.value / portfolioValue * 100 : null;
  return { ...base, pnl, pnlNote, split, goalPct, weightPct };
}
