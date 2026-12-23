import { MARKET_HOLIDAYS } from '@/config/marketHolidays';

/** 전일 종가를 고를 때 읽는 야후 일봉 응답의 일부. */
export interface YahooDailyBars {
  meta?: { symbol?: string; previousClose?: number; regularMarketTime?: number; gmtoffset?: number; exchangeTimezoneName?: string };
  timestamp?: Array<number | null>;
  indicators?: { quote?: Array<{ close?: Array<number | null> }> };
}

const DAY = 86400;
const price = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** 1970-01-01부터 센 날짜 번호 사이(양 끝 제외)에 휴장일이 아닌 평일이 있는가. 있으면 일봉이 빠진 것이다. */
function skipsTradingDay(from: number, to: number, timezone: string | undefined): boolean {
  const market = timezone === 'Asia/Seoul' ? 'KR' : timezone?.startsWith('America/') ? 'US' : null;
  for (let day = from + 1; day < to; day++) {
    const weekday = (day + 4) % 7;
    if (weekday === 0 || weekday === 6) continue;
    const date = new Date(day * DAY * 1000).toISOString().slice(0, 10);
    if (!market || !MARKET_HOLIDAYS.some(holiday => holiday.date === date && (holiday.market === market || holiday.market === 'BOTH'))) return true;
  }
  return false;
}

/**
 * 시세가 찍힌 거래일 바로 앞 거래일의 일봉 자리. 그 날의 봉이 응답에 없으면 null.
 * 마지막 봉이 늘 이번 거래일인 것은 아니다. 2026-12-23 밤에는 12/22 봉이 빠진 채로 와서
 * 이틀 전 종가와 비교한 S&P 500 +0.23%가 나갔다(실제 -0.42%).
 */
export function previousSessionBar(result: YahooDailyBars): number | null {
  const length = result.indicators?.quote?.[0]?.close?.length ?? 0;
  const { regularMarketTime: time, gmtoffset: offset, exchangeTimezoneName: timezone } = result.meta ?? {};
  const stamps = result.timestamp;
  // 날짜를 알 수 없는 응답은 마지막 봉을 이번 거래일로 본다.
  if (!finite(time) || time <= 0 || !finite(offset) || !stamps || stamps.length !== length) return length >= 2 ? length - 2 : null;
  const dayOf = (seconds: number) => Math.floor((seconds + offset) / DAY);
  const session = dayOf(time);
  const dayAt = (index: number) => finite(stamps[index]) ? dayOf(stamps[index]) : null;
  let last = length - 1;
  while (last >= 0 && (dayAt(last) === null || dayAt(last)! > session)) last--;
  const index = last >= 0 && dayAt(last) === session ? last - 1 : last;
  const day = index >= 0 ? dayAt(index) : null;
  return day === null || skipsTradingDay(day, session, timezone) ? null : index;
}

/** range=5d의 chartPreviousClose는 조회 시작 전 종가다. 전일 대비 계산에 쓰면 안 된다. */
export function yahooPreviousClose(result: YahooDailyBars): number | null {
  if (price(result.meta?.previousClose)) return result.meta.previousClose;
  // 환율 일봉은 하루씩 밀려 있다(12/22 일봉 1,331.51이 12/21의 마지막 값). 응답이 밝힌 전일 종가만 쓴다.
  if (result.meta?.symbol?.endsWith('=X')) return null;
  const index = previousSessionBar(result);
  const candidate = index === null ? null : result.indicators?.quote?.[0]?.close?.[index];
  return price(candidate) ? candidate : null;
}
