import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
import snapshot from '@/data/economic-schedule.json';
import { FOMC_CALENDAR_LIMITS, SOURCES, inspectFedCalendar, isOwnFomcStatement, parseFedCalendar } from '@/lib/economicSources';
import { attachEconomicResult, getEconomicFeed, readEconomicSchedule } from '@/lib/economicFeed';
import { recentResults, type EconomicEvent } from '@/lib/economicEvents';

// Official multi-year page as served on 2026-12-01 15:37 UTC (2021–2026 panels plus the future 2027 panel).
const official = readFileSync(`${process.cwd()}/src/__tests__/fixtures/fed-fomccalendars-2026-12-01.htm`, 'utf8');
const asOf = Date.parse('2026-12-01T15:37:00Z');
const OFFICIAL = {
  2026: ['01-28', '03-18', '04-29', '06-17', '07-29', '09-16', '10-28', '12-09'],
  2027: ['01-27', '03-17', '04-28', '06-09', '07-28', '09-15', '10-27', '11-17'],
};
const keysOf = (events: EconomicEvent[], prefix: string) => events.filter(e => e.key.startsWith(`fomc:${prefix}`)).map(e => e.key).sort();
const weekday = (key: string) => new Date(`${key.slice(5)}T00:00:00Z`).getUTCDay();
const statementOf = (e?: EconomicEvent) => e?.result?.sourceUrl.split('/').pop();
// The 2026 December row after the Fed adds its statement link (same markup as the October row).
const decemberBlock = official.match(/<strong>December<\/strong>[\s\S]*?fomc-meeting__date[^>]*>8-9\*<\/div>/)?.[0] ?? '';
const withDecemberLink = (file: string) => official.replace(decemberBlock, `${decemberBlock}<a href="/newsevents/pressreleases/${file}">HTML</a>`);
const page = (year: number, rows: string[][]) => `<div class="panel panel-default">\r\n  <div class="panel-heading"><h4><a id="1">${year} FOMC Meetings</a></h4></div>\r\n${rows
  .map(([month, days, link = '']) => `    <div class="row fomc-meeting" ">\r\n      <div class="fomc-meeting__month col-xs-5"><strong>${month}</strong></div>\r\n      <div class="fomc-meeting__date col-xs-4">${days}</div>${link && `<a href="${link}">HTML</a>`}\r\n    </div>`).join('\r\n')}\r\n</div>`;
const regular2026 = [['January', '27-28'], ['March', '17-18*'], ['April', '28-29'], ['June', '16-17*'], ['July', '28-29'], ['September', '15-16*'], ['October', '27-28']];

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('official FOMC calendar page', () => {
  const { events, problems } = inspectFedCalendar(official, asOf);
  it('reads every year panel with one decision on the last meeting day', () => {
    expect(problems).toEqual([]);
    expect(keysOf(events, '2026')).toEqual(OFFICIAL[2026].map(d => `fomc:2026-${d}`));
    expect(keysOf(events, '2027')).toEqual(OFFICIAL[2027].map(d => `fomc:2027-${d}`));
    for (const year of ['2021', '2022', '2023', '2024', '2025']) expect(keysOf(events, year)).toHaveLength(8);
    expect(keysOf(events, '2026-11')).toEqual([]);
    expect(keysOf(events, '2027-12')).toEqual([]);
    expect(events.find(e => e.key === 'fomc:2026-12-09')).toMatchObject({ at: '2026-12-09T19:00:00.000Z', timeKnown: true });
    expect(events.find(e => e.key === 'fomc:2027-11-17')?.at).toBe('2027-11-17T19:00:00.000Z');
    expect(events.find(e => e.key === 'fomc:2025-12-10')?.at).toBe('2025-12-10T19:00:00.000Z');
    // Cross-month meetings end in the second month; a notation vote is not a scheduled decision.
    expect(keysOf(events, '2024-05')).toEqual(['fomc:2024-05-01']);
    expect(keysOf(events, '2023-02')).toEqual(['fomc:2023-02-01']);
    expect(keysOf(events, '2025-08')).toEqual([]);
    expect(new Set(events.map(e => e.key)).size).toBe(events.length);
    expect(events.filter(e => [0, 6].includes(weekday(e.key)))).toEqual([]);
  });
  it('attaches only the statement dated on that meeting', () => {
    expect(decemberBlock).toMatch(/December[\s\S]*8-9\*/);
    expect(events.filter(e => e.result).every(e => statementOf(e) === `monetary${e.key.slice(5).replaceAll('-', '')}a.htm`)).toBe(true);
    expect(events.filter(e => e.key.startsWith('fomc:2026') && e.result)).toHaveLength(7);
    expect(events.find(e => e.key === 'fomc:2026-12-09')?.result).toBeUndefined();
    expect(events.filter(e => e.key.startsWith('fomc:2027') && e.result)).toEqual([]);
    const published = inspectFedCalendar(withDecemberLink('monetary20261209a.htm'), asOf);
    expect(published.problems).toEqual([]);
    expect(statementOf(published.events.find(e => e.key === 'fomc:2026-12-09'))).toBe('monetary20261209a.htm');
  });
  it('never attaches a statement from another year or day', () => {
    const misplaced = inspectFedCalendar(withDecemberLink('monetary20251210a.htm'), asOf);
    expect(misplaced.events.find(e => e.key === 'fomc:2026-12-09')?.result).toBeUndefined();
    expect(misplaced.problems).toContain('2026-12-09: statement from another year');
    const otherDay = parseFedCalendar(page(2026, [['December', '8-9*', '/newsevents/pressreleases/monetary20261210a.htm']]));
    expect(otherDay).toHaveLength(1);
    expect(otherDay[0].result).toBeUndefined();
  });
});

