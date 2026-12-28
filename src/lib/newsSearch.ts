import { companyNewsRule, type CompanyNewsRule } from '@/lib/companyNewsRule';
import { keepNews, keptNews, type KeptNews } from '@/lib/newsKept';
import { needsSecondSearch, withSecondSearch, type NewsMarks } from '@/lib/newsRank';
import { leadStories } from '@/lib/newsStories';
import { failureReason } from '@/lib/secondTry';
import { getStoredIndustry } from '@/lib/storedIndustry';
import { loadFeed, NewsRefused, type NewsItem } from '@/lib/serverNewsFeed';

/**
 * 뉴스 검색 — /api/news와 소개 화면의 종목 한눈 보기(/api/stock-glance)가 같은 규칙으로 기사를 찾는다.
 * 종목이면 회사 이름 규칙(companyNewsRule, 미국 상장상품은 종목 코드로 찾는 fundNewsRule)으로 제목을 거르고 다른 회사나 개인이 주인공인 기사는 뒤로 보낸다. 이 회사가 주인공인 한국어 기사가 없으면
 * 미국 회사는 영어, 한국 회사는 다른 지역 한국어로 이름만 찾는 검색을 한 번 더 하고, 먼저 찾은 기사는 그 뒤에 둔다. 종목 화면(fillPage)은 다섯 자리에 놓을 기사를 골라 앞에 두고(newsStories),
 * 미국 회사의 우리말 기사가 다섯 건이 안 되면 영어로 찾아 모자란 자리를 채운다.
 * 구글이 거절하면 이틀 안에 같은 검색으로 찾아 둔 기사(newsKept)를 쓰고, 그것도 없으면 빈 결과로 보이지 않게 예외를 던진다.
 */
/** reason: 이 검색이 실패한 까닭. 구글이 거절했는지(답 번호) 늦었는지(timeout)를 여기서만 알 수 있어 답과 기록에 함께 남긴다. */
export type NewsAttempt = { locale: string; status: 'ok' | 'empty' | 'kept' | 'unavailable'; count: number; reason?: string };
/** 실패한 검색과 까닭. 예: 'ko-KR News provider answered 429' */
export const failedSearches = (attempts: NewsAttempt[]) => attempts.flatMap(({ locale, reason }) => reason ? [`${locale} ${reason}`] : []);
type Story = NewsItem & NewsMarks;
export interface NewsSearchRequest { query?: string; symbol?: string; topic?: string; isEn?: boolean; maxHours: number; /** 기사 다섯 건을 보이는 화면. 한 건만 보이는 카드는 하나라도 있으면 더 찾지 않는다. */ fillPage?: boolean }
export interface NewsSearchResult {
  items: Story[]; query?: string; attempts: NewsAttempt[];
  /** 거절된 검색이 있어 다 확인하지 못했다. */
  incomplete: boolean;
  /** 찾아 둔 기사로 채웠으면 그 목록을 찾은 때. */
  keptAt?: number;
}

