import { KOREAN_KR_MAP } from '@/config/koreanUniverse';
import { STOCK_KR, type StockItem } from '@/config/constants';
import { SIDECAR_WINDOW_MS, sidecarIsLive, type SidecarNotice, type WatchFeed } from './marketWatch';

type Market = SidecarNotice['market'];
export const sidecarMarketNames = { KOSPI: '코스피', KOSDAQ: '코스닥' } as const;
export type MarketHolding = { symbol: string; name: string };
type Listed = { symbol: string; name?: string };
const bare = /^[0-9A-Z]{6}$/;
export function bareListingCode(symbol: string) {
  const code = symbol.trim().toUpperCase();
  return bare.test(code) && /\d/.test(code) ? code : undefined;
}
const listing = /^([0-9A-Z]{6})\.(KS|KQ)$/;
const fallbackNames = { ...STOCK_KR, ...KOREAN_KR_MAP };
const fallbackListings = Object.keys(fallbackNames).map(symbol => ({ symbol, name: fallbackNames[symbol] }));
export function isOwnedSidecarCandidate(symbol: string, investing: StockItem[]) {
  const target = symbol.trim().toUpperCase();
  const code = target.match(listing)?.[1] ?? bareListingCode(target);
  return !!code && investing.some(item => {
    if (item.demo || !Number.isFinite(item.shares) || item.shares <= 0) return false;
    const owned = item.symbol.trim().toUpperCase();
    return owned === target || owned === code || target === code && owned.match(listing)?.[1] === code;
  });
}

export function sidecarHoldings(investing: StockItem[], catalog?: Listed[]) {
  const result: Record<Market, MarketHolding[]> = { KOSPI: [], KOSDAQ: [] };
  const owned = investing.filter(item => !item.demo && Number.isFinite(item.shares) && item.shares > 0);
  const codes = new Set(owned.flatMap(item => {
    const code = bareListingCode(item.symbol) ?? item.symbol.trim().toUpperCase().match(listing)?.[1];
    return code ? [code] : [];
  }));
  const known = new Map<string, Listed | null>();
  const add = (item: Listed) => {
    const symbol = item.symbol.trim().toUpperCase();
    const code = symbol.match(listing)?.[1];
    if (!code || !codes.has(code)) return;
    const previous = known.get(code);
    if (previous === null || previous && previous.symbol !== symbol) known.set(code, null);
    else known.set(code, { symbol, name: item.name || previous?.name });
  };
  // A bare code only inherits a market when there is a unique listing.
  for (const item of catalog?.length ? catalog : fallbackListings) add(item);
  for (const item of owned) add(item);
  for (const code of codes) {
    const item = known.get(code);
    if (!item) continue;
    const name = item.name || owned.find(stock => bareListingCode(stock.symbol) === code)?.name || fallbackNames[item.symbol] || code;
    result[item.symbol.endsWith('.KS') ? 'KOSPI' : 'KOSDAQ'].push({ symbol: item.symbol, name });
  }
  return result;
}

const DAY = 86_400_000;
const kstDay = (ms: number) => Math.floor((ms + 9 * 3_600_000) / DAY);
export function todaySidecars(feed: WatchFeed | undefined, now: number): SidecarNotice[] {
  const latest = new Map<Market, SidecarNotice>();
  for (const event of feed?.events ?? []) {
    const notice = event.sidecar;
    if (event.kind !== 'sidecar' || !notice || !(notice.market in sidecarMarketNames)) continue;
    const published = Date.parse(notice.publishedAt);
    if (published > now || kstDay(published) !== kstDay(now)) continue;
    const previous = latest.get(notice.market);
    if (!previous || published > Date.parse(previous.publishedAt)
      || published === Date.parse(previous.publishedAt) && notice.receipt > previous.receipt) latest.set(notice.market, notice);
  }
  return [...latest.values()].sort((a, b) => Number(b.market === 'KOSPI') - Number(a.market === 'KOSPI'));
}

export function currentSidecarCoverage(feed: WatchFeed, error: boolean, notice: SidecarNotice, now: number) {
  const run = feed.runs.find(item => item.scope === 'market');
  const krx = run?.coverage.find(source => source.id === 'krx');
  const checked = krx && Date.parse(krx.checkedAt);
  const served = Date.parse(feed.servedAt);
  return !error && !run?.failed && !!krx && krx.total > 0 && krx.available === krx.total
    && !!checked && checked >= Date.parse(notice.publishedAt) && checked <= now
    && served >= Date.parse(notice.publishedAt) && served <= now
    && sidecarIsLive(notice, now);
}

/** React can switch to the dated record at five minutes even before the next network poll. */
export function nextSidecarBoundary(feed: WatchFeed | undefined, now: number) {
  let next = (kstDay(now) + 1) * DAY - 9 * 3_600_000;
  for (const notice of todaySidecars(feed, now)) {
    const end = notice.triggeredAt && Date.parse(notice.triggeredAt) + SIDECAR_WINDOW_MS;
    if (end && end > now) next = Math.min(next, end);
  }
  return next;
}
