import { STOCK_KR, type NewsItem, type StockItem } from '@/config/constants';
import { byNewsRank, newsRank } from '@/lib/newsRank';

/** 구글이 검색을 거절해 새 기사를 다 확인하지 못했다. keptAt이 있으면 그때 찾아 둔 기사로 채웠다. */
export interface NewsGap { keptAt?: number }
/** 못 받은 까닭. server는 서버가 안 된다고 답한 것(구글의 거절도 여기), timeout은 답이 제때 오지 않은 것, network는 연결이 끊긴 것이다. */
export type NewsFetchResult = { items: NewsItem[]; gap?: NewsGap } & (
  | { status: 'ok' | 'empty' }
  | { status: 'error'; reason: 'network' | 'server' | 'timeout' });

export type NewsQuery = { q?: string; topic?: string; locale?: string; maxHours?: number; symbol?: string };
/** fetchedAt: 이 목록을 찾은 때. 찾아 둔 기사로 채웠으면 그 기사를 찾은 때다. askedAt: 마지막으로 물은 때. 언제 다시 물을지는 이것으로 정한다. */
export type NewsResponse = { result: NewsFetchResult; fetchedAt: number; askedAt: number };
/** 언제까지의 소식을 확인한 목록인가. 기사가 없거나, 거절된 검색을 채우지 못한 목록은 0이다. */
const checkedUntil = ({ result, fetchedAt }: NewsResponse) => result.items.length && (!result.gap || result.gap.keptAt) ? fetchedAt : 0;
export type NewsTarget = { symbol: string; name: string; query: string };
export type RelatedNewsItem = NewsItem & { relatedNames: string[] };
export const NEWS_STALE_MS = 30 * 60 * 1000;
export const NEWS_EMPTY_STALE_MS = 60 * 1000;
export const NEWS_GAP_RETRY_MS = 5 * 60 * 1000;
/** 열어 둔 화면이 스스로 다시 물을 때. 거절된 검색이 섞인 목록은 5분 뒤, 나머지는 30분 뒤다. 더 자주 물으면 구글이 더 막는다. */
export const askAgainAt = ({ result, askedAt }: NewsResponse) => askedAt + (result.gap ? NEWS_GAP_RETRY_MS : NEWS_STALE_MS);
export const NEWS_BATCH_SIZE = 3;
export const COMPANY_NEWS_HOURS = 7 * 24;

export function companyNewsQuery(symbol: string, name?: string): NewsQuery {
  const normalized = symbol.trim().toUpperCase();
  // The server resolves catalog names. Do not search for a Korean numeric ticker
  // as if it were a company name or split its cache by caller display labels.
  const hint = name?.trim();
  return { symbol: normalized, ...(hint && hint !== normalized ? { q: `${hint} 주가` } : {}), locale: 'ko', maxHours: COMPANY_NEWS_HOURS };
}

export async function fetchCompanyNews(symbol: string, name?: string, force = false): Promise<NewsFetchResult> {
  return (await newsClient.load(companyNewsQuery(symbol, name), force)).result;
}

/** 첫 물음과 두 번째 물음 사이의 가장 짧은 간격. 답이 늦어 이미 이만큼 지났으면 더 쉬지 않고 묻는다. */
export const NEWS_LATE_PAUSE_MS = 2_000;
/**
 * 종목 화면이 뉴스를 받을 때 쓴다. 답이 늦거나 연결이 끊겨 못 받았으면 실패를 알리기 전에 조용히 한 번 더 묻는다.
 * 구글이 거절했으면(server) 묻지 않는다. 거절은 한동안 이어진다(12/25에 한 컴퓨터에서 429를 받고 15분 뒤에 다시 물어도 429였다).
 * stillOpen이 거짓이면 화면을 떠난 것이라 묻지 않는다.
 */
export async function fetchCompanyNewsPatiently(symbol: string, force: boolean, stillOpen: () => boolean): Promise<NewsFetchResult> {
  const asked = Date.now();
  const first = await fetchCompanyNews(symbol, undefined, force);
  if (first.status !== 'error' || first.reason === 'server') return first;
  await new Promise(resolve => setTimeout(resolve, asked + NEWS_LATE_PAUSE_MS - Date.now()));
  return stillOpen() ? fetchCompanyNews(symbol, undefined, force) : first;
}

/** A company may be held in several accounts, but only needs one news request. */
export function getNewsTargets(stocks: Pick<StockItem, 'symbol' | 'name'>[]): NewsTarget[] {
  const unique = new Map<string, NewsTarget>();
  for (const stock of stocks) {
    const symbol = stock.symbol.trim().toUpperCase();
    if (!symbol || unique.has(symbol)) continue;
    const name = STOCK_KR[symbol] || stock.name?.trim() || symbol;
    unique.set(symbol, { symbol, name, query: `${name} 주가` });
  }
  return [...unique.values()];
}

