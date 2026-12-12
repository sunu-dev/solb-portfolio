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
    /** Exchange offset from UTC in seconds — identifies the exchange-local trading day. */
    gmtoffset?: number;
  };
  timestamp?: Array<number | null>;
  indicators?: { quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> };
};

function positiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * The chart meta omits the session open (and sometimes high/low, e.g. Korean stocks), while the bars of the
 * same response carry them. Only bars stamped on the quote's exchange-local trading day count: the open is the
 * first such bar's open, and high/low come from a single daily bar. Nothing is borrowed from another session.
 */
function sameSessionBar(result: YahooChart): Partial<Record<'o' | 'h' | 'l', number>> {
  const time = result.meta?.regularMarketTime, offset = result.meta?.gmtoffset;
  const stamps = result.timestamp, bars = result.indicators?.quote?.[0];
  if (!positiveNumber(time) || typeof offset !== 'number' || !Number.isFinite(offset) || !stamps?.length || !bars) return {};
  const day = (seconds: number) => Math.floor((seconds + offset) / 86400);
  const session = stamps.flatMap((stamp, index) => typeof stamp === 'number' && Number.isFinite(stamp) && day(stamp) === day(time) ? [index] : []);
  if (!session.length) return {};
  const open = bars.open?.[session[0]];
  const single = session.length === 1 ? session[0] : -1;
  const high = single < 0 ? undefined : bars.high?.[single];
  const low = single < 0 ? undefined : bars.low?.[single];
  return {
    ...(positiveNumber(open) ? { o: open } : {}),
    ...(positiveNumber(high) ? { h: high } : {}),
    ...(positiveNumber(low) ? { l: low } : {}),
  };
}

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
  const bar = sameSessionBar(result);
  const reported = (value: number | undefined) => positiveNumber(value) ? value : undefined;
  const metaOpen = reported(meta?.regularMarketOpen);
  const session = {
    o: metaOpen ?? bar.o,
    h: reported(meta?.regularMarketDayHigh) ?? bar.h,
    l: reported(meta?.regularMarketDayLow) ?? bar.l,
  };
  // A bar open outside the reported range is not the same session's open; leave it unreported.
  if (metaOpen === undefined && session.o !== undefined
    && ((session.h !== undefined && session.o > session.h) || (session.l !== undefined && session.o < session.l))) session.o = undefined;
  return {
    provider: 'Yahoo Finance',
    reportedSessionFields: (['o', 'h', 'l'] as const).filter(key => session[key] !== undefined),
    c: price,
    d: previous === null ? null : +(price - previous).toFixed(2),
    dp: previous === null ? null : +((price - previous) / previous * 100).toFixed(2),
    pc: previous,
    h: session.h ?? price,
    l: session.l ?? price,
    o: session.o ?? price,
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
