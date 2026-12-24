import type { QuoteData } from '@/config/constants';
import { yahooPreviousClose, type YahooDailyBars } from './yahooPreviousClose';

export type YahooQuote = Omit<QuoteData, 'd' | 'dp' | 'pc'> & {
  d: number | null;
  dp: number | null;
  pc: number | null;
};

type YahooChart = Omit<YahooDailyBars, 'indicators'> & {
  meta?: {
    regularMarketPrice?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    regularMarketOpen?: number;
    regularMarketTime?: number;
    /** Exchange offset from UTC in seconds — identifies the exchange-local trading day. */
    gmtoffset?: number;
  };
  indicators?: { quote?: Array<{ close?: Array<number | null>; open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> };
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

/** Two days of 5-minute bars: the metadata states the previous close and the bars show how that session ended. */
export function yahooIntradayChartUrl(symbol: string): string {
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2d&interval=5m`;
}

/** Asked for USDKRW=X, Yahoo sometimes answers under the short name KRW=X. It is the same dollar pair; other pairs still differ. */
const pairName = (symbol: string | undefined) => symbol?.replace(/^USD([A-Z]{3}=X)$/, '$1');

type IntradayChart = { meta?: { symbol?: string; previousClose?: number }; timestamp?: Array<number | null>; indicators?: { quote?: Array<{ close?: Array<number | null> }> } };

/**
 * Daily bars can lose the previous session's close (코스닥 2026-12-08 bar was null), while the intraday
 * chart still states it. Only an explicit previousClose for the same symbol counts; no bar is skipped.
 * The stated close can itself be older: on 2026-12-23 코스닥 stated 746.92, the 12/18 close, while 12/22 closed at
 * 744.27. For levels quoted to the decimal (indexes, yields, FX, futures) a value that repeats an older close and
 * does not match where the previous session actually ended is refused. Share prices repeat too often for that test.
 */
export function yahooIntradayPreviousClose(symbol: string, data: unknown, daily?: YahooChart): number | null {
  const intraday = (data as { chart?: { result?: IntradayChart[] } } | null)?.chart?.result?.[0];
  const value = intraday?.meta?.previousClose;
  if (!intraday || pairName(intraday.meta?.symbol) !== pairName(symbol) || !positiveNumber(value)) return null;
  return daily && isMacroQuoteSymbol(symbol) && repeatsOlderClose(value, intraday, daily) ? null : value;
}

function repeatsOlderClose(value: number, intraday: IntradayChart, daily: YahooChart): boolean {
  const time = daily.meta?.regularMarketTime, offset = daily.meta?.gmtoffset;
  if (!positiveNumber(time) || typeof offset !== 'number' || !Number.isFinite(offset)) return false;
  const day = (seconds: number) => Math.floor((seconds + offset) / 86400);
  const near = (other: number) => Math.abs(other - value) <= Math.max(0.0051, value * 1e-5);
  const before = (chart: Pick<IntradayChart, 'timestamp' | 'indicators'>) => (chart.timestamp ?? []).flatMap((stamp, index) => {
    const close = chart.indicators?.quote?.[0]?.close?.[index];
    return typeof stamp === 'number' && day(stamp) < day(time) && positiveNumber(close) ? [close] : [];
  });
  if (!before(daily).some(near)) return false;
  const ended = before(intraday).at(-1);
  return ended === undefined || !near(ended);
}

/** Rebuild a quote that lacks yesterday's close with the intraday chart's stated close. */
export async function withIntradayPreviousClose(
  symbol: string,
  result: YahooChart,
  quote: YahooQuote | null,
  read: (url: string) => Promise<unknown>,
): Promise<YahooQuote | null> {
  if (!quote || quote.pc !== null) return quote;
  const previous = await read(yahooIntradayChartUrl(symbol)).then(data => yahooIntradayPreviousClose(symbol, data, result), () => null);
  if (previous === null) return quote;
  return buildYahooQuote({ ...result, meta: { ...result.meta, previousClose: previous } }, true);
}

/**
 * The one way to turn a daily chart into a quote. The intraday chart is asked before giving up: stocks used to be
 * dropped first, so every US price on the intro page went blank while Yahoo's 12/22 bar was null (2026-12-23).
 * Without a confirmed previous close a stock has no quote; a macro level may stay with the change unknown.
 */
export async function completeYahooQuote(
  symbol: string,
  result: YahooChart,
  read: (url: string) => Promise<unknown>,
  allowMissingPreviousClose = isMacroQuoteSymbol(symbol),
): Promise<YahooQuote | null> {
  const quote = await withIntradayPreviousClose(symbol, result, buildYahooQuote(result, true), read);
  return quote && (quote.pc !== null || allowMissingPreviousClose) ? quote : null;
}
