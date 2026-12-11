/**
 * 종목 상세의 "다음 실적 발표" — 순수 함수만 둔다(서버·클라이언트 공용).
 *
 * 공급자(Finnhub 실적 일정)는 날짜와 장 전·장 후 구분만 주고 정확한 시각은 주지 않는다.
 * 그래서 시각은 "06:00 이후"·"23:30 전"처럼 경계로만 말하고, 구분이 없으면 미국 날짜만 보여준다.
 * 발표 전후 가격이 크게 움직일 수 있다는 사실만 서술하며 방향은 말하지 않는다(§6).
 */

export type EarningsSession = 'bmo' | 'amc' | 'unknown';

export interface StockEarningsEntry {
  /** 미국 동부 날짜(YYYY-MM-DD) — 공급자가 준 그대로. */
  date: string;
  session: EarningsSession;
  /** 장 후는 16:00, 그 밖에는 09:30(미국 동부) 시각의 ISO. 경계 시각이지 발표 시각이 아니다. */
  at: string;
  /** 공급자가 실제 주당순이익을 이미 보냈는지. */
  reported: boolean;
}

export interface StockEarningsPayload {
  symbol: string;
  events: StockEarningsEntry[];
  checkedAt: string;
}

export const EARNINGS_SOURCE_URL = 'https://finnhub.io/calendar';
/** 지난 발표를 "최근 실적 발표"로 보여줄 최대 기간. 분기 하나(약 90일)를 조금 넘긴다. */
const LATEST_WINDOW_MS = 120 * 86400000;
const HOUR = 3600000;

/**
 * 발표가 지났다고 볼 시각. 장 전 발표는 장 시작(at) 전에 나오고, 장 후 발표는 마감 직후에 나온다.
 * 구분이 없으면 미국 애프터마켓이 끝나는 20:00(동부)까지 기다린다.
 */
export function earningsPassedAt(event: Pick<StockEarningsEntry, 'at' | 'session'>): number {
  const at = Date.parse(event.at);
  return at + (event.session === 'amc' ? 2 * HOUR : event.session === 'unknown' ? 10.5 * HOUR : 0);
}

export function isEarningsPassed(event: StockEarningsEntry, now: number): boolean {
  return event.reported || now >= earningsPassedAt(event);
}

export type EarningsDisplay = { kind: 'next' | 'latest'; event: StockEarningsEntry };

/** 다가오는 발표가 있으면 가장 가까운 것, 없으면 최근 120일 안에 지난 발표. 둘 다 없으면 null(빈 카드 금지). */
export function selectEarningsDisplay(events: readonly StockEarningsEntry[], now: number): EarningsDisplay | null {
  const valid = events.filter(event => /^\d{4}-\d{2}-\d{2}$/.test(event.date) && Number.isFinite(Date.parse(event.at)));
  const sorted = [...valid].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const next = sorted.find(event => !isEarningsPassed(event, now));
  if (next) return { kind: 'next', event: next };
  const latest = sorted.filter(event => isEarningsPassed(event, now) && now - Date.parse(event.at) <= LATEST_WINDOW_MS).at(-1);
  return latest ? { kind: 'latest', event: latest } : null;
}

const kstParts = (ms: number) => {
  const kst = new Date(ms + 9 * HOUR);
  return { month: kst.getUTCMonth() + 1, day: kst.getUTCDate(), dayKey: Math.floor((ms + 9 * HOUR) / 86400000),
    time: `${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}` };
};
const usDateLabel = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

export interface EarningsCopy {
  headline: string;
  timing: string;
  meaning: string;
}

/** 한국 시간을 먼저, 미국 날짜를 보조로. 정확한 시각을 모르면 시각을 만들지 않는다. */
export function describeEarnings(display: EarningsDisplay, now: number): EarningsCopy {
  const { event, kind } = display;
  const at = Date.parse(event.at);
  const kst = kstParts(at);
  const known = event.session !== 'unknown';
  const ahead = kst.dayKey - kstParts(now).dayKey;
  const relative = kind === 'next' && known ? (ahead === 0 ? '(오늘)' : ahead === 1 ? '(내일)' : '') : '';
  const date = known ? `${kst.month}월 ${kst.day}일${relative}` : `${usDateLabel(event.date)}(미국 날짜)`;
  const usDay = `미국 ${usDateLabel(event.date)}`;
  const timing = event.session === 'amc'
    ? `한국 시간 ${kst.month}월 ${kst.day}일 ${kst.time} 이후 · ${usDay} 장 마감 뒤`
    : event.session === 'bmo'
      ? `한국 시간 ${kst.month}월 ${kst.day}일 ${kst.time} 전 · ${usDay} 장 시작 전`
      : '발표 시각은 아직 확인되지 않았어요. 미국 장 마감 뒤라면 한국 시간으로는 다음 날 아침이에요.';
  const definition = '실적 발표는 회사가 지난 분기에 얼마나 팔고 얼마나 벌었는지 알리는 날이에요.';
  if (kind === 'next') {
    return {
      headline: `다음 실적 발표 · ${date}`,
      timing,
      meaning: `${definition} 발표 전후에는 주가가 평소보다 크게 움직일 수 있어요.`,
    };
  }
  return {
    headline: `최근 실적 발표 · ${date}`,
    timing: `${usDay}${event.session === 'amc' ? ' 장 마감 뒤' : event.session === 'bmo' ? ' 장 시작 전' : ''} 발표 · 다음 발표일은 아직 확인되지 않았어요.`,
    meaning: `${definition} 발표한 숫자는 회사의 실적 자료와 공시에서 확인할 수 있어요.`,
  };
}
