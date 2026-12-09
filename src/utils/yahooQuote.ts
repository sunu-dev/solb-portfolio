import type { QuoteData } from '@/config/constants';
import { yahooPreviousClose } from './yahooPreviousClose';

export type YahooQuote = Omit<QuoteData, 'd' | 'dp' | 'pc'> & {
  d: number | null;
  dp: number | null;
  pc: number | null;
};

type YahooChart = Parameters<typeof yahooPreviousClose>[0] & {
  meta?: {
    regularMarketPrice?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    regularMarketOpen?: number;
    regularMarketTime?: number;
  };
};

/** Macro levels remain useful independently of the daily comparison. Stocks keep the stricter contract. */
export function isMacroQuoteSymbol(symbol: string): boolean {
  return symbol.startsWith('^') || symbol.endsWith('=X') || symbol === 'USOIL' || symbol === 'CL=F';
}

/** Keep a valid macro level even when yesterday's close is unavailable. */
export function buildYahooQuote(result: YahooChart, allowMissingPreviousClose = false): YahooQuote | null {
  const meta = result.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  const previous = yahooPreviousClose(result);
  if (previous === null && !allowMissingPreviousClose) return null;
  const positive = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : price;
  return {
    provider: 'Yahoo Finance',
    reportedSessionFields: ([
      ['o', meta?.regularMarketOpen], ['h', meta?.regularMarketDayHigh], ['l', meta?.regularMarketDayLow],
    ] as const).flatMap(([key, value]) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? [key] : []),
    c: price,
    d: previous === null ? null : +(price - previous).toFixed(2),
    dp: previous === null ? null : +((price - previous) / previous * 100).toFixed(2),
    pc: previous,
    h: positive(meta?.regularMarketDayHigh),
    l: positive(meta?.regularMarketDayLow),
    o: positive(meta?.regularMarketOpen),
    t: typeof meta?.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime) ? meta.regularMarketTime : 0,
  };
}

/** Intraday chart whose metadata states the previous session's close. */
export function yahooIntradayChartUrl(symbol: string): string {
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m`;
}

/**
 * Daily bars can lose the previous session's close (코스닥 2026-12-08 bar was null), while the intraday
 * chart still states it. Only an explicit previousClose for the same symbol counts; no bar is skipped.
 */
export function yahooIntradayPreviousClose(symbol: string, data: unknown): number | null {
  const meta = (data as { chart?: { result?: Array<{ meta?: { symbol?: string; previousClose?: number } }> } } | null)
    ?.chart?.result?.[0]?.meta;
  const value = meta?.previousClose;
  return meta?.symbol === symbol && typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Rebuild a macro quote that lacks yesterday's close with the intraday chart's stated close. */
export async function withIntradayPreviousClose(
  symbol: string,
  result: YahooChart,
  quote: YahooQuote | null,
  read: (url: string) => Promise<unknown>,
): Promise<YahooQuote | null> {
  if (!quote || quote.pc !== null) return quote;
  const previous = await read(yahooIntradayChartUrl(symbol)).then(data => yahooIntradayPreviousClose(symbol, data), () => null);
  if (previous === null) return quote;
  return buildYahooQuote({ ...result, meta: { ...result.meta, previousClose: previous } }, true);
}
