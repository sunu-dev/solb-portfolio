import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
import snapshot from '@/data/economic-schedule.json';
import { BLS_RELEASE_SCHEDULES, BOK_BASE_RATE_URL, parseBlsReleaseSchedule, parseBokBaseRates, parseCalendarIcs } from '@/lib/economicSources';
import { getBokBaseRates, getMacroHistory, readEconomicSchedule } from '@/lib/economicFeed';
import { kstDate } from '@/utils/kstDate';

const table = (period = 'October 2026', date = 'Nov. 06, 2026', time = '08:30 AM') => `
  <table class="release-list"><thead><tr><th>Reference Month</th><th>Release Date</th><th>Release Time</th></tr></thead>
  <tbody><tr><td>${period}</td><td>${date}</td><td>${time}</td></tr></tbody></table>`;
afterEach(() => vi.unstubAllGlobals());

describe('BLS reference periods and official release tables', () => {
  it('reads the stated observation month and converts the release across the year and daylight saving boundaries', () => {
    expect(parseBlsReleaseSchedule(table(), 'jobs')[0]).toMatchObject({
      key: 'jobs:2026-10', period: '2026-10', at: '2026-11-06T13:30:00.000Z',
      sourceUrl: BLS_RELEASE_SCHEDULES.jobs,
    });
    expect(parseBlsReleaseSchedule(table('December 2026', 'Jan. 08, 2027'), 'jobs')[0]?.at).toBe('2027-01-08T13:30:00.000Z');
    expect(parseBlsReleaseSchedule(table('June 2027', 'Jul. 14, 2027'), 'cpi')[0]?.at).toBe('2027-07-14T12:30:00.000Z');
  });
  it('does not invent reference months missing from the subscription calendar', () => {
    const ics = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=US-Eastern:20261106T083000\nSUMMARY:Employment Situation\nEND:VEVENT\nEND:VCALENDAR';
    expect(parseCalendarIcs(ics, 'bls')).toEqual([]);
  });
  it.each([
    table('October 2026', 'Feb. 30, 2027'), table('October 2026', 'Nov. 32, 2026'),
    table('October 2026', 'Nov. 06, 2026', '25:30 AM'), table('October 2026', 'Nov. 06, 2026', '08:61 AM'),
    table('Not a period', 'Nov. 06, 2026'), table().replace('Reference Month', 'Previous Month'),
    '<html>Access denied</html>',
  ])('rejects incomplete or invalid release evidence', html => {
    expect(parseBlsReleaseSchedule(html, 'cpi')).toEqual([]);
  });
  it('loads both official product schedules without relying on the incomplete ICS feed', async () => {
    const request = vi.fn(async (url: string) => new Response(url === BLS_RELEASE_SCHEDULES.cpi
      ? table('October 2026', 'Nov. 10, 2026') : table()));
    vi.stubGlobal('fetch', request);
    const events = await readEconomicSchedule('bls');
    expect(events.map(event => event.key)).toEqual(['cpi:2026-10', 'jobs:2026-10']);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.map(([url]) => url)).toEqual(Object.values(BLS_RELEASE_SCHEDULES));
  });
  it('preserves failed status when either product schedule is blocked or has no dated table', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === BLS_RELEASE_SCHEDULES.cpi
      ? new Response(table()) : new Response('denied', { status: 403 })));
    await expect(readEconomicSchedule('bls')).rejects.toThrow('403');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>not a schedule</html>')));
    await expect(readEconomicSchedule('bls')).rejects.toThrow('empty BLS');
  });
});

describe('Bank of Korea base rates', () => {
  // 한국은행 '기준금리 추이' 표의 모양 그대로(2026-12-27 확인). 최신이 위에 온다.
  const row = (year: string, day: string, rate: string) => `<tr>\n<td class="fb">${year}</td>\n<td>${day}</td>\n<td>${rate}</td>\n</tr>`;
  const page = (...rows: string[]) => `<table><tr><td>다른 표</td></tr></table><table class="fixed"><caption>한국은행 기준금리 추이</caption>
    <thead><tr><th scope="col" colspan="2">변경일자</th><th scope="col" class="fb">기준금리</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const rows = [row('2026', '11월 26일', '3.25'), row('2026', '08월 27일', '3.00'), row('2025', '05월 29일', '2.50')];

  it('lists the changes oldest first', () => {
    expect(parseBokBaseRates(page(...rows))).toEqual([['2025-05-29', 2.5], ['2026-08-27', 3], ['2026-11-26', 3.25]]);
  });
  it.each([
    ['a row with another shape', page(...rows, row('2025', '02/25', '2.75'))],
    ['a rate that is not a number', page(...rows, row('2025', '02월 25일', '연 2.75'))],
    ['rows out of order', page(...[...rows].reverse())],
    ['no table', '<html>점검 중</html>'],
  ])('gives nothing when it sees %s', (_, html) => {
    expect(parseBokBaseRates(html)).toEqual([]);
  });
  it('gives an empty list or an empty series instead of failing the page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    expect(await getBokBaseRates()).toEqual([]);
    expect((await getMacroHistory(['CPIAUCNS', 'UNRATE'])).map(series => series.size)).toEqual([0, 0]);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url === BOK_BASE_RATE_URL ? page(...rows) : 'observation_date,UNRATE\n2026-11-01,4.0')));
    expect((await getBokBaseRates()).at(-1)).toEqual(['2026-11-26', 3.25]);
    expect((await getMacroHistory(['UNRATE']))[0].get('2026-11-01')).toBe(4);
  });
});

describe('the reviewed 2027 schedule kept in the repository', () => {
  const dates = (kind: string) => snapshot.events.filter(e => e.kind === kind && kstDate(e.at).year === 2027).map(e => kstDate(e.at).key.slice(5));
  it('has the official release days on the Korean calendar', () => {
    // 미국 노동통계국·경제분석국·한국은행의 2027 일정(2026-12-27 확인).
    expect(dates('cpi')).toEqual(['01-13', '02-11', '03-10', '04-13', '05-12', '06-10', '07-14', '08-11', '09-14', '10-14', '11-10', '12-10']);
    expect(dates('jobs')).toEqual(['01-08', '02-05', '03-05', '04-02', '05-07', '06-04', '07-02', '08-06', '09-03', '10-08', '11-05', '12-03']);
    expect(dates('pce')).toEqual(['01-28', '02-25', '03-31', '04-29', '05-27', '06-25', '07-29', '08-25', '09-30', '10-28', '11-24', '12-22']);
    expect(dates('bok')).toEqual(['01-14', '02-25', '04-09', '05-27', '07-15', '08-26', '10-15', '11-25']);
  });
  it('puts every US release at 08:30 New York time and keeps the list in order', () => {
    const us = snapshot.events.filter(e => ['cpi', 'jobs', 'pce'].includes(e.kind) && kstDate(e.at).year === 2027);
    // 서머타임(2027-03-14~11-07)에는 밤 9시 30분, 그 밖에는 밤 10시 30분.
    for (const e of us) expect(`${e.key} ${kstDate(e.at).hour}:${kstDate(e.at).minute}`).toBe(`${e.key} ${e.at >= '2027-03-14' && e.at < '2027-11-07' ? 21 : 22}:30`);
    const times = snapshot.events.map(e => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(snapshot.events.map(e => e.key)).size).toBe(snapshot.events.length);
  });
});