describe('misread calendar guards', () => {
  it('flags the old single-panel reading instead of publishing it', () => {
    const squashed = official.replace(/>\s*20(?:2[1-5]|27) FOMC Meetings\s*</g, '><');
    const { problems } = inspectFedCalendar(squashed, asOf);
    expect(problems).toEqual(expect.arrayContaining([expect.stringMatching(/^2026: \d+ regular meetings$/), expect.stringMatching(/duplicate/), expect.stringMatching(/another year/)]));
  });
  it('rejects weekend decisions, duplicates within a meeting window and impossible meeting counts', () => {
    const weekend = inspectFedCalendar(page(2026, [...regular2026, ['November', '6-7']]), asOf);
    expect(weekend.events.map(e => e.key)).not.toContain('fomc:2026-11-07');
    expect(weekend.problems).toContain('2026-11-07: decision on a weekend');
    const duplicate = inspectFedCalendar(page(2026, [...regular2026, ['December', '8-9*'], ['December', '9-10']]), asOf);
    expect(duplicate.problems).toContain('2026-12-10: duplicate of 2026-12-09');
    const crowded = inspectFedCalendar(page(2026, [...regular2026, ['November', '3-4'], ['December', '8-9*']]), asOf);
    expect(crowded.problems).toContain(`2026: ${FOMC_CALENDAR_LIMITS.maxPerYear + 1} regular meetings`);
    expect(inspectFedCalendar(page(2026, [['December', '8-9*']]), asOf).problems).toContain('2026: 1 regular meetings');
    expect(inspectFedCalendar(page(2025, [...regular2026, ['December', '9-10*']]), asOf).problems).toContain('no 2026 meetings');
  });
  it('keeps a 21-day official gap (2027 Oct 27 → Nov 17) and skips notes such as notation votes', () => {
    const { events, problems } = inspectFedCalendar(page(2026, [...regular2026, ['November', '17 (notation vote)'], ['December', '8-9*']]), asOf);
    expect(problems).toEqual([]);
    expect(events.map(e => e.key)).not.toContain('fomc:2026-11-17');
    expect(inspectFedCalendar(official, asOf).events.some(e => e.key === 'fomc:2027-11-17')).toBe(true);
  });
});

describe('fallback and snapshot', () => {
  const fomcRows = (snapshot.events as EconomicEvent[]).filter(e => e.kind === 'fomc');
  it('snapshot matches the official 2026 and 2027 calendars', () => {
    const parsed = parseFedCalendar(official);
    for (const year of ['2026', '2027'] as const) {
      expect(keysOf(fomcRows, year)).toEqual(OFFICIAL[year].map(d => `fomc:${year}-${d}`));
      for (const row of fomcRows.filter(e => e.key.startsWith(`fomc:${year}`))) expect(row.at).toBe(parsed.find(e => e.key === row.key)?.at);
    }
    expect(fomcRows.filter(e => [0, 6].includes(weekday(e.key)))).toEqual([]);
    expect(fomcRows.filter(e => e.result && !isOwnFomcStatement(e, e.result.sourceUrl))).toEqual([]);
    expect(snapshot.sourceCheckedAt.fed.slice(0, 10)).toBe('2026-12-27');
  });
  it('carries the first meeting day and the projections mark (*)', () => {
    const parsed = parseFedCalendar(official);
    for (const row of fomcRows) expect(row.meeting?.from, row.key).toBe(parsed.find(e => e.key === row.key)?.meeting?.from);
    expect(fomcRows.find(e => e.key === 'fomc:2027-01-27')?.meeting?.from).toBe('2027-01-26');
    // A meeting across two months starts on the last day of the first one.
    expect(parsed.find(e => e.key === 'fomc:2024-05-01')?.meeting?.from).toBe('2024-04-30');
    const marked = (events: EconomicEvent[], year: string) => events.filter(e => e.key.startsWith(`fomc:${year}`) && e.meeting?.projections).map(e => e.key.slice(5));
    const in2026 = ['2026-03-18', '2026-06-17', '2026-09-16', '2026-12-09'];
    expect(marked(parsed, '2026')).toEqual(in2026);
    expect(marked(fomcRows, '2026')).toEqual(in2026);
    // The Fed marked the 2027 meetings on 2026-12-09, after this page was saved (checked again 2026-12-27).
    expect(marked(parsed, '2027')).toEqual([]);
    expect(marked(fomcRows, '2027')).toEqual(['2027-03-17', '2027-06-09', '2027-09-15', '2027-11-17']);
  });
  it('falls back to the snapshot and logs when the official page is misread', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(asOf);
    const squashed = official.replace(/>\s*20(?:2[1-5]|27) FOMC Meetings\s*</g, '><');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === SOURCES.fed ? new Response(squashed) : new Response('denied', { status: 403 })));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(readEconomicSchedule('fed')).rejects.toThrow(/^Fed calendar rejected/);
    const feed = await getEconomicFeed();
    expect(keysOf(feed.events, '2026-1')).toEqual(['fomc:2026-10-28', 'fomc:2026-12-09']);
    expect(keysOf(feed.events, '2027')).toEqual(OFFICIAL[2027].map(d => `fomc:2027-${d}`));
    expect(feed.warnings).toContain('연준 일정: 2026-12-27에 확인한 목록이에요. 변경 여부는 공식 일정을 확인해주세요.');
    expect(error).toHaveBeenCalledWith('Economic schedule source unavailable:', expect.objectContaining({ source: 'fed', reason: expect.stringMatching(/^Fed calendar rejected/) }));
  });
});

