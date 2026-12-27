import type { SectorId } from '@/lib/sectorExploration';
import type { MarketFlowBrief } from './marketFlowEngine';

export type WatchScope = 'market' | 'industries';
export interface SidecarNotice {
  market: 'KOSPI' | 'KOSDAQ';
  direction: 'buy' | 'sell' | null;
  receipt: string;
  publishedAt: string;
  triggeredAt: string | null;
  phase: 'triggered' | 'released' | 'withdrawn';
  sourceUrl: string;
}

export function sidecarDirection(title: string): SidecarNotice['direction'] {
  const buy = title.includes('매수');
  const sell = title.includes('매도');
  return buy === sell ? null : buy ? 'buy' : 'sell';
}

export function sidecarPhase(title: string): SidecarNotice['phase'] {
  if (/취소|철회|무효|정정/.test(title)) return 'withdrawn';
  if (/재개|해제|종료/.test(title)) return 'released';
  return 'triggered';
}

export const SIDECAR_WINDOW_MS = 5 * 60_000;

export function sidecarIsLive(notice: SidecarNotice, now: number): boolean {
  if (notice.phase !== 'triggered' || !['buy', 'sell'].includes(notice.direction ?? '') || !notice.triggeredAt) return false;
  const triggered = Date.parse(notice.triggeredAt);
  const published = Date.parse(notice.publishedAt);
  return /^\d{14}$/.test(notice.receipt)
    && notice.sourceUrl === `https://kind.krx.co.kr/common/disclsviewer.do?method=searchInitInfo&acptNo=${notice.receipt}`
    && Number.isFinite(triggered)
    && new Date(triggered + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '') === notice.receipt.slice(0, 8)
    && published <= now && triggered <= now && now - triggered < SIDECAR_WINDOW_MS;
}
export type WatchStatus = 'observed' | 'monitoring' | 'halted' | 'resumed' | 'closed' | 'reported' | 'released' | 'publication';
export interface WatchSource { label: string; url: string; at: string; title?: string }
export interface WatchRevision { at: string; asOf: string; title: string; summary: string; status: WatchStatus; sourceUrl?: string }
export interface WatchEvent {
  id: string;
  kind: 'move' | 'circuit-breaker' | 'sidecar' | 'economic' | 'industry-news' | 'market-news';
  market: 'kr' | 'us' | 'global';
  title: string;
  topic?: string;
  summary: string;
  meaning: string;
  path: string[];
  watch: string;
  limits: string;
  sectors: SectorId[];
  sources: WatchSource[];
  status: WatchStatus;
  priority: number;
  asOf: string;
  fingerprint: string;
  firstSeenAt: string;
  updatedAt: string;
  lastObservedAt: string;
  history: WatchRevision[];
  sidecar?: SidecarNotice;
  relatedSymbols?: string[];
  /** price·previousClose: 지수의 전날 종가를 야후가 빠뜨린 날에 쓴다(recordedClose.ts). */
  measure?: { symbol: string; change: number; unit: '%' | '%포인트'; date: string; price?: number; previousClose?: number };
  lastNotableAt?: string;
}
export interface WatchCoverage {
  id: string; label: string; available: number; total: number; checkedAt: string;
  lastSuccessAt?: string; failureSince?: string; consecutiveFailures?: number; lastAlertAt?: string;
  selected?: number;
}
export interface WatchRun {
  scope: WatchScope; checkedAt: string; coverage: WatchCoverage[]; warnings: string[];
  failed?: boolean;
}
export interface WatchFeed {
  events: WatchEvent[]; runs: WatchRun[]; servedAt: string;
  briefs?: MarketFlowBrief[];
  officialPolicies?: import('./marketCause/officialTypes').OfficialPolicyFeed;
}
export type WatchCandidate = Omit<WatchEvent, 'firstSeenAt' | 'updatedAt' | 'lastObservedAt' | 'history'>;

export function isWatchNews(event: Pick<WatchEvent, 'kind'>): boolean {
  return event.kind === 'market-news' || event.kind === 'industry-news';
}

