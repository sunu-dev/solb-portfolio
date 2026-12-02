import { afterEach, describe, expect, it, vi } from 'vitest';
import { KR_HOLIDAY_YEARS, MARKET_HOLIDAYS, getUpcomingHolidaysForMarket, isTodayHoliday } from '@/config/marketHolidays';
import { usCalendarDay } from '@/config/usTradingCalendar';

afterEach(() => vi.useRealTimers());

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const isWeekday = (date: string) => weekday(date) !== 0 && weekday(date) !== 6;
const krDates = (year: number) => MARKET_HOLIDAYS
  .filter(h => h.market !== 'US' && h.date.startsWith(`${year}-`)).map(h => h.date);

describe('market holiday list', () => {
  it('lists each closed date once per market, counting dates shared by both markets', () => {
    for (const market of ['KR', 'US'] as const) {
      const dates = MARKET_HOLIDAYS.filter(h => h.market === market || h.market === 'BOTH').map(h => h.date);
      expect(new Set(dates).size, market).toBe(dates.length);
    }
  });

  it('closes the Korean market on the 2027 weekdays from the official 월력요항', () => {
    // 우주항공청 「2027년 월력요항」(2026-06-29): 설날 2/7(일)·연휴 2/6~8, 대체공휴일 2/9·5/3·7/19·8/16·10/4·10/11·12/27,
    // 부처님오신날 5/13, 추석 9/14~16, 노동절·제헌절은 2026년부터 관공서 공휴일. 12/31은 연말 휴장.
    expect(krDates(2027).filter(isWeekday)).toEqual([
      '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-03', '2027-05-05', '2027-05-13',
      '2027-07-19', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11',
      '2027-12-27', '2027-12-31',
    ]);
  });

  it('puts every substitute holiday on a weekday and covers each listed year from New Year to the year-end close', () => {
    for (const h of MARKET_HOLIDAYS.filter(h => h.label.endsWith('대체'))) expect(isWeekday(h.date), `${h.date} ${h.label}`).toBe(true);
    for (const year of KR_HOLIDAY_YEARS) {
      const rows = MARKET_HOLIDAYS.filter(h => h.market !== 'US' && h.date.startsWith(`${year}-`));
      expect(rows.some(h => h.date === `${year}-01-01`), `${year} 신정`).toBe(true);
      expect(rows.some(h => h.label === '연말 휴장'), `${year} 연말`).toBe(true);
    }
  });

  it('keeps the 2027 US closures identical to the NYSE calendar used for the session clock', () => {
    const nyse: string[] = [];
    for (let t = Date.UTC(2027, 0, 1); t <= Date.UTC(2027, 11, 31); t += 86400000) {
      const key = new Date(t).toISOString().slice(0, 10);
      if (usCalendarDay(key).holiday) nyse.push(key);
    }
    const listed = MARKET_HOLIDAYS.filter(h => h.market !== 'KR' && h.date.startsWith('2027-')).map(h => h.date).sort();
    expect(listed).toEqual(nyse);
  });

  it('shows Christmas once in the Korean market popover and reaches into the next year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T09:00:00+09:00'));
    const upcoming = getUpcomingHolidaysForMarket('KR', 30);
    expect(upcoming.filter(h => h.date === '2026-12-25')).toHaveLength(1);
    expect(upcoming.map(h => h.date)).toEqual(['2026-12-25', '2026-12-31', '2027-01-01']);
    expect(getUpcomingHolidaysForMarket('US', 30).map(h => h.date)).toEqual(['2026-12-25', '2027-01-01']);
  });

  it('skips the weekend days of the 2027 Lunar New Year and shows the weekday closures', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-02-01T09:00:00+09:00'));
    expect(getUpcomingHolidaysForMarket('KR', 10).map(h => `${h.date} ${h.label}`)).toEqual(['2027-02-08 설날 연휴', '2027-02-09 설날 대체']);
  });

  it('marks a 2027 substitute holiday as today in Korea only', () => {
    const now = new Date('2027-05-03T10:00:00+09:00');
    expect(isTodayHoliday('KR', now)?.label).toBe('노동절 대체');
    expect(isTodayHoliday('US', now)).toBeNull();
  });
});
