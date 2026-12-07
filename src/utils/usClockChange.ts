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

/** 정규거래소 주간거래 시작 안내 (2026-12-07부터 2주). 정규장 시간 변경 안내와 같은 자리에 보인다. */
export function getUsOvernightNotice(now: Date) {
  const at = now.getTime();
  if (!Number.isFinite(at) || at < US_OVERNIGHT_SESSION_START || at >= US_OVERNIGHT_SESSION_START + 14 * DAY) return null;
  const shift = easternToKstMinutes(now);
  const dayStart = koreanClock(1200 + shift), exchangeStart = koreanClock(1260 + shift), dayEnd = koreanClock(1680 + shift);
  return {
    id: 'us-overnight-2026-12',
    status: 'applied' as const,
    firstOpen: US_OVERNIGHT_SESSION_START,
    title: '미국 정규거래소가 주간거래 시간에도 열려요',
    message: `한국 낮(보통 ${dayStart}~${dayEnd})의 미국 주식 주간거래는 그동안 대체거래소에서만 이뤄졌어요. 12월 7일부터는 ${exchangeStart}부터 나스닥 등 정규거래소에서도 거래할 수 있어요.`,
    hours: `주간거래: ${dayStart} ~ ${dayEnd} · ${exchangeStart}부터 정규거래소도 · 정규장 시간은 그대로예요`,
    explanation: `대체거래소는 정규거래소 밖에서 주문을 맞춰 주는 별도 거래 시장이에요. 이번에 나스닥 등 미국 정규거래소가 평일 하루 23시간 거래를 시작하면서, 낮 시간에도 정규거래소의 호가와 거래량이 함께 보이게 됐어요. 예를 들어 한국 시간 점심때 미국 기업 소식이 나오면, 이제 대체거래소뿐 아니라 정규거래소에서도 사고팔 수 있어요. ${dayStart}~${exchangeStart}에는 지금처럼 대체거래소만 열려요.`,
    why: '무엇이 달라졌나요?',
    footnote: '낮 시간은 거래가 적어 가격이 크게 움직이거나 주문이 원하는 가격에 다 체결되지 않을 수 있어요. 주간거래 시간과 주문 방식은 증권사마다 달라서, 이용하는 증권사 안내를 함께 확인해 주세요.',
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
