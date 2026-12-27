import { krSessionMinutes } from '@/config/marketHolidays';
import { usCalendarDay } from '@/config/usTradingCalendar';
import { latestSessionDate } from '@/utils/marketRelativeMove';
import type { WatchEvent } from './marketWatch';

/** 그 거래일(`date`)의 정규장이 끝난 뒤의 시각인가. 일찍 끝나는 날(미국 12월 24일 13시)은 그날의 마감 시각으로 본다. */
export function afterClose(at: string, market: 'kr' | 'us', date: string): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: market === 'us' ? 'America/New_York' : 'Asia/Seoul',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value);
  return part('hour') * 60 + part('minute') >= (market === 'us' ? usCalendarDay(date).closeMinute : krSessionMinutes(date).close);
}

/**
 * 야후가 지수의 전날 종가를 빠뜨린 날(코스닥 2026-12-08·12-23·12-24)에 대신 쓰는, 우리가 적어 둔 값.
 * 바로 앞 거래일이 끝난 뒤에 본 값만 쓴다. 같은 거래일에 이미 전날 종가를 알았으면 그 값을 쓴다. 아니면 모르는 채로 둔다.
 * 마감 뒤의 야후 값은 공식 종가와 같았다(12/24 코스피 5,246.43·코스닥 737.23).
 */
export function recordedPreviousClose(row: Pick<WatchEvent, 'market' | 'asOf' | 'measure'> | undefined, session: string): number | null {
  if (!row?.measure || row.market === 'global') return null;
  const { date, price, previousClose } = row.measure;
  if (date === session) return previousClose ?? null;
  // 그날 장이 열리기 전에 가장 최근에 열렸던 장이 바로 앞 거래일이다.
  const before = row.market === 'us' ? latestSessionDate('US', new Date(`${session}T12:00:00Z`))
    : latestSessionDate('KR', new Date(`${session}T00:00:00+09:00`));
  return date === before && afterClose(row.asOf, row.market, date) ? price ?? null : null;
}
