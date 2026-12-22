import { companyNewsIdentity } from '@/lib/companyNewsIdentity';
import { getStoredIndustry } from '@/lib/storedIndustry';
import { loadFeed, type NewsItem } from '@/lib/serverNewsFeed';

/**
 * 뉴스 검색 — /api/news와 소개 화면의 종목 한눈 보기(/api/stock-glance)가 같은 규칙으로 기사를 찾는다.
 * 종목이면 회사 이름 규칙(companyNewsIdentity)으로 제목을 거르고, 한국어 기사가 없으면 미국 회사는 영어,
 * 한국 회사는 다른 지역 한국어 검색을 한 번 더 한다. 공급자가 실패했는데 빈 결과로 보이지 않게 예외를 던진다.
 */
export type NewsAttempt = { locale: string; status: 'ok' | 'empty' | 'unavailable'; count: number };
export interface NewsSearchRequest { query?: string; symbol?: string; topic?: string; isEn?: boolean; maxHours: number }
export interface NewsSearchResult { items: NewsItem[]; query?: string; attempts: NewsAttempt[] }

export class NewsProviderUnavailable extends Error {
  constructor(readonly attempts: NewsAttempt[]) { super('News provider unavailable'); }
}

function recentItems(items: NewsItem[], maxHours: number): NewsItem[] {
  for (const hours of [Math.min(3, maxHours), Math.min(6, maxHours), maxHours]) {
    const recent = items.filter(item => Date.parse(item.pubDate) > Date.now() - hours * 3600000).slice(0, 15);
    if (recent.length >= 3 || hours === maxHours) return recent;
  }
  return [];
}

/** 검색 조건이 비었으면 null(호출한 쪽이 400으로 답한다). */
export function newsSearchQuery(request: Pick<NewsSearchRequest, 'query' | 'symbol'>): { query?: string; identity?: ReturnType<typeof companyNewsIdentity> } {
  const stored = request.symbol ? getStoredIndustry(request.symbol) : undefined;
  const identity = stored ? companyNewsIdentity(stored.symbol, stored.name, request.query) : undefined;
  return { query: identity ? identity.queries[0] : request.query, identity };
}

export async function searchNews(request: NewsSearchRequest): Promise<NewsSearchResult> {
  const { maxHours, topic, symbol } = request;
  const isEn = !!request.isEn;
  const { query, identity } = newsSearchQuery(request);
  const locale = isEn ? 'hl=en&gl=US&ceid=US:en' : 'hl=ko&gl=KR&ceid=KR:ko';
  // Search within the promised window upstream as well as filtering dates below.
  // An unbounded relevance-ranked feed can contain only old stories even when
  // this issuer has recent coverage; filtering that feed alone creates false empties.
  const boundedQuery = (value: string) => identity
    ? `${value} when:${Math.ceil(maxHours >= 24 ? maxHours / 24 : maxHours)}${maxHours >= 24 ? 'd' : 'h'}` : value;
  const path = topic ? `headlines/section/topic/${encodeURIComponent(topic)}` : `search?q=${encodeURIComponent(boundedQuery(query!))}`;
  const primaryUrl = `https://news.google.com/rss/${path}${topic ? '?' : '&'}${locale}`;
  const attempts: NewsAttempt[] = [];
  let items: NewsItem[] | undefined;
  try { items = await loadFeed(primaryUrl, 5000); } catch { /* A second bounded search follows below. */ }
  const select = (feed: NewsItem[]) => {
    const matching = identity ? feed.filter(item => identity.matches(item.title)) : feed;
    // Company pages promise the whole seven-day window, not only the last three hours.
    return identity ? matching.filter(item => Date.parse(item.pubDate) > Date.now() - maxHours * 3600000).slice(0, 15)
      : topic ? matching.slice(0, 15) : recentItems(matching, maxHours);
  };
  let recent = items ? select(items) : [];
  attempts.push({ locale: isEn ? 'en-US' : 'ko-KR', status: items ? recent.length ? 'ok' : 'empty' : 'unavailable', count: recent.length });
  if (!isEn && !topic && (!items || recent.length === 0)) {
    try {
      const fallback = identity?.queries[1] || query!;
      // US companies may have no Korean-language coverage. Search their
      // native-language feed instead of repeating only Korean headlines.
      const english = !!symbol && !/(?:\.KS|\.KQ)$/.test(symbol) && !/^[0-9][A-Z0-9]{5}$/.test(symbol);
      const fallbackLocale = english ? 'hl=en&gl=US&ceid=US:en' : 'hl=ko&gl=US&ceid=US:ko';
      const feed = await loadFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(boundedQuery(fallback))}&${fallbackLocale}`, 3500);
      recent = select(feed); items = feed;
      attempts.push({ locale: english ? 'en-US' : 'ko-US', status: recent.length ? 'ok' : 'empty', count: recent.length });
    } catch { attempts.push({ locale: 'fallback', status: 'unavailable', count: 0 }); }
  }
  // An empty primary response followed by an outage is an incomplete search,
  // not evidence that the company had no news. Never cache that as empty.
  if (!items || !recent.length && attempts.some(attempt => attempt.status === 'unavailable')) throw new NewsProviderUnavailable(attempts);
  return { items: recent, query, attempts };
}
