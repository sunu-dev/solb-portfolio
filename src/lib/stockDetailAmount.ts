import type { StockCurrency } from '@/utils/stockCurrency';

export function detailAmountIn(value: number, from: StockCurrency, to: StockCurrency, rate: number | null) {
  if (!Number.isFinite(value)) return null;
  if (from === to) return value;
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return null;
  const converted = from === 'USD' ? value * rate : value / rate;
  return Number.isFinite(converted) ? converted : null;
}
