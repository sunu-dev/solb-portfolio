export interface NewsItem { title: string; link: string; pubDate: string; source: string; description: string }
/** 규칙은 제목을 이만큼만 읽는다. 실제 제목은 가장 긴 것이 260자다(2026-12-24와 12-25, 13,074개). */
export const TITLE_LIMIT = 300;

/**
 * 언론사가 아니라 누구나 글을 올리는 곳. 회사 뉴스 검색에 실제로 나온 이름만, 구글 뉴스에 적힌 그대로 둔다('블로그'는 네이버 블로그의 휴대폰 주소).
 * Autoblog 같은 매체가 있어 'blog'가 든 이름을 통째로 막지 않는다.
 */
const PERSONAL_SOURCES = new Set(['네이버 프리미엄콘텐츠', '브런치', '티스토리', '블로그', 'Naver Blog', 'Moomoo', 'Substack', 'YouTube']);
/** 기사가 아니라 개인이 올린 글인가. */
export const isPersonalPost = (source = '') => PERSONAL_SOURCES.has(source);

/**
 * 종목마다 같은 틀로 주가 움직임·분석·전망을 올리거나 남의 기사를 한 줄로 줄여 올리는 곳. 이름은 구글 뉴스에 적힌 그대로다.
 * 2026-12-24와 12-25에 회사 이름으로 찾은 제목 11,220개를 출처별로 읽고, 거의 모두 그런 글인 곳만 넣었다.
 */
const TEMPLATE_SOURCES = new Set(['TIKR.com', 'Simply Wall St', 'GuruFocus', 'MarketBeat', 'Trefis', 'Kalkine', 'Kalkine Media', 'kalkine.com', 'kalkine.ca', 'kalkine.co.uk',
  'StockInvest.us', 'Stock Traders Daily', 'StocksToTrade', 'CoinCodex', 'Mitrade', 'LiteFinance', 'Pluang', '富途牛牛', 'extraETF']);
const PRICE_OUTLOOK = /주가 (?:전망|예측)|주간? (?:전망|분석)|\b(?:stock|price) (?:outlook|prediction)\b/i;
/**
 * 기사와 분석 글을 함께 올리는 곳은 제목으로 가린다. Traders Union의 "KT, 800억 원 펀드 결성해 AI 반도체·피지컬 AI 투자 확대"는 기사이고
 * "삼성전자 주가, 주요 가격대 부근 횡보 속 ₩173,850 지지선 유지"는 차트 분석이다. 다른 언론은 '매도세·모멘텀·박스권'을 있었던 일을 전할 때도 쓰므로 이 말은 Traders Union에서만 본다.
 */
const MIXED_SOURCES: Record<string, RegExp> = {
  'Traders Union': new RegExp(`${PRICE_OUTLOOK.source}|저항선|지지선|모멘텀|매수세|매도세|매도 압력|과매수|과매도|이동평균|박스권|기술적|\\b(?:support|resistance|momentum|overbought|oversold|technicals?|MA-\\d+)\\b`, 'i'),
  FinanceFeeds: PRICE_OUTLOOK, TradingKey: PRICE_OUTLOOK,
};
/**
 * 어느 곳에서 왔든 회사 이름만 바꿔 되풀이하는 문장. Zacks·Simply Wall St·24/7 Wall St.·Motley Fool의 글은 야후·나스닥 이름으로도 오는데, 그곳에는 진짜 기사도 많아 출처로 가릴 수 없다.
 * 값이 싼지 비싼지는 종목 코드가 함께 적힌 제목만 본다. "Upstart CEO calls shares 'most undervalued stock I know of'"는 회사에 있었던 일이다.
 */