/** Adapt previously stored category headings without rewriting historical publications. */
export function presentWatchEvent(event: WatchEvent): WatchEvent {
  // Stored market-day threads predate structured notices. Their original receipt is
  // sufficient for a history link, but cannot establish a trigger clock.
  if (event.kind === 'sidecar' && !event.sidecar) {
    const market = event.id.startsWith('krx:코스피:sidecar:') ? 'KOSPI'
      : event.id.startsWith('krx:코스닥:sidecar:') ? 'KOSDAQ' : null;
    const last = event.sources.filter(source => source.title && source.at === event.asOf
      && /^https:\/\/kind\.krx\.co\.kr\/common\/disclsviewer\.do\?method=searchInitInfo&acptNo=\d{14}$/.test(source.url))
      .sort((a, b) => b.url.localeCompare(a.url))[0];
    if (market && last) return { ...event, sidecar: { market, direction: sidecarDirection(last.title!), phase: sidecarPhase(last.title!),
      receipt: last.url.slice(-14), publishedAt: last.at, triggeredAt: null, sourceUrl: last.url } };
  }
  if (!isWatchNews(event)) return event;
  const legacyTopic = event.title.match(/^(.+) 관련 소식$/)?.[1];
  const headline = (title: string, summary: string) => /^.+ 관련 소식$/.test(title) && summary.trim() ? summary.trim() : title;
  const title = headline(event.title, event.summary);
  const seen = new Set<string>();
  const history = event.history.flatMap(revision => {
    const heading = headline(revision.title, revision.summary);
    const key = `${revision.asOf}:${heading}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...revision, title: heading, summary: revision.summary.trim() === heading.trim() ? '' : revision.summary }];
  });
  return { ...event, title, topic: event.topic || legacyTopic || (event.market === 'kr' ? '한국 시장'
    : event.market === 'us' ? '미국 시장·정책' : '산업'),
    summary: event.summary.trim() === title.trim() ? '' : event.summary, history };
}

/** History entries the screen shows (MarketWatch renders `history.slice(-5)`). */
export const PUBLIC_WATCH_HISTORY = 5;

/**
 * What /api/market-watch sends to browsers. The full feed was ~1MB uncompressed for 235 events (2026-12-08):
 * `fingerprint` (~150KB) only serves the server-side merge, and the screen shows the last five history
 * entries. Presenting first keeps the de-duplicated history the screen would build; presenting again in the
 * browser leaves the result unchanged.
 */
/** CDN cache for /api/market-watch. The feed only changes on the collector schedule (minutes), and with s-maxage=30
 * almost every visit was a CDN MISS (2026-12-12: p95 13.7s, two 503s). Cache 5 minutes and serve stale up to 10 more
 * minutes while revalidating — only when there is something to show. An empty feed (no collector runs or no events)
 * stays no-store so it can never be pinned at the edge (project rule: empty API responses are no-store).
 * `partial`: an extra (policy cards, company explanations) came too late and was left out, so ask again soon. */
export function marketWatchCacheControl(feed: Pick<WatchFeed, 'runs' | 'events'>, partial = false): string {
  if (!feed.runs.length || !feed.events.length) return 'no-store';
  return partial ? 'public, s-maxage=30, stale-while-revalidate=60' : 'public, s-maxage=300, stale-while-revalidate=600';
}
export function publicWatchEvent(event: WatchEvent): Omit<WatchEvent, 'fingerprint'> {
  const { fingerprint: _fingerprint, ...presented } = presentWatchEvent(event);
  return { ...presented, history: presented.history.slice(-PUBLIC_WATCH_HISTORY) };
}

function newsArticleUrl(event: WatchEvent): string | undefined {
  const source = event.sources.find(item => item.title)?.url;
  if (!source) return;
  try {
    const url = new URL(source);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_') || url.hostname === 'news.google.com' && key === 'oc') url.searchParams.delete(key);
    }
    return url.toString();
  } catch { return; }
}

/** A stable thread survives quiet periods, the next trading day, and a halt being lifted. */
export function mergeWatchEvent(candidate: WatchCandidate, previous: WatchEvent | undefined, now: string): WatchEvent {
  if (previous && Date.parse(candidate.asOf) < Date.parse(previous.asOf)) return previous;
  if (previous?.sidecar && candidate.sidecar && candidate.asOf === previous.asOf
    && candidate.sidecar.receipt < previous.sidecar.receipt) return previous;
  const changed = !previous || candidate.fingerprint !== previous.fingerprint;
  const lastNotableAt = candidate.priority >= 20 ? now : previous?.lastNotableAt;
  const recentNotable = lastNotableAt && Date.parse(now) - Date.parse(lastNotableAt) < 2 * 86400000;
  const monitoring = candidate.kind === 'move' && candidate.priority < 20 && recentNotable;
  const next = { ...candidate, ...(monitoring ? { priority: 10, status: 'monitoring' as const } : {}) };
  const revision: WatchRevision = { at: now, asOf: candidate.asOf, title: next.title, summary: next.summary, status: next.status };
  return {
    ...next, firstSeenAt: previous?.firstSeenAt ?? now,
    lastNotableAt,
    updatedAt: changed ? now : previous!.updatedAt, lastObservedAt: now,
    history: changed ? [...(previous?.history ?? []), revision].slice(-20) : previous!.history,
  };
}

export function watchRunStale(run: WatchRun, now: number): boolean {
  const limit = run.scope === 'market' ? 30 * 60000 : 150 * 60000;
  const time = Date.parse(run.checkedAt);
  return !Number.isFinite(time) || time > now + 60000 || now - time > limit;
}

/** A successful partial scan is never described as a quiet whole market. */
export function watchFeedState(feed: WatchFeed, now: number): 'ready' | 'partial' | 'stale' | 'pending' {
  const market = feed.runs.find(run => run.scope === 'market');
  if (!market) return 'pending';
  if (watchRunStale(market, now)) return 'stale';
  if (feed.runs.length < 2 || feed.runs.some(run => watchRunStale(run, now) || run.warnings.length
    || run.coverage.some(item => item.available < item.total))) return 'partial';
  return 'ready';
}

export function sortWatchEvents(events: WatchEvent[], now: number): WatchEvent[] {
  const sorted = events.filter(event => event.priority > 0 && Number.isFinite(Date.parse(event.asOf))
    && Date.parse(event.asOf) <= now + 60000 && now - Date.parse(event.asOf) < 7 * 86400000)
    .map(presentWatchEvent)
    .sort((a, b) => {
      // Old market measures remain a dated history, rather than dominating today's news.
      // Related-search bundles use publication recency, not the number of publishers, as their news order.
      const score = (event: WatchEvent) => (event.kind === 'market-news' ? 35 : event.kind === 'industry-news' ? 15 : event.priority)
        - Math.floor((now - Date.parse(event.asOf)) / 86400000) * 20;
      return score(b) - score(a) || Date.parse(b.asOf) - Date.parse(a.asOf)
        || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id);
    });
  const seen = new Set<string>();
  return sorted.filter(event => {
    if (!isWatchNews(event)) return true;
    // Keep separate editorial contexts (including industry filters), but show the
    // same leading article only once within each context across daily records.
    const context = `${event.kind}:${event.market}:${[...event.sectors].sort().join(',')}`;
    const title = `${context}:title:${event.asOf}:${event.title.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()}`;
    const url = newsArticleUrl(event);
    const identity = url ? `${context}:url:${url}` : title;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}
