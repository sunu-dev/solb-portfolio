import type { ReadingRef } from './stockReadingGraph';

export function readingKey(ref: ReadingRef) {
  return ref.kind + ':' + ref.id;
}

export function readingLocation(href: string, symbol: string): ReadingRef | null {
  if (!href) return null;
  const params = new URL(href, 'https://joobi.kr').searchParams;
  const value = params.get('read');
  if (params.get('stock')?.trim().toUpperCase() !== symbol || !value || value.length > 160) return null;
  const split = value.indexOf(':');
  const kind = value.slice(0, split);
  const id = value.slice(split + 1);
  if (!id.trim() || (kind !== 'stock' && kind !== 'term' && kind !== 'topic')) return null;
  return { kind, id };
}

export function stockReadingHref(href: string, symbol: string, article: ReadingRef | null) {
  const url = new URL(href || '/', 'https://joobi.kr');
  url.searchParams.set('stock', symbol);
  if (article) url.searchParams.set('read', readingKey(article));
  else url.searchParams.delete('read');
  return url.pathname + url.search + url.hash;
}
