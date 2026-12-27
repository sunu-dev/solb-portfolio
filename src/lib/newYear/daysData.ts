import { KR_SPECIAL_HOURS, MARKET_HOLIDAYS } from '@/config/marketHolidays';
import type { EconomicEvent } from '@/lib/economicEvents';
import { kstDate, spokenClock, spokenMinutes } from '@/utils/kstDate';
import { DAY_KINDS, type DayKind, type NewYearDay } from './days';
import { NEW_YEAR } from './store';

const RELEASES: ReadonlySet<string> = new Set<DayKind>(['cpi', 'jobs', 'fomc', 'bok']);
const isWeekend = (key: string) => [0, 6].includes(new Date(`${key}T00:00:00Z`).getUTCDay());
const holiday = (date: string, market: 'KR' | 'US') => MARKET_HOLIDAYS.some(day => day.date === date && (day.market === market || day.market === 'BOTH'));

/** 한 해의 발표일과 쉬는 날. 앱의 경제 일정과 휴장일 표에서 고른다. 같은 날에 둘이 있으면 발표가 먼저다. */
export function newYearDays(events: readonly EconomicEvent[], year: number = NEW_YEAR): NewYearDay[] {
  const days: NewYearDay[] = [];
  for (const event of events) {
    const when = kstDate(event.at);
    if (when.year === year && RELEASES.has(event.kind)) days.push({ date: when.key, kind: event.kind as DayKind, ...(event.timeKnown ? { time: spokenClock(when), at: new Date(event.at).toISOString() } : {}), ...(event.result ? { out: true } : {}) });
  }
  const closed = [...new Set(MARKET_HOLIDAYS.map(day => day.date))].filter(date => date.startsWith(`${year}-`) && !isWeekend(date));
  for (const date of closed) {
    const kr = holiday(date, 'KR'), us = holiday(date, 'US');
    days.push(kr ? { date, kind: us ? 'both' : 'off', label: MARKET_HOLIDAYS.find(day => day.date === date && day.market !== 'US')!.label } : { date, kind: 'usoff' });
  }
  for (const [date, hours] of Object.entries(KR_SPECIAL_HOURS)) {
    if (date.startsWith(`${year}-01-`) && hours.open === 600) days.push({ date, kind: 'open', time: spokenMinutes(hours.open), at: new Date(Date.parse(`${date}T00:00:00+09:00`) + hours.open * 60000).toISOString() });
  }
  // 설날 당일이 주말이면 휴장일로는 나오지 않는다. 떡국을 먹는 날이라 따로 적는다.
  const seol = MARKET_HOLIDAYS.find(day => day.label === '설날' && day.date.startsWith(`${year}-`));
  if (seol && isWeekend(seol.date)) days.push({ date: seol.date, kind: 'seol' });
  return days.sort((a, b) => a.date.localeCompare(b.date) || DAY_KINDS.indexOf(a.kind) - DAY_KINDS.indexOf(b.kind));
}
