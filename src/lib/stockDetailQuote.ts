import type { CandleRaw, QuoteData } from '@/config/constants';
import { tradingDate, type IntradayCandles } from '@/lib/intradayCandles';
import { getYahooSymbolCandidates, type StockCurrency } from '@/utils/stockCurrency';

type QuoteFields = Partial<QuoteData>;
export interface DetailPrice {
  source: 'quote' | 'daily' | 'intraday';
  provider?: QuoteData['provider'];
  price: number;
  at: Date | null;
  change: number | undefined;
  percent: number | undefined;
}

export function stockQuoteZone(currency: StockCurrency) {
  return currency === 'KRW' ? 'Asia/Seoul' : 'America/New_York';
}

function asDate(time: number | undefined) {
  if (!Number.isFinite(time) || !time || time < 0) return null;
  const date = new Date(time < 1e12 ? time * 1000 : time);
  return Number.isFinite(date.getTime()) ? date : null;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function selectDetailPrice(quote: QuoteFields | undefined, daily: Pick<CandleRaw, 'c' | 't'> | undefined, currency: StockCurrency): DetailPrice | null {
  const index = (daily?.c.length ?? 0) - 1;
  const close = daily?.c[index];
  const dailyAt = asDate(daily?.t[index]);
  const quoteAt = asDate(quote?.t);
  const zone = stockQuoteZone(currency);
  const useLaterDaily = dailyAt && quoteAt
    && tradingDate(dailyAt.getTime() / 1000, zone) > tradingDate(quoteAt.getTime() / 1000, zone);
  if (positive(close) && (!positive(quote?.c) || useLaterDaily)) {
    return { source: 'daily', price: close, at: dailyAt, change: undefined, percent: undefined };
  }
  if (!quote || !positive(quote.c)) return null;
  let change = Number.isFinite(quote.d) ? quote.d : undefined;
  let percent = Number.isFinite(quote.dp) ? quote.dp : undefined;
  if (positive(quote.pc)) {
    change = quote.c - quote.pc;
    percent = change / quote.pc * 100;
  } else if ((change === 0 || change === undefined) && (percent === 0 || percent === undefined)) {
    // A zero-filled provider row without a reference close cannot establish an unchanged price.
    change = undefined;
    percent = undefined;
  } else if (change !== undefined && percent !== undefined) {
    if (change * percent < 0) {
      change = undefined;
      percent = undefined;
    } else if (change === 0) change = undefined;
    else if (percent === 0) percent = undefined;
  }
  return { source: 'quote', provider: quote.provider, price: quote.c, at: quoteAt, change, percent };
}

/** Session OHLC cannot be recovered from the legacy price-filled Yahoo quote fields. */
export function detailSessionPrices(price: DetailPrice | null, quote: QuoteFields | undefined, daily: CandleRaw | undefined, currency: StockCurrency) {
  if (!price?.at) return null;
  const zone = stockQuoteZone(currency);
  const date = tradingDate(price.at.getTime() / 1000, zone);
  const quoteAt = asDate(quote?.t);
  const sameQuote = quoteAt && tradingDate(quoteAt.getTime() / 1000, zone) === date ? quote : undefined;
  const index = (daily?.t.length ?? 0) - 1;
  const dailyAt = asDate(daily?.t[index]);
  const bar = dailyAt && tradingDate(dailyAt.getTime() / 1000, zone) === date ? daily : undefined;
  function reported(key: 'o' | 'h' | 'l') {
    const actual = sameQuote?.provider === 'Finnhub' || sameQuote?.reportedSessionFields?.includes(key);
    if (actual && positive(sameQuote?.[key])) return sameQuote[key];
    const value = bar?.[key][index];
    return positive(value) ? value : undefined;
  }
  const open = reported('o'), high = reported('h'), low = reported('l');
  const previous = positive(sameQuote?.pc) ? sameQuote.pc : undefined;
  const validRange = (high === undefined || low === undefined || low <= high)
    && (open === undefined || high === undefined || open <= high) && (open === undefined || low === undefined || open >= low);
  if (!previous && (!validRange || !open && !high && !low)) return null;
  return { date, previous, open: validRange ? open : undefined, high: validRange ? high : undefined, low: validRange ? low : undefined };
}

export interface ChartDetailPrice extends DetailPrice {
  symbol: string;
  currency: StockCurrency;
  source: 'intraday';
  at: Date;
}

export function chartDetailPrice(data: IntradayCandles, symbol: string, currency: StockCurrency): ChartDetailPrice | null {
  if (!data.symbol || !getYahooSymbolCandidates(symbol).includes(data.symbol) || data.currency !== currency
    || data.interval !== '5m' || data.timeZone !== stockQuoteZone(currency)) return null;
  const at = asDate(data.asOf);
  const price = data.c?.at(-1);
  if (!at || !positive(price) || data.t?.at(-1) !== data.asOf || data.t.length !== data.c.length
    || tradingDate(at.getTime() / 1000, data.timeZone) !== data.sessionDate) return null;
  return { symbol, currency, source: 'intraday', price, at, change: undefined, percent: undefined };
}

/** A daily bar identifies a session, not a trade time. Prefer the new series only for a provably later day. */
export function withChartPrice(base: DetailPrice | null, chart: ChartDetailPrice | null, symbol: string, currency: StockCurrency) {
  if (!chart || chart.symbol !== symbol || chart.currency !== currency) return base;
  if (!base?.at) return chart;
  const zone = stockQuoteZone(currency);
  return tradingDate(chart.at.getTime() / 1000, zone) > tradingDate(base.at.getTime() / 1000, zone) ? chart : base;
}