export class NewsProviderUnavailable extends Error {
  /** refused: 구글이 거절한 검색이 있다. 거짓이면 모두 답이 늦거나 연결이 끊긴 것이다. */
  constructor(readonly attempts: NewsAttempt[], readonly refused: boolean) { super('News provider unavailable'); }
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
  // Search within the promised window upstream as well as filtering dates below.
  // An unbounded relevance-ranked feed can contain only old stories even when
  // this issuer has recent coverage; filtering that feed alone creates false empties.
  const path = (value: string) => `search?q=${encodeURIComponent(rule
    ? `${value} when:${Math.ceil(maxHours >= 24 ? maxHours / 24 : maxHours)}${maxHours >= 24 ? 'd' : 'h'}` : value)}&`;
  const inWindow = (item: NewsItem) => Date.parse(item.pubDate) > Date.now() - maxHours * 3600000;
  const select = (feed: NewsItem[]): Story[] => {
    if (!rule) return topic ? feed.slice(0, 15) : recentItems(feed, maxHours);
    // Company pages promise the whole seven-day window, not only the last three hours.
    const found = rule.select(feed.filter(inWindow));
    return (request.fillPage ? leadStories(found, rule.names) : found).slice(0, 15);
  };
  const attempts: NewsAttempt[] = [], keptLists: KeptNews<Story>[] = [];
  let refused = false;
  const find = async (feedPath: string, locale: 'ko-KR' | 'ko-US' | 'en-US', timeout: number): Promise<{ live?: Story[]; kept?: Story[] }> => {
    const [language, region] = locale.split('-');
    const url = `https://news.google.com/rss/${feedPath}hl=${language}&gl=${region}&ceid=${region}:${language}`;
    // 같은 주소로 찾아도 종목·기간·화면에 따라 고르는 기사가 다르다.
    const search = JSON.stringify([url, symbol, maxHours, request.fillPage]);
    let reason: string | undefined;
    const feed = await loadFeed(url, timeout).catch((error: unknown) => { reason = failureReason(error); refused ||= error instanceof NewsRefused; return undefined; });
    if (feed) {
      const live = select(feed);
      attempts.push({ locale, status: live.length ? 'ok' : 'empty', count: live.length });
      if (live.length) await keepNews(search, live);
      return { live };
    }
    const last = await keptNews<Story>(search);
    const kept = last?.items.filter(item => topic || inWindow(item)) ?? [];
    attempts.push({ locale, status: kept.length ? 'kept' : 'unavailable', count: kept.length, reason });
    if (!last || !kept.length) return {};
    keptLists.push({ at: last.at, items: kept });
    return { kept };
  };
  const first = await find(topic ? `headlines/section/topic/${encodeURIComponent(topic)}?` : path(query!), isEn ? 'en-US' : 'ko-KR', 5000);
  // US companies may have little or no Korean-language coverage. Search their
  // native-language feed instead of repeating only Korean headlines.
  const english = !!symbol && !/(?:\.KS|\.KQ)$/.test(symbol) && !/^[0-9][A-Z0-9]{5}$/.test(symbol);
  // 두 번째로 영어를 찾는 미국 회사는 찾아 둔 우리말 기사를 지금 찾은 영어 기사보다 앞에 둔다. 두 번째도 우리말로 찾을 때는 지금 찾은 기사가 모두 앞이다.
  const inHand = first.live ?? (english ? first.kept : undefined) ?? [];
  const second = !isEn && !topic && needsSecondSearch(inHand, request.fillPage && rule?.fillsWithEnglish)
    ? await find(path(rule?.queries[1] || query!), english ? 'en-US' : 'ko-US', 3500) : {};
  const lists = english ? [first.live, first.kept, second.live, second.kept] : [first.live, second.live, first.kept, second.kept];
  const recent = lists.reduce<Story[]>((page, list) => list ? withSecondSearch(page, list) : page, []).slice(0, 15);
  // An empty primary response followed by an outage is an incomplete search,
  // not evidence that the company had no news. Never cache that as empty.
  const unanswered = !recent.length && attempts.some(attempt => attempt.status === 'unavailable'), failed = failedSearches(attempts);
  // 검색어는 사람이 적은 것일 수 있어 남기지 않는다.
  if (failed.length) console[unanswered ? 'error' : 'warn'](`[news] ${symbol ?? (topic ? 'topic' : 'search')} ${unanswered ? 'failed' : 'partly failed'}:`, failed.join(' / '));
  if (unanswered) throw new NewsProviderUnavailable(attempts, refused);
  const used = keptLists.filter(({ items }) => items.some(item => recent.includes(item)));
  // 첫 검색이 거절됐어도 다른 지역의 우리말 검색만으로 다섯 자리가 찼으면 다 확인한 것으로 본다.
  const replaced = !english && !needsSecondSearch(second.live ?? [], true);
  return { items: recent, query, attempts, incomplete: !replaced && attempts.some(({ status }) => status === 'kept' || status === 'unavailable'),
    ...(used.length ? { keptAt: Math.min(...used.map(({ at }) => at)) } : {}) };
}
