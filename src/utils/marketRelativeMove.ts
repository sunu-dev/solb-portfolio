import { KR_HOLIDAY_YEARS, MARKET_HOLIDAYS, krSessionMinutes } from '@/config/marketHolidays';
import { usCalendarDay } from '@/config/usTradingCalendar';
import { isKoreanStockSymbol } from './stockCurrency';

/**
 * 오늘 이 종목이 시장 전체와 같이 움직였는지, 따로 움직였는지 — 하루 등락률 두 개만 비교한다.
 *
 * 2026-12-02 점검: '왜 움직였나'를 AI 없이 볼 수 있는 시장 비교가 미국 18개 종목(일일 브리핑)에만 있었다.
 * 국내 종목(삼성전자 등)은 비교가 없어 하락이 시장 전체 때문인지 이 회사만의 일인지 알 수 없었다.
 * 토스는 AI가 원인을 고르지만, 이 비교는 숫자 두 개로 누구나 확인할 수 있다.
 *
 * 원인을 정하지 않는다. "비슷하게/다르게 움직였다"와 어디를 먼저 볼지만 말한다.
 * 종목 시세가 가장 최근 거래일의 것이 아니거나 거래일을 알 수 없으면 비교하지 않는다(null).
 */

export type BenchmarkKey = '코스피' | '코스닥' | 'S&P 500';
export interface MarketBenchmark { key: BenchmarkKey; label: string; market: 'KR' | 'US' }

export function marketBenchmarkFor(symbol: string): MarketBenchmark | null {
  const normalized = symbol.trim().toUpperCase();
  if (!normalized || normalized.startsWith('^')) return null;
  if (/\.KQ$/.test(normalized)) return { key: '코스닥', label: '코스닥', market: 'KR' };
  if (isKoreanStockSymbol(normalized)) return { key: '코스피', label: '코스피', market: 'KR' };
  if (/^[A-Z][A-Z0-9.-]{0,9}$/.test(normalized)) return { key: 'S&P 500', label: 'S&P 500', market: 'US' };
  return null;
}

const ZONE = { KR: 'Asia/Seoul', US: 'America/New_York' } as const;
/** 그날 정규장이 열리는 시각(분). 한국은 새해 첫 거래일에 한 시간 늦게 연다. */
const openMinute = (market: 'KR' | 'US', date: string) => market === 'KR' ? krSessionMinutes(date).open : 9 * 60 + 30;

function localParts(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

const krHolidays = new Set(MARKET_HOLIDAYS.filter(h => h.market === 'KR' || h.market === 'BOTH').map(h => h.date));

/** true/false = 거래일 여부, null = 그 해 휴장일을 확인하지 않아 모름. */
function isTradingDay(market: 'KR' | 'US', date: string): boolean | null {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  if (market === 'KR') {
    if (!KR_HOLIDAY_YEARS.has(Number(date.slice(0, 4)))) return null;
    return !krHolidays.has(date);
  }
  const day = usCalendarDay(date);
  if (!day.known) return null;
  return !day.holiday;
}

/** 지금 기준 가장 최근에 열린(또는 열려 있는) 정규장의 거래소 현지 날짜. 모르면 null. */
export function latestSessionDate(market: 'KR' | 'US', now: Date): string | null {
  const { date, minute } = localParts(now, ZONE[market]);
  let cursor = new Date(`${date}T12:00:00Z`);
  const today = isTradingDay(market, date);
  if (today === null) return null;
  if (today && minute >= openMinute(market, date)) return date;
  for (let i = 0; i < 14; i++) {
    cursor = new Date(cursor.getTime() - 86_400_000);
    const key = cursor.toISOString().slice(0, 10);
    const open = isTradingDay(market, key);
    if (open === null) return null;
    if (open) return key;
  }
  return null;
}

export type MoveReading = 'quiet' | 'together' | 'apart' | 'opposite';
export interface RelativeMove {
  benchmark: MarketBenchmark;
  stockPct: number;
  indexPct: number;
  /** 종목 − 지수, %포인트 */
  gapPp: number;
  reading: MoveReading;
}

/** 이 정도 차이까지는 "비슷하게" 본다. 하루 등락률 비교용 단순 기준이다. */
export const SIMILAR_GAP_PP = 1;
const QUIET_PCT = 0.5;

export function relativeMove(input: {
  symbol: string;
  stockPct: number | undefined;
  stockAt: Date | null | undefined;
  indexPct: number | null | undefined;
  now: Date;
}): RelativeMove | null {
  const benchmark = marketBenchmarkFor(input.symbol);
  const { stockPct, indexPct, stockAt } = input;
  if (!benchmark || typeof stockPct !== 'number' || !Number.isFinite(stockPct)
    || typeof indexPct !== 'number' || !Number.isFinite(indexPct) || !stockAt || !Number.isFinite(stockAt.getTime())) return null;
  const session = latestSessionDate(benchmark.market, input.now);
  if (!session || localParts(stockAt, ZONE[benchmark.market]).date !== session) return null;
  const gapPp = stockPct - indexPct;
  const reading: MoveReading = Math.abs(stockPct) < QUIET_PCT && Math.abs(indexPct) < QUIET_PCT ? 'quiet'
    : Math.sign(stockPct) !== Math.sign(indexPct) && Math.abs(stockPct) >= 0.3 && Math.abs(indexPct) >= 0.3 ? 'opposite'
      : Math.abs(gapPp) < SIMILAR_GAP_PP ? 'together' : 'apart';
  return { benchmark, stockPct, indexPct, gapPp, reading };
}

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;

export function relativeMoveCopy(move: RelativeMove, name: string): { figures: string; reading: string } {
  const figures = `${name} ${signed(move.stockPct)} · ${move.benchmark.label} ${signed(move.indexPct)}`;
  const gap = Math.abs(move.gapPp).toFixed(1).replace(/\.0$/, '');
  const look = '이 회사만의 소식이 있었는지 아래 기사와 공시에서 확인해보세요.';
  const reading = move.reading === 'quiet'
    ? `${name}도 시장 전체도 크게 움직이지 않았어요.`
    : move.reading === 'together'
      ? '시장 전체와 비슷하게 움직였어요. 이럴 때는 이 회사만의 소식보다 시장 전체의 흐름을 먼저 살펴보세요.'
      : move.reading === 'opposite'
        ? `시장과 반대 방향으로 움직였어요. ${look}`
        : `${move.benchmark.label}보다 등락률이 ${gap}%포인트 ${move.gapPp > 0 ? '높았어요' : '낮았어요'}. ${look}`;
  return { figures, reading };
}
