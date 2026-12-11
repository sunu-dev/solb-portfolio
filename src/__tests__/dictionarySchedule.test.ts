import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EconomicEvent } from '@/lib/economicEvents';
import { financialTerm } from '@/lib/financialTerms';
import {
  cachedScheduleFeed, DICTIONARY_EVENT_KIND, dictionaryEventKind, dictionarySchedule, loadScheduleFeed,
  resetScheduleFeedCache, scheduleDateLabel, scheduleResultLine,
} from '@/lib/dictionarySchedule';
import { suggestTermsInQuery } from '@/lib/dictionarySearch';

const event = (over: Partial<EconomicEvent> & Pick<EconomicEvent, 'key' | 'kind' | 'at'>): EconomicEvent =>
  ({ title: over.kind === 'cpi' ? '미국 소비자물가 CPI' : '미국 FOMC 금리 결정', timeKnown: true, sourceUrl: 'https://example.test', ...over });
const EVENTS: EconomicEvent[] = [
  event({ key: 'fomc:2026-10-28', kind: 'fomc', at: '2026-10-28T18:00:00.000Z', result: { headline: '발표 다음 날 미국 목표금리는 3.75~4.00%예요.', sourceUrl: 'x' } }),
  event({ key: 'fomc:2026-12-09', kind: 'fomc', at: '2026-12-09T19:00:00.000Z', result: { headline: '연준의 금리 결정문이 공개됐어요.', sourceUrl: 'x' } }),
  event({ key: 'fomc:2027-01-27', kind: 'fomc', at: '2027-01-27T19:00:00.000Z' }),
  event({ key: 'fomc:2027-03-17', kind: 'fomc', at: '2027-03-17T18:00:00.000Z' }),
  event({ key: 'cpi:2026-12-10', kind: 'cpi', at: '2026-12-10T13:30:00.000Z', result: { headline: '11월 소비자물가는 1년 전보다 3.7% 상승했어요.', sourceUrl: 'x' } }),
  event({ key: 'cpi:2027-01-13', kind: 'cpi', at: '2027-01-13T13:30:00.000Z' }),
  event({ key: 'pce:2026-12-20', kind: 'pce', at: '2026-12-20T13:30:00.000Z', title: '미국 PCE' }),
];
const NOW = Date.parse('2026-12-11T03:00:00.000Z');

describe('dictionary ↔ economic calendar mapping', () => {
  it('maps the release terms to the calendar kinds and nothing else', () => {
    expect(DICTIONARY_EVENT_KIND).toEqual({ fomc: 'fomc', 'policy-rate': 'fomc', 'dot-plot': 'fomc', fed: 'fomc', cpi: 'cpi' });
    for (const id of Object.keys(DICTIONARY_EVENT_KIND)) expect(financialTerm(id), id).toBeDefined();
    expect(dictionaryEventKind('etf')).toBeUndefined();
    expect(dictionaryEventKind('toString')).toBeUndefined();
  });

  it('picks the latest past release and the nearest upcoming one of the same kind', () => {
    const fomc = dictionarySchedule('fed', EVENTS, NOW);
    expect(fomc?.title).toBe('미국 FOMC 금리 결정');
    expect(fomc?.recent?.key).toBe('fomc:2026-12-09');
    expect(fomc?.next?.key).toBe('fomc:2027-01-27');
    const cpi = dictionarySchedule('cpi', EVENTS, NOW);
    expect([cpi?.recent?.key, cpi?.next?.key]).toEqual(['cpi:2026-12-10', 'cpi:2027-01-13']);
  });

  it('only uses the quarterly meetings for the dot plot', () => {
    const dot = dictionarySchedule('dot-plot', EVENTS, NOW);
    expect(dot?.recent?.key).toBe('fomc:2026-12-09');
    expect(dot?.next?.key).toBe('fomc:2027-03-17');
  });

  it('renders nothing for unmapped terms, empty feeds or an unknown clock', () => {
    expect(dictionarySchedule('etf', EVENTS, NOW)).toBeUndefined();
    expect(dictionarySchedule('fomc', [], NOW)).toBeUndefined();
    expect(dictionarySchedule('fomc', EVENTS, 0)).toBeUndefined();
  });
});

describe('schedule line formatting', () => {
  it('writes the date and time in Korean time', () => {
    expect(scheduleDateLabel(EVENTS[1])).toBe('12월 10일 04:00 (한국 시간)');
    expect(scheduleDateLabel(EVENTS[2])).toBe('1월 28일 04:00 (한국 시간)');
    expect(scheduleDateLabel(EVENTS[4])).toBe('12월 10일 22:30 (한국 시간)');
  });

  it('does not invent a time that has not been confirmed', () => {
    expect(scheduleDateLabel({ ...EVENTS[2], timeKnown: false })).toBe('1월 28일 · 시각 미정');
  });

  it('uses the published headline as is and nothing when there is no result', () => {
    expect(scheduleResultLine(EVENTS[1])).toBe('연준의 금리 결정문이 공개됐어요.');
    expect(scheduleResultLine(EVENTS[2])).toBeUndefined();
    expect(scheduleResultLine({ ...EVENTS[2], result: { headline: '  ', sourceUrl: 'x' } })).toBeUndefined();
  });
});

describe('schedule feed cache', () => {
  afterEach(() => resetScheduleFeedCache());

  it('fetches once and reuses the feed for the session', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ events: EVENTS, checkedAt: '2026-12-11T00:00:00Z', warnings: [] })));
    const [a, b] = await Promise.all([loadScheduleFeed(fetcher as unknown as typeof fetch), loadScheduleFeed(fetcher as unknown as typeof fetch)]);
    expect(a?.events).toHaveLength(EVENTS.length);
    expect(b).toBe(a);
    expect(await loadScheduleFeed(fetcher as unknown as typeof fetch)).toBe(a);
    expect(cachedScheduleFeed()).toBe(a);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/api/economic-events', expect.anything());
  });

  it('returns null on failure without caching it', async () => {
    const failing = vi.fn(async () => new Response('{}', { status: 500 }));
    expect(await loadScheduleFeed(failing as unknown as typeof fetch)).toBeNull();
    const throwing = vi.fn(async () => { throw new Error('offline'); });
    expect(await loadScheduleFeed(throwing as unknown as typeof fetch)).toBeNull();
    const malformed = vi.fn(async () => new Response(JSON.stringify({ events: 'nope' })));
    expect(await loadScheduleFeed(malformed as unknown as typeof fetch)).toBeNull();
    expect(cachedScheduleFeed()).toBeUndefined();
  });
});

describe('contained-alias suggestions', () => {
  const ids = (query: string) => suggestTermsInQuery(query).map(term => term.id);

  it('suggests 금리 and the terms built on it for 금리인상', () => {
    const found = ids('금리인상');
    expect(found[0]).toBe('interest');
    expect(found).toContain('policy-rate');
    expect(found.length).toBeLessThanOrEqual(4);
    const names = suggestTermsInQuery('금리인상').map(term => term.title.split(' · ')[0]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('prefers the longest name found inside the query', () => {
    expect(ids('기준금리 인하')[0]).toBe('policy-rate');
    expect(ids('FOMC 회의 결과')[0]).toBe('fomc');
  });

  it('stays quiet for short or unrelated queries', () => {
    expect(ids('금')).toEqual([]);
    expect(ids('zzzz')).toEqual([]);
  });
});
