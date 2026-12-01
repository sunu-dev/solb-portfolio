import type { NewsItem } from '@/config/constants';

// Only group mechanical KRW price updates. Extra words can describe a company event.
const priceOnly = /^(?:주가\s*)?[,，]?\s*(?:(\d{1,2})월\s*(\d{1,2})일\s*)?장중\s+[\d,]+(?:만[\d,]*)?\s*원(?:에|에서)?\s+(?:[+−-]?\d+(?:\.\d+)?%\s*(?:상승|하락)|보합(?:권\s*등락)?)[.!]?$/;

export function groupStockPriceBulletins(items: NewsItem[], companyName: string | undefined) {
  const buckets = new Map<string, NewsItem[]>();
  const name = companyName?.trim();
  if (name) for (const item of items) {
    const title = item.title.trim().replace(/^\[특징주\]\s*/, '').replace(/\s*:\s*기업주식정보$/, '');
    if (!title.startsWith(name)) continue;
    const match = priceOnly.exec(title.slice(name.length).trim());
    const at = Date.parse(item.pubDate);
    if (!match || !Number.isFinite(at)) continue;
    const day = new Date(at + 9 * 3_600_000).toISOString().slice(0, 10);
    if (match[1] && (Number(match[1]) !== Number(day.slice(5, 7)) || Number(match[2]) !== Number(day.slice(8)))) continue;
    const bucket = buckets.get(day);
    if (bucket) bucket.push(item);
    else buckets.set(day, [item]);
  }
  const groups = [...buckets].filter(([, rows]) => rows.length > 1);
  const grouped = new Set(groups.flatMap(([, rows]) => rows));
  return { individual: items.filter(item => !grouped.has(item)), groups };
}
