import { describe, expect, it } from 'vitest';
import { workspaceSection, workspaceUrl } from '@/lib/workspaceNavigation';
import { readingLocation, stockReadingHref } from '@/lib/stockReadingLocation';

describe('workspace URLs', () => {
  it('supports existing PWA shortcuts and shared guides', () => {
    expect(workspaceSection(new URLSearchParams('section=news'))).toBe('news');
    expect(workspaceSection(new URLSearchParams('guide=rates'))).toBe('insights');
    expect(workspaceSection(new URLSearchParams('view=analysis'))).toBe('events');
    expect(workspaceSection(new URLSearchParams('view=unknown'))).toBe('portfolio');
  });
  it('keeps section context when stock detail closes', () => {
    expect(workspaceUrl('https://joobi.kr/?view=news&stock=AAPL', 'news', null)).toBe('/?view=news');
    expect(workspaceUrl('https://joobi.kr/?view=insights&guide=rates', 'insights', 'AAPL')).toBe('/?view=insights&guide=rates&stock=AAPL');
  });
  it('clears view-specific state without discarding unrelated parameters', () => {
    expect(workspaceUrl('https://joobi.kr/?view=insights&guide=rates&tool=macro&login=1', 'news', null)).toBe('/?view=news&login=1');
  });
  it('round-trips shareable Korean reading links and drops the article on a stock switch or exit', () => {
    const article = { kind: 'term', id: 'benchmark:나스닥100' } as const;
    const href = stockReadingHref('/?view=news#today', 'QQQ', article);
    expect(readingLocation(href, 'QQQ')).toEqual(article);
    expect(readingLocation(href, 'MSFT')).toBeNull();
    const absolute = new URL(href, 'https://joobi.kr').href;
    expect(workspaceUrl(absolute, 'news', 'MSFT')).toBe('/?view=news&stock=MSFT#today');
    expect(workspaceUrl(absolute, 'news', null)).toBe('/?view=news#today');
    expect(readingLocation(stockReadingHref(href, 'QQQ', null), 'QQQ')).toBeNull();
  });
});
