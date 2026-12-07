import { usCalendarDay } from '@/config/usTradingCalendar';
import { getEasternClock, getUsTradingSession } from './usTradingSession';
import { easternToKstMinutes, US_OVERNIGHT_SESSION_START } from './marketStatus';

const DAY = 86400000;
const sunday = (year: number, month: number, occurrence: number) => 1 + (7 - new Date(Date.UTC(year, month, 1)).getUTCDay()) % 7 + (occurrence - 1) * 7;
function easternOffset(at: number) {
  const clock = getEasternClock(new Date(at));
  return (clock.day.getTime() + clock.minutes * 60000 - Math.floor(at / 60000) * 60000) / 60000;
}
function koreanTime(minutes: number) {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return `${h < 12 ? '오전' : h < 18 ? '오후' : '밤'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
}

/** NIST clock rules, checked against the runtime's New York timezone data.
 * Only announce a first trading session covered by the published NYSE calendar.
 */
export function getUsClockChangeNotice(now: Date) {
  const at = now.getTime(), year = now.getUTCFullYear();
  if (!Number.isFinite(at) || !usCalendarDay(`${year}-01-01`).known) return null;
  const transitions = [
    { at: Date.UTC(year, 2, sunday(year, 2, 2), 7), later: false },
    { at: Date.UTC(year, 10, sunday(year, 10, 1), 6), later: true },
  ];
  for (const change of transitions) {
    if (at < change.at - 7 * DAY || at >= change.at + 9 * DAY) continue;
    const before = easternOffset(change.at - 60000), after = easternOffset(change.at + 60000);
    if (after - before !== (change.later ? -60 : 60)) continue;
    const firstOpen = getUsTradingSession(new Date(change.at)).nextOpen;
    if (firstOpen === null || at >= firstOpen + 7 * DAY) continue;
    const upcoming = at < firstOpen;
    const opening = koreanTime(570 - after + 540), closing = koreanTime(960 - after + 540);
    const oldOpening = koreanTime(570 - before + 540);
    const first = new Date(firstOpen + 9 * 3600000);
    return {
      id: `us-clock-${year}-${change.later ? 'end' : 'start'}`,
      status: upcoming ? 'upcoming' as const : 'applied' as const,
      firstOpen,
      title: `미국 정규장 시간이 한 시간 ${change.later ? upcoming ? '늦어져요' : '늦어졌어요' : upcoming ? '빨라져요' : '빨라졌어요'}`,
      message: `${first.getUTCMonth() + 1}월 ${first.getUTCDate()}일 거래일부터 한국 시간 ${oldOpening}이던 개장 시각이 ${opening}으로 ${upcoming ? '바뀌어요' : '바뀌었어요'}.`,
      hours: `정규장: ${opening} ~ 다음 날 ${closing}`,
      explanation: `서머타임은 여름철에 시계를 한 시간 앞당기는 제도예요. 미국에서 서머타임이 ${change.later ? '끝나' : '시작되'}면 한국과 미국의 시차가 바뀌어, 한국에서 보는 거래 시간도 달라져요.`,
    };
  }
  return null;
}

const koreanClock = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
};

/** 나스닥 23시간 거래 시작 안내 (2026-12-07부터 2주). 정규장 시간 변경 안내와 같은 자리에 보인다. */
export function getUsOvernightNotice(now: Date) {
  const at = now.getTime();
  if (!Number.isFinite(at) || at < US_OVERNIGHT_SESSION_START || at >= US_OVERNIGHT_SESSION_START + 14 * DAY) return null;
  const shift = easternToKstMinutes(now);
  const opens = koreanClock(1260 + shift), closes = koreanClock(1680 + shift);
  return {
    id: 'us-overnight-2026-12',
    status: 'applied' as const,
    firstOpen: US_OVERNIGHT_SESSION_START,
    title: '미국 주식 23시간 거래가 시작됐어요',
    message: `12월 7일부터 한국 시간 낮 ${opens}~${closes}에도 나스닥에서 미국 주식을 거래할 수 있어요.`,
    hours: `주간거래: ${opens} ~ ${closes} · 정규장 시간은 그대로예요`,
    explanation: '나스닥 등 미국 거래소가 평일 하루 23시간 거래를 시작했어요. 미국 동부시간 밤 9시부터 다음 날 새벽 4시까지 새 거래 시간이 생겼고, 매일 한 시간은 점검으로 쉬어요. 정규장 시간과 종가 기준은 바뀌지 않았어요.',
    why: '무엇이 달라졌나요?',
    footnote: '새로 생긴 시간대는 거래가 적어 가격이 크게 움직일 수 있어요. 증권사마다 이 시간에 거래할 수 있는 거래소와 주문 방식이 달라서, 이용하는 증권사 안내를 함께 확인해 주세요.',
    sources: [{ href: 'https://www.nasdaq.com/23-5-trading', label: '나스닥 23/5 거래 안내 (새 창)' }],
  };
}

export interface UsMarketNotice {
  id: string; status: 'upcoming' | 'applied'; firstOpen: number; title: string; message: string; hours: string; explanation: string;
  why?: string; footnote?: string; sources?: { href: string; label: string }[];
}
/** 정규장 시간 변경(서머타임)이 우선이고, 없으면 23시간 거래 안내. */
export function getUsMarketNotice(now: Date): UsMarketNotice | null {
  return getUsClockChangeNotice(now) ?? getUsOvernightNotice(now);
}