describe('FOMC results after the December 2026 decision', () => {
  const fred = (url: string) => {
    const id = new URL(url).searchParams.get('id')!;
    // Placeholder target range; only the linkage between decision and statement is under test.
    const value = id === 'DFEDTARL' ? '3.50' : id === 'DFEDTARU' ? '3.75' : '';
    const days = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    return new Response(`observation_date,${id}\n${value ? days.map(d => `${d},${value}`).join('\n') : '2026-10-01,1'}`);
  };
  const series = { DFEDTARL: new Map([['2026-12-09', 3.5], ['2026-12-10', 3.5]]), DFEDTARU: new Map([['2026-12-09', 3.75], ['2026-12-10', 3.75]]) };
  const fomcResults = (events: EconomicEvent[], now: number) => recentResults(events.map(e => attachEconomicResult(e, series, now)), now)
    .filter(e => e.kind === 'fomc').map(e => `${e.key} ${statementOf(e)}`);
  it.each([
    ['2026-12-11T12:00:00Z', ['fomc:2026-12-09 monetary20261209a.htm']],
    ['2026-12-16T12:00:00Z', ['fomc:2026-12-09 monetary20261209a.htm']],
    ['2026-12-19T12:00:00Z', []],
  ])('only the 2026-12-09 decision becomes a result with its own statement (%s)', (iso, expected) => {
    const now = Date.parse(iso);
    expect(fomcResults(parseFedCalendar(withDecemberLink('monetary20261209a.htm')), now)).toEqual(expected);
    // Before the Fed links its statement, the decision stays pending and nothing else stands in for it.
    expect(fomcResults(parseFedCalendar(official), now)).toEqual([]);
    expect(fomcResults(parseFedCalendar(withDecemberLink('monetary20251210a.htm')), now)).toEqual([]);
  });
  it('drops statements that belong to another meeting, year or a weekend date', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    const stale = (key: string, file: string): EconomicEvent => ({ key, kind: 'fomc', title: '미국 FOMC 금리 결정', at: `${key.slice(5)}T19:00:00.000Z`, timeKnown: true,
      sourceUrl: SOURCES.fed, result: { headline: '연준의 금리 결정문이 공개됐어요.', sourceUrl: `https://www.federalreserve.gov/newsevents/pressreleases/${file}` } });
    for (const event of [stale('fomc:2026-12-10', 'monetary20251210a.htm'), stale('fomc:2026-12-18', 'monetary20241218a.htm'),
      stale('fomc:2026-12-13', 'monetary20261213a.htm'), stale('fomc:2026-12-09', 'monetary20261210a.htm')]) {
      expect(attachEconomicResult(event, series, now).result).toBeUndefined();
    }
    expect(attachEconomicResult(stale('fomc:2026-12-09', 'monetary20261209a.htm'), series, now).result?.actual).toBe('3.50~3.75%');
  });
  it('feeds the briefing and market watch only the 12-09 decision, from the live page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-12-11T12:00:00Z'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === SOURCES.fed ? new Response(withDecemberLink('monetary20261209a.htm'))
      : url.startsWith('https://fred.stlouisfed.org/') ? fred(url) : new Response('denied', { status: 403 })));
    const feed = await getEconomicFeed();
    const fomc = feed.events.filter(e => e.kind === 'fomc');
    // The live page replaces the snapshot rows; the feed keeps 120 days of history and every listed future meeting.
    expect(fomc.map(e => e.key)).toEqual(['fomc:2026-09-16', 'fomc:2026-10-28', 'fomc:2026-12-09', ...OFFICIAL[2027].map(d => `fomc:2027-${d}`)]);
    expect(fomc.filter(e => [0, 6].includes(weekday(e.key)))).toEqual([]);
    expect(feed.warnings.some(w => w.startsWith('연준'))).toBe(false);
    const results = recentResults(feed.events, Date.now()).filter(e => e.kind === 'fomc');
    expect(results.map(e => e.key)).toEqual(['fomc:2026-12-09']);
    expect(results[0].result).toMatchObject({ actual: '3.50~3.75%', sourceUrl: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm' });
  });
});
