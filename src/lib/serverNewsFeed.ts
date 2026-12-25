export interface NewsItem { title: string; link: string; pubDate: string; source: string; description: string }

/**
 * 언론사가 아니라 누구나 글을 올리는 곳. 회사 뉴스 검색에 실제로 나온 이름만, 구글 뉴스에 적힌 그대로 둔다('블로그'는 네이버 블로그의 휴대폰 주소).
 * Autoblog 같은 매체가 있어 'blog'가 든 이름을 통째로 막지 않는다.
 */
const PERSONAL_SOURCES = new Set(['네이버 프리미엄콘텐츠', '브런치', '티스토리', '블로그', 'Naver Blog', 'Moomoo', 'Substack', 'YouTube']);
/** 기사가 아니라 개인이 올린 글인가. */
export const isPersonalPost = (source = '') => PERSONAL_SOURCES.has(source);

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

export function parseFeed(xml: string): NewsItem[] {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml) || !/<\/channel\s*>/i.test(xml) || !/<\/rss\s*>/i.test(xml)) throw Error('Invalid news feed');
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
  if (!response.ok) throw Error('News provider unavailable');
  return parseFeed(await response.text());
}