export function newsQueryKey(query: NewsQuery): string {
  return JSON.stringify([query.q || '', query.topic || '', query.locale || 'ko', query.maxHours || 0, query.symbol || '']);
}

/** Shared by the news screen and background refresh. Errors are never cached. */
export function createNewsClient(request: typeof fetch = fetch, now: () => number = Date.now) {
  const cache = new Map<string, NewsResponse>();
  const pending = new Map<string, Promise<NewsResponse>>();
  const peek = (query: NewsQuery) => cache.get(newsQueryKey(query));
  const load = (query: NewsQuery, force = false): Promise<NewsResponse> => {
    const key = newsQueryKey(query);
    const ongoing = pending.get(key);
    if (ongoing) return ongoing;
    const cached = cache.get(key);
    const lifetime = cached?.result.status === 'empty' || cached?.result.gap ? NEWS_EMPTY_STALE_MS : NEWS_STALE_MS;
    if (!force && cached && now() - cached.askedAt < lifetime) return Promise.resolve(cached);
    const task = (async (): Promise<NewsResponse> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9500);
      let result: NewsFetchResult;
      try {
        const params = new URLSearchParams();
        if (query.q) params.set('q', query.q);
        if (query.symbol) params.set('symbol', query.symbol);
        if (query.topic) params.set('topic', query.topic);
        params.set('locale', query.locale || 'ko');
        if (query.maxHours) params.set('maxHours', String(query.maxHours));
        const response = await request(`/api/news?${params}`, { signal: controller.signal });
        if (!response.ok) result = { status: 'error', items: [], reason: response.status === 504 ? 'timeout' : 'server' };
        else {
          const data = await response.json();
          const items = Array.isArray(data.items) ? data.items.filter(isNewsItem) : [];
          const keptAt = Date.parse(data._meta?.keptAt);
          const gap = data._meta?.status === 'partial' && { gap: Number.isFinite(keptAt) ? { keptAt } : {} };
          result = items.length ? { status: 'ok', items, ...gap } : { status: 'empty', items: [] };
        }
      } catch {
        result = { status: 'error', items: [], reason: controller.signal.aborted ? 'timeout' : 'network' };
      } finally {
        clearTimeout(timer);
      }
      const askedAt = now();
      let response: NewsResponse = { result, fetchedAt: result.gap?.keptAt ?? askedAt, askedAt };
      // 새 기사를 다 확인하지 못했는데 이 브라우저에 더 나중에 찾은 목록이 있으면 그것을 그대로 보인다.
      if (result.gap && cached && checkedUntil(cached) > checkedUntil(response)) {
        response = { result: { ...cached.result, gap: { keptAt: cached.fetchedAt } }, fetchedAt: cached.fetchedAt, askedAt };
      }
      if (result.status !== 'error') {
        cache.delete(key);
        cache.set(key, response);
        if (cache.size > 60) cache.delete(cache.keys().next().value!);
      }
      return response;
    })().finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  };
  return { load, peek };
}

function isNewsItem(item: unknown): item is NewsItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<NewsItem>;
  return typeof candidate.title === 'string' && Boolean(candidate.title.trim())
    && typeof candidate.link === 'string' && /^https?:\/\//i.test(candidate.link);
}

// Request-time fetch lookup also supports tests, while the cache lives for this browser session.
export const newsClient = createNewsClient((...args) => fetch(...args));

export function mergeRelatedNews(results: { target: NewsTarget; response: NewsResponse }[]): RelatedNewsItem[] {
  const articles = new Map<string, RelatedNewsItem>();
  for (const { target, response } of results) {
    for (const item of response.result.items.slice(0, 6)) {
      const key = item.link || item.title;
      const existing = articles.get(key);
      const relatedNames = [...new Set([...(existing?.relatedNames ?? []), target.name])];
      // 삼성전자에는 남의 회사 기사여도 비에이치가 주인공이면 비에이치 소식으로 앞에 둔다.
      articles.set(key, { ...(existing && newsRank(existing) <= newsRank(item) ? existing : item), relatedNames });
    }
  }
  const timestamp = (date: string) => new Date(date).getTime() || 0;
  return byNewsRank([...articles.values()].sort((a, b) => timestamp(b.pubDate) - timestamp(a.pubDate))).slice(0, 20);
}

export function decodeNewsTitle(text: string): string {
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#(?:39|x27);/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
