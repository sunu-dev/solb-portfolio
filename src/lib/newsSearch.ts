import { companyNewsRule, type CompanyNewsRule } from '@/lib/companyNewsRule';
import { needsSecondSearch, withSecondSearch, type NewsMarks } from '@/lib/newsRank';
import { leadStories } from '@/lib/newsStories';
import { getStoredIndustry } from '@/lib/storedIndustry';
import { loadFeed, type NewsItem } from '@/lib/serverNewsFeed';

/**
 * 뉴스 검색 — /api/news와 소개 화면의 종목 한눈 보기(/api/stock-glance)가 같은 규칙으로 기사를 찾는다.
 * 종목이면 회사 이름 규칙(companyNewsRule, 미국 상장상품은 종목 코드로 찾는 fundNewsRule)으로 제목을 거르고 다른 회사나 개인이 주인공인 기사는 뒤로 보낸다. 이 회사가 주인공인 한국어 기사가 없으면
 * 미국 회사는 영어, 한국 회사는 다른 지역 한국어로 이름만 찾는 검색을 한 번 더 하고, 먼저 찾은 기사는 그 뒤에 둔다. 종목 화면(fillPage)은 다섯 자리에 놓을 기사를 골라 앞에 두고(newsStories),
 * 미국 회사의 우리말 기사가 다섯 건이 안 되면 영어로 찾아 모자란 자리를 채운다. 공급자가 실패했는데 빈 결과로 보이지 않게 예외를 던진다.
 */
export type NewsAttempt = { locale: string; status: 'ok' | 'empty' | 'unavailable'; count: number };
export interface NewsSearchRequest { query?: string; symbol?: string; topic?: string; isEn?: boolean; maxHours: number; /** 기사 다섯 건을 보이는 화면. 한 건만 보이는 카드는 하나라도 있으면 더 찾지 않는다. */ fillPage?: boolean }
export interface NewsSearchResult { items: (NewsItem & NewsMarks)[]; query?: string; attempts: NewsAttempt[] }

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
export function newsSearchQuery(request: Pick<NewsSearchRequest, 'query' | 'symbol'>): { query?: string; rule?: CompanyNewsRule } {
  const stored = request.symbol ? getStoredIndustry(request.symbol) : undefined;
  const rule = stored ? companyNewsRule(stored.symbol, request.query) : undefined;
  return { query: rule ? rule.queries[0] : request.query, rule };
}

export async function searchNews(request: NewsSearchRequest): Promise<NewsSearchResult> {
  const { maxHours, topic, symbol } = request;
  const isEn = !!request.isEn;
  const { query, rule } = newsSearchQuery(request);
  const locale = isEn ? 'hl=en&gl=US&ceid=US:en' : 'hl=ko&gl=KR&ceid=KR:ko';
  // Search within the promised window upstream as well as filtering dates below.
  // An unbounded relevance-ranked feed can contain only old stories even when
  // this issuer has recent coverage; filtering that feed alone creates false empties.
  const boundedQuery = (value: string) => rule
    ? `${value} when:${Math.ceil(maxHours >= 24 ? maxHours / 24 : maxHours)}${maxHours >= 24 ? 'd' : 'h'}` : value;
  const path = topic ? `headlines/section/topic/${encodeURIComponent(topic)}` : `search?q=${encodeURIComponent(boundedQuery(query!))}`;
  const primaryUrl = `https://news.google.com/rss/${path}${topic ? '?' : '&'}${locale}`;
  const attempts: NewsAttempt[] = [];
  let items: NewsItem[] | undefined;
  try { items = await loadFeed(primaryUrl, 5000); } catch { /* A second bounded search follows below. */ }
  const select = (feed: NewsItem[]) => {
    if (!rule) return topic ? feed.slice(0, 15) : recentItems(feed, maxHours);
    // Company pages promise the whole seven-day window, not only the last three hours.
    const found = rule.select(feed.filter(item => Date.parse(item.pubDate) > Date.now() - maxHours * 3600000));
    return (request.fillPage ? leadStories(found, rule.names) : found).slice(0, 15);
  };
  let recent: NewsSearchResult['items'] = items ? select(items) : [];
  attempts.push({ locale: isEn ? 'en-US' : 'ko-KR', status: items ? recent.length ? 'ok' : 'empty' : 'unavailable', count: recent.length });
  if (!isEn && !topic && needsSecondSearch(recent, request.fillPage && rule?.fillsWithEnglish)) {
    try {
      const fallback = rule?.queries[1] || query!;
      // US companies may have little or no Korean-language coverage. Search their
      // native-language feed instead of repeating only Korean headlines.
      const english = !!symbol && !/(?:\.KS|\.KQ)$/.test(symbol) && !/^[0-9][A-Z0-9]{5}$/.test(symbol);
      const fallbackLocale = english ? 'hl=en&gl=US&ceid=US:en' : 'hl=ko&gl=US&ceid=US:ko';
      const feed = await loadFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(boundedQuery(fallback))}&${fallbackLocale}`, 3500);
      const found = select(feed);
      recent = withSecondSearch(recent, found).slice(0, 15); items = feed;
      attempts.push({ locale: english ? 'en-US' : 'ko-US', status: found.length ? 'ok' : 'empty', count: found.length });
    } catch { attempts.push({ locale: 'fallback', status: 'unavailable', count: 0 }); }
  }
  // An empty primary response followed by an outage is an incomplete search,
  // not evidence that the company had no news. Never cache that as empty.
  if (!items || !recent.length && attempts.some(attempt => attempt.status === 'unavailable')) throw new NewsProviderUnavailable(attempts);
  return { items: recent, query, attempts };
}
