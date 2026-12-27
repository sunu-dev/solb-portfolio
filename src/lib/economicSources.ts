import type { EconomicEvent } from './economicEvents';
export const SOURCES = {
  fed: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
  bls: 'https://www.bls.gov/schedule/news_release/bls.ics',
  bea: 'https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics',
  bok: 'https://www.bok.or.kr/portal/singl/crncyPolicyDrcMtg/listYear.do?menuNo=200755&mtgSe=A',
};
export const BLS_RELEASE_SCHEDULES = {
  cpi: 'https://www.bls.gov/schedule/news_release/cpi.htm',
  jobs: 'https://www.bls.gov/schedule/news_release/empsit.htm',
};
const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const pad = (n: number) => String(n).padStart(2, '0');
const monthNumber = (name: string) => months.findIndex(month => month.toLowerCase() === name.toLowerCase()
  || month.slice(0, 3).toLowerCase() === name.replace(/\.$/, '').toLowerCase()) + 1;
export function zonedIso(date: string, time: string, zone = 'America/New_York') {
  const target = Date.parse(`${date}T${time}:00Z`);
  let value = target;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
    const get = (key: string) => parts.find(p => p.type === key)?.value;
    const represented = Date.parse(`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}Z`);
    value += target - represented;
  }
  return new Date(value).toISOString();
}
export function parseCalendarIcs(text: string, source: 'bls' | 'bea'): EconomicEvent[] {
  const out: EconomicEvent[] = [];
  for (const block of text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const title = block.match(/\nSUMMARY:(.+)/)?.[1]?.trim().replace(/\\,/g, ',') || '';
    const kind = /Consumer Price Index/.test(title) ? 'cpi' : /Employment Situation/.test(title) ? 'jobs' : /Personal Income and Outlays/.test(title) ? 'pce' : null;
    const dt = block.match(/DTSTART([^:]*):(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/);
    const period = title.match(new RegExp(`(${months.join('|')})\\s+(20\\d{2})`));
    if (!kind || !dt || !period) continue;
    const ref = `${period[2]}-${pad(months.indexOf(period[1]) + 1)}`;
    const date = `${dt[2]}-${dt[3]}-${dt[4]}`;
    const at = dt[8] ? `${date}T${dt[5]}:${dt[6]}:${dt[7]}Z` : zonedIso(date, `${dt[5]}:${dt[6]}`);
    out.push({ key: `${kind}:${ref}`, kind, period: ref, title: kind === 'cpi' ? '미국 소비자물가 CPI' : kind === 'jobs' ? '미국 고용보고서' : '미국 소비지출 물가 PCE', at, timeKnown: true, sourceUrl: source === 'bls' ? 'https://www.bls.gov/schedule/' : 'https://www.bea.gov/news/schedule' });
  }
  return out;
}

/** The BLS subscription omits reference months. Its release tables provide them explicitly. */
export function parseBlsReleaseSchedule(html: string, kind: keyof typeof BLS_RELEASE_SCHEDULES): EconomicEvent[] {
  const table = html.match(/<table\b[^>]*class=["'][^"']*\brelease-list\b[^"']*["'][^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!table || !/Reference Month/i.test(table) || !/Release Date/i.test(table) || !/Release Time/i.test(table)) return [];
  const events: EconomicEvent[] = [];
  for (const row of table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)]
      .map(([, value]) => value.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ').trim());
    const period = cells[0]?.match(/^([A-Za-z]+) (20\d{2})$/);
    const release = cells[1]?.match(/^([A-Za-z]+\.?) (\d{1,2}),? (20\d{2})$/);
    const time = cells[2]?.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/i);
    if (!period || !release || !time) continue;
    const refMonth = monthNumber(period[1]); const releaseMonth = monthNumber(release[1]);
    const hour = Number(time[1]); const minute = Number(time[2]);
    if (!refMonth || !releaseMonth || hour < 1 || hour > 12 || minute > 59) continue;
    const date = `${release[3]}-${pad(releaseMonth)}-${pad(Number(release[2]))}`;
    const stamp = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) continue;
    const ref = `${period[2]}-${pad(refMonth)}`;
    const hour24 = hour % 12 + (time[3].toUpperCase() === 'PM' ? 12 : 0);
    events.push({ key: `${kind}:${ref}`, kind, period: ref,
      title: kind === 'cpi' ? '미국 소비자물가 CPI' : '미국 고용보고서',
      at: zonedIso(date, `${pad(hour24)}:${pad(minute)}`), timeKnown: true,
      sourceUrl: BLS_RELEASE_SCHEDULES[kind] });
  }
  return events;
}
const FED_ORIGIN = 'https://www.federalreserve.gov';
const fomcStatementUrl = (date: string) => `${FED_ORIGIN}/newsevents/pressreleases/monetary${date.replaceAll('-', '')}a.htm`;
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
/** The FOMC schedules eight regular meetings a year, never closer than three weeks apart (2027: Oct 27 → Nov 17). */
export const FOMC_CALENDAR_LIMITS = { minPerYear: 6, maxPerYear: 8, minGapDays: 14 };
/** A statement belongs to a decision only when it is dated on that weekday decision's own ET date. */
export function isOwnFomcStatement(event: Pick<EconomicEvent, 'key' | 'at'>, url: string) {
  const date = event.key.match(/^fomc:(\d{4}-\d{2}-\d{2})$/)?.[1];
  const etDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(event.at));
  return !!date && !isWeekend(date) && etDate === date && url === fomcStatementUrl(date);
}
/**
 * Reads every year panel of the official multi-year page. A regular meeting becomes one decision on its last day at
 * 2 p.m. ET; notation votes and unscheduled or cancelled meetings carry a note and are skipped. `problems` lists signs
 * that the page was misread (weekend or duplicate decisions, wrong meeting counts, statements from another year).
 * Callers must not publish a calendar that has problems.
 */
