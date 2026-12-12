import { describe, expect, it } from 'vitest';
import { marketWatchCacheControl, presentWatchEvent, publicWatchEvent, PUBLIC_WATCH_HISTORY, type WatchEvent } from '@/lib/marketWatch';

const revision = (i: number, title = `소식 ${i}`) => ({ at: `2026-12-0${(i % 8) + 1}T00:00:00Z`, asOf: `2026-12-08T0${i % 10}:00:00Z`, title, summary: `요약 ${i}`, status: 'reported' as const });
const event = (history: WatchEvent['history']): WatchEvent => ({
  id: 'news:test', kind: 'market-news', market: 'us', title: '테스트 관련 소식', summary: '대표 문장', meaning: '뜻', path: ['경로'],
  watch: '다음', limits: '한계', sectors: [], sources: [{ label: '출처', url: 'https://example.com/a', at: '2026-12-08T00:00:00Z', title: '기사' }],
  status: 'reported', priority: 10, asOf: '2026-12-08T09:00:00Z', fingerprint: 'x'.repeat(600),
  firstSeenAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-08T09:00:00Z', lastObservedAt: '2026-12-08T09:00:00Z', history,
});

describe('market watch payload sent to browsers', () => {
  it('drops the server-only fingerprint', () => {
    expect(publicWatchEvent(event([revision(1)]))).not.toHaveProperty('fingerprint');
  });

  it('keeps only the history entries the screen shows, newest last', () => {
    const history = Array.from({ length: 12 }, (_, i) => revision(i));
    const out = publicWatchEvent(event(history));
    expect(out.history).toHaveLength(PUBLIC_WATCH_HISTORY);
    expect(out.history.map(item => item.title)).toEqual(presentWatchEvent(event(history)).history.slice(-5).map(item => item.title));
  });

  it('gives the browser what it would have built itself (presenting again changes nothing)', () => {
    const history = [revision(1), revision(1), revision(2), revision(3)]; // a duplicate the screen de-duplicates
    const sent = publicWatchEvent(event(history));
    const { fingerprint: _f, ...full } = presentWatchEvent(event(history));
    expect(presentWatchEvent({ ...sent, fingerprint: '' } as WatchEvent)).toEqual({ ...full, fingerprint: '' });
  });
});

describe('market watch CDN cache', () => {
  const run = { scope: 'us', at: '2026-12-08T09:00:00Z' } as never;
  it('caches a feed with data for 5 minutes and serves it stale while revalidating', () => {
    expect(marketWatchCacheControl({ runs: [run], events: [event([])] })).toBe('public, s-maxage=300, stale-while-revalidate=600');
  });
  it('never caches an empty feed at the edge', () => {
    expect(marketWatchCacheControl({ runs: [], events: [event([])] })).toBe('no-store');
    expect(marketWatchCacheControl({ runs: [run], events: [] })).toBe('no-store');
  });
});
