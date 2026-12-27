import { KR_HOLIDAY_YEARS, KR_SPECIAL_HOURS, MARKET_HOLIDAYS } from '@/config/marketHolidays';
import { usCalendarDay } from '@/config/usTradingCalendar';
import { addDays, daysBetween, dayOf, kstDate, shortDay, spokenClock } from '@/utils/kstDate';
import type { EconomicEvent, EconomicKind } from './economicEvents';
import { zonedIso } from './economicSources';

/**
 * 검색으로 들어오는 사람이 여는 공개 일정 화면(/calendar)의 계산.
 * 자료는 앱의 경제 일정과 같다(economicFeed·marketHolidays·usTradingCalendar). 여기서는 고르고 줄 세우기만 한다.
 */
export const RELEASE_SLUGS = ['us-cpi', 'fomc', 'us-jobs', 'us-pce', 'bok'] as const;
export type ReleaseSlug = typeof RELEASE_SLUGS[number];
export const RELEASE_KIND = { 'us-cpi': 'cpi', fomc: 'fomc', 'us-jobs': 'jobs', 'us-pce': 'pce', bok: 'bok' } as const satisfies Record<ReleaseSlug, EconomicKind>;
export const MARKET_SLUGS = ['kr-holidays', 'us-holidays', 'kr-hours', 'us-hours'] as const;
export type CalendarSlug = ReleaseSlug | typeof MARKET_SLUGS[number];

const yearOf = (event: Pick<EconomicEvent, 'at'>) => kstDate(event.at).year;
const isWeekend = (key: string) => [0, 6].includes(new Date(`${key}T00:00:00Z`).getUTCDay());

/**
 * 화면에 보일 해. 12월 16일쯤부터는 다음 해 일정을 찾는 사람이 많아 다음 해를 보인다.
 * 그 해의 자료가 아직 없으면(covered가 false) 올해를 그대로 보인다.
 */
export function calendarYear(now: number, covered: (year: number) => boolean): number {
  const wanted = kstDate(now + 16 * 86400000).year;
  return covered(wanted) ? wanted : kstDate(now).year;
}
/** 한 해 일정이 다 나왔다고 볼 수 있는 최소 건수. 공식 일정이 일부만 올라온 해를 한 해 일정처럼 보이지 않는다. */
const FULL_YEAR: Record<typeof RELEASE_KIND[ReleaseSlug], number> = { cpi: 12, jobs: 12, pce: 12, fomc: 8, bok: 8 };
export const releaseYearCovered = (events: readonly EconomicEvent[], kind: keyof typeof FULL_YEAR, year: number) =>
  events.filter(e => e.kind === kind && yearOf(e) === year).length >= FULL_YEAR[kind];
export const releaseYear = (events: readonly EconomicEvent[], kind: keyof typeof FULL_YEAR, now: number) =>
  calendarYear(now, year => releaseYearCovered(events, kind, year));