export function inspectFedCalendar(html: string, now = Date.now()): { events: EconomicEvent[]; problems: string[] } {
  const events: EconomicEvent[] = []; const problems: string[] = [];
  // The live page indents its markup and wraps each title in <h4><a id>, so each panel starts at its title text.
  const headings = [...html.matchAll(/>\s*(20\d{2})\s+FOMC\s+Meetings\s*</g)];
  headings.forEach((heading, index) => {
    const year = heading[1];
    const panel = html.slice(heading.index + heading[0].length, headings[index + 1]?.index ?? html.length);
    let count = 0;
    for (const block of panel.split(/<div\b[^>]*\bclass="(?:[^"]*\s)?fomc-meeting(?:\s[^"]*)?"/).slice(1)) {
      const monthText = block.match(/fomc-meeting__month[^>]*>\s*<strong>([^<]+)/)?.[1]?.trim();
      const dayText = block.match(/fomc-meeting__date[^>]*>([^<]*)/)?.[1]?.replace(/&nbsp;|&#160;/gi, ' ').trim();
      if (!monthText || dayText === undefined) { problems.push(`${year}: unreadable meeting row`); continue; }
      const days = dayText.match(/^(\d{1,2})(?:\s*-\s*(\d{1,2}))?\*?$/);
      if (!days) continue;
      const spansMonths = monthText.includes('/'), month = monthNumber(monthText.split('/').at(-1)!.trim());
      const first = Number(days[1]), last = Number(days[2] ?? days[1]);
      const date = `${year}-${pad(month)}-${pad(last)}`;
      const stamp = Date.parse(`${date}T00:00:00Z`);
      if (!month || !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date
        || (days[2] ? (spansMonths ? first <= last : last !== first + 1) : spansMonths)) { problems.push(`${year}: unreadable date ${monthText} ${dayText}`); continue; }
      if (isWeekend(date)) { problems.push(`${date}: decision on a weekend`); continue; }
      const statements = [...block.matchAll(/href="(?:https?:\/\/www\.federalreserve\.gov)?\/newsevents\/pressreleases\/monetary(\d{4})(\d{4})a\.htm"/gi)];
      if (statements.some(([, stated]) => stated !== year)) problems.push(`${date}: statement from another year`);
      count++;
      // 이틀 회의만 받으므로(위 검사) 첫날은 결정일 하루 전이다. 달을 넘기는 회의도 같다.
      const from = days[2] ? new Date(stamp - 86400000).toISOString().slice(0, 10) : date;
      events.push({ key: `fomc:${date}`, kind: 'fomc', title: '미국 FOMC 금리 결정', at: zonedIso(date, '14:00'), timeKnown: true, sourceUrl: SOURCES.fed,
        meeting: { from, projections: dayText.endsWith('*') },
        ...(statements.some(([, y, md]) => `${y}-${md.slice(0, 2)}-${md.slice(2)}` === date) ? { result: { headline: '연준의 금리 결정문이 공개됐어요.', sourceUrl: fomcStatementUrl(date), note: '금리 수치와 향후 정책 설명은 공식 결정문에서 확인할 수 있어요.' } } : {}) });
    }
    if (count < FOMC_CALENDAR_LIMITS.minPerYear || count > FOMC_CALENDAR_LIMITS.maxPerYear) problems.push(`${year}: ${count} regular meetings`);
  });
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  sorted.forEach((event, i) => {
    if (i && Date.parse(event.at) - Date.parse(sorted[i - 1].at) < FOMC_CALENDAR_LIMITS.minGapDays * 86400000) problems.push(`${event.key.slice(5)}: duplicate of ${sorted[i - 1].key.slice(5)}`);
  });
  const thisYear = new Date(now).getUTCFullYear();
  if (!events.some(event => event.key.startsWith(`fomc:${thisYear}-`))) problems.push(`no ${thisYear} meetings`);
  return { events, problems };
}
/** Row-level parse only. Use inspectFedCalendar before publishing. */
export function parseFedCalendar(html: string): EconomicEvent[] {
  return inspectFedCalendar(html).events;
}
export function parseBokCalendar(html: string): EconomicEvent[] {
  const year = html.match(/option value="(20\d{2})" selected/)?.[1];
  if (!year) return [];
  const out: EconomicEvent[] = [];
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const day = row.match(/<th scope="row">(\d{2})월 (\d{2})일/);
    if (!day) continue;
    const date = `${year}-${day[1]}-${day[2]}`;
    const pdf = row.match(/href="([^"]+)" title="국문보도자료[^"\n]*\.pdf"/);
    out.push({ key: `bok:${date}`, kind: 'bok', title: '한국은행 기준금리 결정', at: `${date}T00:00:00+09:00`, timeKnown: false, sourceUrl: SOURCES.bok,
      ...(pdf ? { result: { headline: '한국은행의 기준금리 결정문이 공개됐어요.', sourceUrl: `https://www.bok.or.kr${pdf[1].replaceAll('&amp;','&')}`, note: '기준금리와 결정 이유는 한국은행 원문에서 확인할 수 있어요.' } } : {}) });
  }
  return out;
}
export const BOK_BASE_RATE_URL = 'https://www.bok.or.kr/portal/singl/baseRate/list.do?dataSeCd=01&menuNo=200643';
/**
 * 한국은행 '기준금리 추이' 표를 [바뀐 날, 연 이율(%)]로 읽는다. 오래된 순서.
 * 표에는 금리가 바뀐 날만 있다. 한 줄이라도 모양이 다르면 잘못 읽은 것으로 보고 빈 목록을 준다.
 */
