import { FINANCIAL_TERMS } from '@/lib/financialTerms';
import { storedIndustryFields } from '@/lib/storedIndustry';
import { readPublishedBusiness } from '@/lib/companyBusiness/store';
import { deliveredCompanyBusiness } from '@/lib/companyBusiness/delivery';
import { getEarningsReports } from '@/lib/earningsEvents';
import { companyName, isPrivateLife } from '@/lib/companyNewsRule';
import { headlineTier, orderHeadlines } from '@/lib/headlineOrder';
import { newsRank } from '@/lib/newsRank';
import { newsSearchQuery, searchNews } from '@/lib/newsSearch';
import { withDeadline } from '@/lib/withDeadline';
import { completeYahooQuote } from '@/utils/yahooQuote';
import { getYahooSymbolCandidates } from '@/utils/stockCurrency';
import type { StockEarningsEntry } from '@/lib/stockEarningsSchedule';
import { firstSentence, glanceMarket, type GlanceNews, type GlanceQuote, type GlanceTerm, type StockGlance } from '@/lib/stockGlance';

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' };
/** 기사 제목마다 붙으면 뜻이 없는 낱말(주식·주가)은 밑줄 후보에서 뺀다. */
const GENERIC_TERMS = new Set(['stock', 'stock-price']);
const TERM_NAMES = FINANCIAL_TERMS.filter(term => !GENERIC_TERMS.has(term.id)).map(term => ({
  term,
  names: [...new Set([term.title.split(' · ')[0].replace(/\s*\(.*\)$/, ''), ...term.aliases])].filter(name => name.trim().length >= 2),
}));

/** 제목에 실제로 적힌 사전 용어만(관련어 확장 없음). 영문 약어는 앞뒤가 다른 영문자가 아닐 때만. 많아야 2개. */
export function termsInHeadline(title: string, limit = 2): GlanceTerm[] {
  const found: GlanceTerm[] = [];
  for (const { term, names } of TERM_NAMES) {
    const hit = names.some(name => /^[A-Za-z0-9 ]+$/.test(name)
      ? new RegExp(`(^|[^A-Za-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`).test(title)
      : title.includes(name));
    if (!hit) continue;
    found.push({ id: term.id, title: term.title.split(' · ')[0], meaning: term.meaning });
    if (found.length >= limit) break;
  }
  return found;
}

async function loadQuote(symbol: string): Promise<{ quote: GlanceQuote; name?: string } | null> {
  for (const yahooSymbol of getYahooSymbolCandidates(symbol)) {
    try {
      const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=5d&interval=1d`, { headers: UA, signal: AbortSignal.timeout(6000) });
      if (!response.ok) continue;
      const result = (await response.json())?.chart?.result?.[0];
      if (!result) continue;
      const quote = await completeYahooQuote(yahooSymbol, result,
        async chartUrl => (await fetch(chartUrl, { headers: UA, signal: AbortSignal.timeout(6000) })).json());
      if (!quote || !Number.isFinite(quote.c) || quote.dp === null || !Number.isFinite(quote.dp)) continue;
      return { quote: { price: quote.c, change: quote.d ?? 0, changePct: quote.dp, asOf: new Date(quote.t * 1000).toISOString() }, name: result.meta?.shortName };
    } catch { /* 다음 후보 */ }
  }
  return null;
}

async function loadNews(symbol: string): Promise<{ news: GlanceNews[]; status: StockGlance['newsStatus'] }> {
  if (!newsSearchQuery({ symbol }).query) return { news: [], status: 'empty' };
  try {
    const result = await searchNews({ symbol, maxHours: 72 });
    // 한국어 검색에도 영문판 기사가 섞여 온다. 한글 제목을 먼저, 그 안에서는 전망·목표주가보다 있었던 일을 먼저 보인다. 이름만 나온 다른 회사 기사는 맨 뒤다.
    // 카드는 맨 앞 기사 하나를 보이므로, 개인 사생활 기사는 남은 것이 그것뿐이어도 쓰지 않는다.
    const news = orderHeadlines(result.items.filter(item => !isPrivateLife(item.title))).slice(0, 3).map(item => ({
      title: item.title, source: item.source, at: new Date(Date.parse(item.pubDate)).toISOString(), url: item.link, terms: termsInHeadline(item.title),
      event: newsRank(item) === 0 && /[가-힣]/.test(item.title) && headlineTier(item.title) === 0,
    }));
    return { news, status: news.length ? 'ok' : result.attempts.some(attempt => attempt.status === 'unavailable') ? 'unavailable' : 'empty' };
  } catch { return { news: [], status: 'unavailable' }; }
}

async function loadEarnings(symbol: string): Promise<StockEarningsEntry[]> {
  if (glanceMarket(symbol) === 'kr') return [];
  const day = 86400000;
  const reports = await getEarningsReports(symbol, new Date(Date.now() - 130 * day).toISOString().slice(0, 10), new Date(Date.now() + 130 * day).toISOString().slice(0, 10));
  return reports.map(report => ({
    date: report.date, session: report.session, at: report.at, reported: report.epsActual !== null,
    ...(report.epsActual !== null ? { result: { epsActual: report.epsActual, epsEstimate: report.epsEstimate, revenueActual: report.revenueActual, revenueEstimate: report.revenueEstimate } } : {}),
  }));
}

async function loadSummary(symbol: string): Promise<string | null> {
  const profile = storedIndustryFields(symbol);
  const business = deliveredCompanyBusiness(symbol, profile.classification, await readPublishedBusiness(symbol));
  return firstSentence(business.summary);
}

/** 한 종목의 오늘 한눈 보기. 부분 실패는 빈 칸으로 남기고 전체를 실패시키지 않는다. */
export async function loadStockGlance(symbol: string): Promise<StockGlance> {
  const [quote, summary, news, earnings] = await Promise.allSettled([
    withDeadline(loadQuote(symbol), 7000), withDeadline(loadSummary(symbol), 6000), withDeadline(loadNews(symbol), 9000), withDeadline(loadEarnings(symbol), 5500),
  ]);
  const value = <T,>(result: PromiseSettledResult<T>) => result.status === 'fulfilled' ? result.value : undefined;
  const name = companyName(symbol);
  return {
    symbol,
    name: name !== symbol ? name : value(quote)?.name || symbol,
    market: glanceMarket(symbol),
    quote: value(quote)?.quote ?? null,
    summary: value(summary) ?? null,
    news: value(news)?.news ?? [],
    newsStatus: value(news)?.status ?? 'unavailable',
    earnings: value(earnings) ?? [],
    checkedAt: new Date().toISOString(),
  };
}