/** 표에 올릴 발표. 고른 해의 발표와, 해가 바뀌기 전에 아직 남은 발표. */
export function releaseEvents(events: readonly EconomicEvent[], kind: EconomicKind, year: number, now: number): EconomicEvent[] {
  return events.filter(e => e.kind === kind && (yearOf(e) === year || (yearOf(e) < year && Date.parse(e.at) > now)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** '2026-12' → '2026년 12월' */
export const monthName = (period: string) => `${Number(period.slice(0, 4))}년 ${Number(period.slice(5, 7))}월`;
export const shiftMonth = (period: string, delta: number) => {
  const date = new Date(`${period.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
};
/** 1월 26~27일 · 4월 30일~5월 1일 */
export function dayRange(from: string, to: string): string {
  const a = dayOf(from), b = dayOf(to);
  return a.month === b.month ? `${a.month}월 ${a.day}~${b.day}일` : `${a.month}월 ${a.day}일~${b.month}월 ${b.day}일`;
}

export interface TrendPoint { label: string; short: string; value: number | null; text: string }

/** 매달 나오는 지수를 1년 전 같은 달과 비교한 비율. 비교할 숫자가 없는 달은 null로 남긴다(선이 끊긴다). */
export function yearOverYear(series: ReadonlyMap<string, number>, months: number): TrendPoint[] {
  return monthly(series, months, period => {
    const now = series.get(`${period}-01`), before = series.get(`${shiftMonth(period, -12)}-01`);
    return now !== undefined && before ? (now / before - 1) * 100 : null;
  });
}
export const monthlyLevel = (series: ReadonlyMap<string, number>, months: number) =>
  monthly(series, months, period => series.get(`${period}-01`) ?? null);
function monthly(series: ReadonlyMap<string, number>, months: number, read: (period: string) => number | null): TrendPoint[] {
  const last = [...series.keys()].sort().at(-1)?.slice(0, 7);
  if (!last) return [];
  const points = Array.from({ length: months }, (_, i) => shiftMonth(last, i - months + 1)).map(period => {
    const value = read(period);
    return { label: monthName(period), short: `${Number(period.slice(5))}월`, value, text: value === null ? '숫자 없음' : `${value.toFixed(1)}%` };
  });
  while (points.length && points[0].value === null) points.shift();
  return points;
}

/** 그날의 기준금리(%). 표에는 바뀐 날만 있으므로 그날까지의 마지막 값을 쓴다. */
export const rateOn = (changes: readonly (readonly [string, number])[], date: string) => changes.findLast(([day]) => day <= date)?.[1] ?? null;

// ── 휴장일 ────────────────────────────────────────────────────────────────
export interface Closure { date: string; label: string }
export type Market = 'KR' | 'US';
const krHoliday = (key: string) => MARKET_HOLIDAYS.find(h => h.date === key && h.market !== 'US')?.label ?? null;
const holidayOn = (market: Market, key: string) => market === 'KR' ? krHoliday(key) : usCalendarDay(key).holiday;
export const isClosed = (market: Market, key: string) => isWeekend(key) || holidayOn(market, key) !== null;
export const holidayYearCovered = (market: Market, year: number) => market === 'KR' ? KR_HOLIDAY_YEARS.has(year) : usCalendarDay(`${year}-01-01`).known;

function daysOfYear(year: number): string[] {
  const first = `${year}-01-01`;
  return Array.from({ length: daysBetween(first, `${year}-12-31`) + 1 }, (_, i) => addDays(first, i));
}
/** 평일인데 거래소가 쉬는 날. */
export const closures = (market: Market, year: number): Closure[] => daysOfYear(year)
  .flatMap(date => { const label = holidayOn(market, date); return label && !isWeekend(date) ? [{ date, label }] : []; });
/** 주말과 겹쳐 따로 쉬지 않는 한국 공휴일. */
export const weekendHolidays = (year: number): Closure[] => daysOfYear(year)
  .flatMap(date => { const label = krHoliday(date); return label && isWeekend(date) ? [{ date, label }] : []; });

export interface Break { from: string; to: string; days: number; label: string }
/** '설날 연휴'·'설날 대체'를 '설날'로. */
export const plainName = (label: string) => label.replace(/ (연휴|대체|대체휴일)$/, '');
/** 주말과 이어져 사흘 넘게 쉬는 때. 해를 넘기는 연휴도 함께 센다. */
export function longBreaks(market: Market, year: number): Break[] {
  const out: Break[] = [];
  for (let day = `${year}-01-01`; day <= `${year}-12-31`;) {
    if (!isClosed(market, day)) { day = addDays(day, 1); continue; }
    let from = day, to = day;
    // 전해 자료가 있을 때만 해를 거슬러 올라간다.
    while (isClosed(market, addDays(from, -1)) && holidayYearCovered(market, Number(addDays(from, -1).slice(0, 4)))) from = addDays(from, -1);
    while (isClosed(market, addDays(to, 1))) to = addDays(to, 1);
    const days = daysBetween(from, to) + 1;
    const names = Array.from({ length: days }, (_, i) => holidayOn(market, addDays(from, i))).filter((name): name is string => name !== null);
    if (days >= 3 && names.length) {
      out.push({ from, to, days, label: from.slice(0, 4) !== to.slice(0, 4) ? '연말연시' : plainName(names[0]) });
    }
    day = addDays(to, 1);
  }
  return out;
}
/** 거래일을 세어 며칠 뒤로 간다(결제일 계산). */
export function addTradingDays(market: Market, from: string, count: number): string {
  let day = from;
  for (let left = count; left > 0;) { day = addDays(day, 1); if (!isClosed(market, day)) left--; }
  return day;
}
export function previousTradingDay(market: Market, from: string): string {
  let day = addDays(from, -1);
  while (isClosed(market, day)) day = addDays(day, -1);
  return day;
}

/** 미국 정규장이 평소보다 일찍 끝나는 날과 그때의 한국 시각. */
export function usEarlyCloses(year: number): { date: string; closesAt: string }[] {
  return daysOfYear(year).flatMap(date => {
    const { closeMinute, holiday } = usCalendarDay(date);
    if (closeMinute >= 960 || holiday || isWeekend(date)) return [];
    const time = `${String(Math.floor(closeMinute / 60)).padStart(2, '0')}:${String(closeMinute % 60).padStart(2, '0')}`;
    return [{ date, closesAt: zonedIso(date, time) }];
  });
}
/** 미국 휴장일에 한국 시간으로 열리지 않는 정규장. '1월 18일 밤 ~ 19일 새벽' */
export function missedUsSession(date: string): string {
  const opens = kstDate(zonedIso(date, '09:30')), closes = kstDate(zonedIso(date, '16:00'));
  return `${opens.month}월 ${opens.day}일 밤 ~ ${closes.month === opens.month ? '' : `${closes.month}월 `}${closes.day}일 새벽`;
}
/** 미국 서머타임이 시작하고 끝나는 일요일(미국 날짜). 3월 둘째, 11월 첫째 일요일. */
export function usDaylightSaving(year: number): { start: string; end: string } {
  const sunday = (month: number, nth: number) => {
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    return addDays(first, (7 - new Date(`${first}T00:00:00Z`).getUTCDay()) % 7 + (nth - 1) * 7);
  };
  return { start: sunday(3, 2), end: sunday(11, 1) };
}

// ── 한 해 모아 보기 ────────────────────────────────────────────────────────
export interface CalendarEntry { key: string; at: string; timeKnown: boolean; date: string; day: string; time: string; label: string; slug: CalendarSlug }
const MONTHLY_NAME = { cpi: '미국 CPI', jobs: '미국 고용보고서', pce: '미국 PCE 물가' } as const;

export function entryFor(event: EconomicEvent): CalendarEntry | null {
  const slug = RELEASE_SLUGS.find(s => RELEASE_KIND[s] === event.kind);
  if (!slug) return null;
  const when = kstDate(event.at);
  const label = event.kind === 'fomc' ? `FOMC 금리 결정${event.meeting?.projections ? ' · 점도표' : ''}`
    : event.kind === 'bok' ? '한국은행 기준금리 결정'
    : `${MONTHLY_NAME[event.kind as keyof typeof MONTHLY_NAME]}${event.period ? ` · ${Number(event.period.slice(5))}월분` : ''}`;
  return { key: event.key, at: event.at, timeKnown: event.timeKnown, date: when.key, day: shortDay(when), time: event.timeKnown ? spokenClock(when) : '오전', label, slug };
}
/** 고른 해의 발표·휴장일을 날짜순으로 섞는다. 공식 휴장일을 아직 모르는 시장은 뺀다. */
export function yearEntries(events: readonly EconomicEvent[], year: number): CalendarEntry[] {
  const out = events.filter(e => yearOf(e) === year).flatMap(e => entryFor(e) ?? []);
  const allDay = (key: string, date: string, label: string, slug: CalendarSlug, time = '') =>
    out.push({ key, at: `${date}T00:00:00+09:00`, timeKnown: false, date, day: shortDay(dayOf(date)), time, label, slug });
  if (holidayYearCovered('KR', year)) {
    for (const { date, label } of closures('KR', year)) allDay(`kr:${date}`, date, `한국 휴장 · ${label.replace(/ 휴장$/, '')}`, 'kr-holidays');
    for (const [date, hours] of Object.entries(KR_SPECIAL_HOURS)) if (date.startsWith(`${year}-`)) {
      allDay(`kr-open:${date}`, date, `한국 늦은 개장 · ${hours.reason}`, 'kr-holidays', spokenClock({ hour: Math.floor(hours.open / 60), minute: hours.open % 60 }));
    }
  }
  if (holidayYearCovered('US', year)) {
    for (const { date, label } of closures('US', year)) allDay(`us:${date}`, date, `미국 휴장 · ${label}`, 'us-holidays');
    for (const { date, closesAt } of usEarlyCloses(year)) {
      const when = kstDate(closesAt);
      out.push({ key: `us-early:${date}`, at: closesAt, timeKnown: true, date: when.key, day: shortDay(when), time: spokenClock(when), label: '미국 정규장 일찍 마감', slug: 'us-holidays' });
    }
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.key.localeCompare(b.key));
}
