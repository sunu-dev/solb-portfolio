import { STOCK_KR, type NewsItem, type StockItem } from '@/config/constants';
import { byNewsRank, newsRank } from '@/lib/newsRank';

export type NewsFetchResult =
  | { status: 'ok'; items: NewsItem[] }
  | { status: 'empty'; items: NewsItem[] }
  | { status: 'error'; items: NewsItem[]; reason: 'network' | 'server' | 'timeout' };

export type NewsQuery = { q?: string; topic?: string; locale?: string; maxHours?: number; symbol?: string };
export type NewsResponse = { result: NewsFetchResult; fetchedAt: number };
export type NewsTarget = { symbol: string; name: string; query: string };
export type RelatedNewsItem = NewsItem & { relatedNames: string[] };
export const NEWS_STALE_MS = 30 * 60 * 1000;
export const NEWS_EMPTY_STALE_MS = 60 * 1000;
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
    const lifetime = cached?.result.status === 'empty' ? NEWS_EMPTY_STALE_MS : NEWS_STALE_MS;
    if (!force && cached && now() - cached.fetchedAt < lifetime) return Promise.resolve(cached);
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
        if (!response.ok) result = { status: 'error', items: [], reason: 'server' };
        else {
          const data = await response.json();
          const items = Array.isArray(data.items) ? data.items.filter(isNewsItem) : [];
          result = items.length ? { status: 'ok', items } : { status: 'empty', items: [] };
        }
      } catch {
        result = { status: 'error', items: [], reason: controller.signal.aborted ? 'timeout' : 'network' };
      } finally {
        clearTimeout(timer);
      }
      const response = { result, fetchedAt: now() };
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
