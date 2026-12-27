import { KR_SPECIAL_HOURS } from '@/config/marketHolidays';
import { addDays, dayOf, daysBetween, kstDate, longDay, shortDay, spokenClock } from '@/utils/kstDate';
import {
  addTradingDays, calendarYear, closures, dayRange, holidayYearCovered, isClosed, longBreaks, missedUsSession, plainName, previousTradingDay,
  usDaylightSaving, usEarlyCloses, weekendHolidays, type Market,
} from './publicCalendar';

/** 휴장일 화면(/calendar/kr-holidays, /calendar/us-holidays)에 넣을 글. 날짜 계산은 publicCalendar.ts에 있다. */
export interface ClosureRow {
  date: string; at: string; day: string; label: string;
  /** 화면이 다루는 해보다 앞선 해일 때만 '2026년'처럼 채운다. */
  year: string | null;
  /** 한국은 주말까지 이어 쉬는 기간(하루만 쉬면 null), 미국은 한국에서 쉬는 밤. */
  span: string | null;
  days: number;
}

const pickYear = (market: Market, now: number) => calendarYear(now, year => holidayYearCovered(market, year));

/** 그해의 휴장일과, 해가 바뀌기 전에 아직 남은 휴장일. */
export function closureRows(market: Market, year: number, now: number): ClosureRow[] {
  const today = kstDate(now), years = today.year < year ? [today.year, year] : [year];
  const breaks = years.flatMap(y => longBreaks(market, y));
  return years.flatMap(y => closures(market, y)).filter(({ date }) => date.startsWith(`${year}-`) || date >= today.key).map(({ date, label }) => {
    const long = breaks.find(item => item.from <= date && date <= item.to), day = dayOf(date);
    return {
      date, at: `${date}T00:00:00+09:00`, day: shortDay(day), label, year: day.year === year ? null : `${day.year}년`,
      span: market === 'US' ? missedUsSession(date) : long ? dayRange(long.from, long.to) : null, days: long?.days ?? 1,
    };
  });
}

/** 화면이 다루는 해와 그해에 쉬는 평일. */
export function closureDays(market: Market, now: number): { year: number; days: string[] } {
  const year = pickYear(market, now);
  return { year, days: closures(market, year).map(day => day.date) };
}

export interface WeekendRow { name: string; days: string; instead: string }
/** 주말과 겹친 공휴일을 이름으로 묶고, 대신 쉬는 날을 찾는다. */
export function weekendRows(year: number): WeekendRow[] {
  const closed = closures('KR', year), groups = new Map<string, string[]>();
  for (const { date, label } of weekendHolidays(year)) groups.set(plainName(label), [...groups.get(plainName(label)) ?? [], date]);
  return [...groups].map(([name, dates]) => {
    const instead = closed.find(day => day.label === `${name} 대체` && day.date > dates.at(-1)! && daysBetween(dates.at(-1)!, day.date) <= 10);
    return { name, days: dates.map(date => shortDay(dayOf(date))).join(', '), instead: instead ? shortDay(dayOf(instead.date)) : '없음' };
  });
}

export interface KrClosurePage {
  year: number; rows: ClosureRow[]; weekend: WeekendRow[];
  /** 지난해 마지막 거래일부터 새해 첫 거래일까지. */
  opening: { last: string; first: string; rest: string; days: number; opensAt: string | null; closesAt: string | null };
  /** 설·추석처럼 길게 쉬기 전에 판 주식의 돈이 들어오는 날. */
  settlement: { name: string; sold: string; paid: string } | null;
  /** 12월 말이 배당 기준일인 회사의 주식을 사야 하는 마지막 날. */
  dividend: { year: number; buyBy: string; exDate: string };
}
export function krClosurePage(now: number): KrClosurePage {
  const year = pickYear('KR', now), today = kstDate(now).key;
  const last = previousTradingDay('KR', `${year}-01-01`);
  let first = `${year}-01-01`;
  while (isClosed('KR', first)) first = addDays(first, 1);
  const hours = KR_SPECIAL_HOURS[first], time = (minutes: number) => spokenClock({ hour: Math.floor(minutes / 60), minute: minutes % 60 });
  // 아직 지나지 않은 연휴 가운데 가장 긴 것.
  const long = longBreaks('KR', year).filter(item => item.from > today && item.from.startsWith(`${year}-`)).sort((a, b) => b.days - a.days)[0];
  const sold = long && previousTradingDay('KR', long.from);
  const lastOf = (y: number) => previousTradingDay('KR', `${y + 1}-01-01`), buyBy = (y: number) => previousTradingDay('KR', previousTradingDay('KR', lastOf(y)));
  const dividendYear = buyBy(year - 1) >= today ? year - 1 : year;
  return {
    year, rows: closureRows('KR', year, now), weekend: weekendRows(year),
    opening: {
      last: longDay(dayOf(last)), first: longDay(dayOf(first)), rest: dayRange(addDays(last, 1), addDays(first, -1)), days: daysBetween(last, first) - 1,
      opensAt: hours ? time(hours.open) : null, closesAt: hours ? time(hours.close) : null,
    },
    settlement: long && sold ? { name: long.label, sold: longDay(dayOf(sold)), paid: longDay(dayOf(addTradingDays('KR', sold, 2))) } : null,
    dividend: { year: dividendYear, buyBy: longDay(dayOf(buyBy(dividendYear))), exDate: longDay(dayOf(previousTradingDay('KR', lastOf(dividendYear)))) },
  };
}

export interface UsClosurePage { year: number; rows: ClosureRow[]; early: { day: string; closes: string; at: string }[] }
export function usClosurePage(now: number): UsClosurePage {
  const year = pickYear('US', now);
  return {
    year, rows: closureRows('US', year, now),
    early: usEarlyCloses(year).map(({ date, closesAt }) => {
      const when = kstDate(closesAt);
      return { day: shortDay(dayOf(date)), closes: `${shortDay(when)} ${spokenClock(when)}`, at: closesAt };
    }),
  };
}

/** 서머타임이 바뀌는 날과, 한국에서 정규장 시각이 처음 달라지는 밤. */
export function usSeason(now: number): { year: number; start: string; end: string; firstSummerNight: string; firstWinterNight: string } {
  const year = pickYear('US', now), { start, end } = usDaylightSaving(year);
  return { year, start: longDay(dayOf(start)), end: longDay(dayOf(end)), firstSummerNight: longDay(dayOf(addDays(start, 1))), firstWinterNight: longDay(dayOf(addDays(end, 1))) };
}