const STOCK_PHRASES = [
  // 시장과 견준 하루 움직임
  /\([A-Z.]+\)[^:]* than (?:the )?(?:broader |general )?market(?: today)?$/i, /\([A-Z.]+\).*: (?:what (?:you|investors) (?:should|need to) know|(?:some|key|important) (?:facts|insights|information))\b/i,
  /\bthe market dipped but\b/i, /\bstock .*\b(?:out|under)performs (?:market$|.*\bcompetitors\b)/i, /\bfacts behind the movement\b/i, /변동을 뒷받침하는 사실/,
  // 종목 소개와 값 매기기
  /\btrending stock\b/i, /\binvestors heavily search\b/i, /\bis attracting investor attention\b/i, /\bsince last earnings report\b/i, /\bcan the run continue\b/i, /\b(?:bull|bear) of the day\b/i,
  /\bis a strong (?:value|growth|momentum) stock\b/i, /\btop momentum pick\b/i, /\bwall street analysts (?:think|believe)\b/i, /\bconsidered a good investment by brokers\b/i, /\banalysts (?:offer insights|are (?:bullish|bearish|neutral)|have conflicting sentiments) on\b/i,
  /\([A-Z.]+\).*\b(?:undervalued|overvalued|fair value|fully (?:valued|priced))\b/i, /\b12.month price target\b.*\bimplies\b/i, /12개월 목표주가 .*상승 여력/,
  // 살지 말지, 얼마가 될지
  /\bvs\.? [^:]+: (?:here['’]s )?which\b/i, /\bshould you buy\b/i, /\bis (?:\S+ ){1,4}a (?:better )?buy\b/i, /\btime to buy (?:the dip|\S+ stock)\b/i, /\bwhat will it take to get \S+ (?:stock|shares) back\b/i,
  /^(?:price )?prediction: /i, /\$[\d,]+ (?:in|investment|stake)\b.*\bworth\b/i, /\bif you(?:['’]d)? (?:invested|put) \$[\d,]+/i,
];
/** 기사가 아니라 시세·옵션·재무·공시 자료 쪽의 제목: "OKLO Jan 2027 16.000 call stock price, news, quote and history", "Upstart Holdings, Inc. Market Cap – NASDAQ:UPST". */
const DATA_PAGES = [
  /\bstock price, news\b/i, /\bstock price and (?:chart|data)\b/i, /\blive (?:price|charts?)\b/i, /\btokenized stock (?:\(|price)/i, /\b(?:interactive stock|seasonal returns) chart\b/i, /\bstock historical prices\b/i,
  /\boptions? chain\b/i, /\bquote comparison\b/i, /\bstock comparison - side by side\b/i, /\bmarket cap [–—-] [A-Z]+:[A-Z0-9.]+$/i, /\| rsi, moving averages\b/i, /\bmonthly returns by year\b/i, /\|가격:/,
  /\) stock forecasts?$/i, /\bstock (?:analysis|forecast) &/i, /\bstock price (?:forecast|prediction)\b/i, /\banalyst insights, price targets\b/i, /\banalyst ratings, estimates\b/i, /예상 & 목표가/,
  /\) (?:cash flow|balance sheet)(?: - yahoo finance)?$/i, /\) q\d fy\d{4} earnings call transcript$/i, /^transcript ?: /i, /\bvaluation measures (?:and|&) financial statistics\b/i, /\bearnings dates, call\b/i, /\bresults, call & slides\b/i, /\) dividend history\b/i, /\bdividend history & ex-dates\b/i,
  /\bstock major holders\b/i, /\binsider ownership (?:and|&) holdings\b/i, /\brecent insider transactions$/i, /\bcongressional trade on\b/i, /\bshares (?:withheld|held) for taxes\b/i, /\bauto-callable notes\b/i,
  /^form \d.*\bfor: \d/i, /\bsec (?:filings - yahoo finance$|filing - form \d|form \S+ filed by\b)/i,
  /\blatest (?:stock news|press releases) (?:and|&)/i, /\bstock news today$/i, /\bcompany profile (?:and|&) facts\b/i, /\bcompany & people \|/i, /\) stock forums?\b/i, /\bpodcasts & related content\b/i, /^[A-Z.]+ - .+ \| news$/i,
];
/** 회사에 있었던 일을 전하는 기사가 아니라 틀에 맞춘 분석 글이나 시세 쪽인가. 숨기지 않고 맨 뒤에 둔다. */
export function isTemplated({ title, source = '' }: { title: string; source?: string }) {
  if (TEMPLATE_SOURCES.has(source)) return true;
  const text = title.slice(0, TITLE_LIMIT);
  return !!MIXED_SOURCES[source]?.test(text) || STOCK_PHRASES.some(pattern => pattern.test(text)) || DATA_PAGES.some(pattern => pattern.test(text));
}

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36';

function xmlText(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(?:amp|lt|gt|quot|apos);|&#(?:x[\da-f]+|\d+);/gi, entity => {
      const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
      const normalized = entity.toLowerCase();
      if (named[normalized]) return named[normalized];
      const point = normalized.startsWith('&#x') ? parseInt(normalized.slice(3), 16) : parseInt(normalized.slice(2), 10);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point) : '';
    }).trim();
}

/** 구글이 답은 했지만 기사 목록이 아니다(429 같은 거절, 막는 쪽). 답이 늦거나 연결이 끊긴 것과 달리 한동안 이어지고, 곧바로 다시 물으면 더 막힌다. */
export class NewsRefused extends Error {}

export function parseFeed(xml: string): NewsItem[] {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml) || !/<\/channel\s*>/i.test(xml) || !/<\/rss\s*>/i.test(xml)) throw new NewsRefused('Invalid news feed');
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)].flatMap(([, item]) => {
    const tag = (name: string) => xmlText(item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}\\s*>`, 'i'))?.[1] || '');
    const rawTitle = tag('title');
    const link = tag('link') || item.match(/<link\s*\/>\s*(https?:\/\/[^\s<]+)/)?.[1] || '';
    const pubDate = tag('pubDate'); const date = Date.parse(pubDate);
    if (!rawTitle || !/^https?:\/\//i.test(link) || !Number.isFinite(date) || date > Date.now() + 300000) return [];
    return [{ title: rawTitle.replace(/ - [^-]+$/, '').trim(), link, pubDate,
      source: tag('source') || rawTitle.match(/ - ([^-]+)$/)?.[1].trim() || '',
      description: tag('description').replace(/<[^>]*>/g, '').slice(0, 150).trim() }];
  }).sort((a,b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}
export async function loadFeed(url: string, timeout: number) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(timeout), cache: 'no-store' });
  if (!response.ok) throw new NewsRefused(`News provider answered ${response.status}`);
  return parseFeed(await response.text());
}