export function parseBokBaseRates(html: string): [string, number][] {
  const table = html.match(/<table\b[^>]*>(?:(?!<\/table>)[\s\S])*?기준금리(?:(?!<\/table>)[\s\S])*?<\/table>/)?.[0];
  if (!table) return [];
  const rows: [string, number][] = [];
  for (const row of table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, value]) => value.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ').trim());
    if (!cells.length) continue;
    const day = cells[1]?.match(/^(\d{1,2})월 (\d{1,2})일$/), rate = Number(cells[2]);
    if (!/^(?:19|20)\d{2}$/.test(cells[0]) || !day || !/^\d{1,2}(?:\.\d{1,2})?$/.test(cells[2] ?? '') || !Number.isFinite(rate)) return [];
    rows.push([`${cells[0]}-${pad(Number(day[1]))}-${pad(Number(day[2]))}`, rate]);
  }
  return rows.reverse().every(([date], i, list) => !i || list[i - 1][0] < date) ? rows : [];
}
export function parseFredHistory(csv: string, series: string): Map<string, number> {
  const lines = csv.trim().split(/\r?\n/);
  const col = lines[0].split(',').indexOf(series);
  const out = new Map<string, number>();
  if (col < 1) return out;
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0]) || !cells[col]?.trim() || cells[col] === '.') continue;
    const value = Number(cells[col]);
    if (Number.isFinite(value)) out.set(cells[0], value);
  }
  return out;
}
