import { usCalendarDay } from '@/config/usTradingCalendar';
import { getEasternClock, getUsTradingSession } from '@/utils/usTradingSession';

/** 'lastWeek'·'lastMonth' are fixed calendar windows (Korean calendar), not "the most recent N sessions". */
export const ASSISTANT_SESSION_REFERENCES = ['latest', 'previous', 'lastWeek', 'lastMonth'] as const;
export type AssistantSessionReference = typeof ASSISTANT_SESSION_REFERENCES[number];
export type AssistantCalendarReference = 'lastWeek' | 'lastMonth';
export const isAssistantSessionReference = (value: unknown): value is AssistantSessionReference =>
  ASSISTANT_SESSION_REFERENCES.includes(value as AssistantSessionReference);
export const isAssistantCalendarReference = (value: unknown): value is AssistantCalendarReference => value === 'lastWeek' || value === 'lastMonth';
export interface AssistantSessionSelection {
  reference: 'previous' | AssistantCalendarReference;
  /** First calendar day (inclusive) of a calendar window. A single session has none. */
  fromDay?: string;
  throughDay: string;
  description: string;
}
const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
const previousDay = (day: string) => shiftDay(day, -1);
const isKorean = (symbol: string) => /\.(KS|KQ)$/.test(symbol) || ['^KS11', '^KQ11'].includes(symbol);
const seoulDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The Korean user's "지난주" (Monday–Sunday before this week) or "지난달" (the previous calendar month).
 * The days are Korean calendar days. A US session counts when its New York trading date falls inside. */
export function assistantCalendarWindow(reference: AssistantCalendarReference, now = Date.now()) {
  const today = seoulDay(now);
  if (reference === 'lastWeek') {
    const monday = shiftDay(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
    return { fromDay: shiftDay(monday, -7), throughDay: shiftDay(monday, -1) };
  }
  const [year, month] = today.split('-').map(Number);
  return { fromDay: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10), throughDay: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10) };
}

/** Korean users call the last completed US overnight session "어제 미장".
 * Keep that interpretation explicit; never include a newly opened US session.
 * For Korean shares, yesterday excludes today's session even after its close.
 */
export function assistantSessionSelection(symbol: string, reference: AssistantSessionReference = 'latest', now = Date.now()): AssistantSessionSelection | undefined {
  if (isAssistantCalendarReference(reference)) {
    const { fromDay, throughDay } = assistantCalendarWindow(reference, now);
    const name = reference === 'lastWeek' ? '지난주(월요일~일요일)' : '지난달(1일~말일)';
    return { reference, fromDay, throughDay, description: `한국 날짜 기준 ${name}에 열린 ${isKorean(symbol) ? '' : '미국 '}정규장. 그 전 마지막 종가와 기간 안 마지막 종가를 비교` };
  }
  if (reference !== 'previous') return undefined;
  if (isKorean(symbol)) {
    return { reference, throughDay: previousDay(seoulDay(now)), description: '한국 시간으로 오늘 이전의 최근 거래일' };
  }
  const clock = getEasternClock(new Date(now));
  const session = getUsTradingSession(new Date(now));
  let day = session.phase === 'post' ? clock.key : previousDay(clock.key);
  for (let count = 0; count < 10; count++, day = previousDay(day)) {
    const calendar = usCalendarDay(day);
    if (!calendar.known) return undefined;
    if (![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) && !calendar.holiday) {
      return { reference, throughDay: day, description: '최근 마감한 미국 정규장' };
    }
  }
  return undefined;
}
