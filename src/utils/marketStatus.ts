import { formatKstMoment, getKrMarketLabel } from '@/utils/krMarketLabel';
import { getEasternClock, getUsTradingSession } from '@/utils/usTradingSession';
import { getMarketLabel, getMarketStatus as getUsStatus } from '@/utils/marketHours';
import { usCalendarDay } from '@/config/usTradingCalendar';

export interface MarketStatus {
  status: 'open' | 'preparing' | 'extended' | 'closed';
  labelSimple: string;
  color: string;
  dot: string;
  /** 지금 상태를 한 줄로 (상단 배지용). */
  statusText: string;
  /** 실제로 다음에 일어날 일 — 한국 시간. 이미 지난 시각을 넣지 않는다. */
  nextEvent: string;
}
export interface DualMarketStatus {
  kr: MarketStatus;
  us: MarketStatus;
  isWeekend: boolean;
}
export function isUSPreMarket(now: Date = new Date()): boolean {
  const session = getUsTradingSession(now);
  return session.phase === 'pre' && session.minutes >= 240;
}

/** 미국 정규장의 다음 일정을 한국 시간으로. 조기 종료일은 실제 마감 시각을 쓴다. */
export function usNextEvent(now: Date): string {
  const session = getUsTradingSession(now);
  if (session.phase === 'unknown') return '거래 일정 확인 필요';
  if (session.phase === 'open') {
    const early = session.closeMinute < 960 ? ' (조기 종료)' : '';
    return `${formatKstMoment(session.closeAt, now.getTime())} 정규장 마감${early} · 한국 시간`;
  }
  if (session.nextOpen === null) return '거래 일정 확인 필요';
  return `${formatKstMoment(session.nextOpen, now.getTime())} 정규장 시작 · 한국 시간`;
}

const clock = (minutes: number) => {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
};

/** 미국 동부 시각에 더하면 한국 시각이 되는 분. 서머타임 780, 그 밖에는 840. */
export function easternToKstMinutes(now: Date): number {
  const kst = (now.getUTCHours() * 60 + now.getUTCMinutes() + 540) % 1440;
  return (kst - getEasternClock(now).minutes + 1440) % 1440;
}

export interface SessionRow { label: string; time: string; note: string }

/**
 * 나스닥 23/5 거래 시작: 미국 동부시간 2026-12-06(일) 21:00 = 한국 시간 12-07(월) 11:00.
 * 근거: 나스닥 23/5 Trading 안내(nasdaq.com/23-5-trading), 2026-12-06 야후 파이낸스 보도, 국내 증권사 12-07 안내.
 */
export const US_OVERNIGHT_SESSION_START = Date.parse('2026-12-07T02:00:00Z');

/**
 * 미국 장 시간표 — 한국 시간을 먼저, 현지(미국 동부) 시간을 보조로 보여준다.
 * 다가오는(또는 진행 중인) 거래일이 조기 종료일이면 그날의 실제 마감 시각을 따로 알려준다.
 */
export function usSessionRows(now: Date): { rows: SessionRow[]; earlyClose: string | null } {
  const shift = easternToKstMinutes(now);
  const span = (from: number, to: number) => {
    const start = from + shift, end = to + shift;
    return `${clock(start)} – ${Math.floor(end / 1440) > Math.floor(start / 1440) ? '다음 날 ' : ''}${clock(end)}`;
  };
  const rows: SessionRow[] = [
    // 한국 시간 순서: 주간거래(낮) → 프리마켓(저녁) → 정규장(밤) → 애프터마켓(새벽).
    // 주간거래(데이마켓)는 대체거래소에서 원래 있었고, 2026-12-07부터 정규거래소(나스닥·NYSE Arca 등)가
    // 현지 21:00(한국 오전 11시, 서머타임 10시)부터 함께 열린다. 시작·종료 시각은 증권사마다 다르다.
    ...(now.getTime() >= US_OVERNIGHT_SESSION_START
      ? [{ label: '주간거래', time: span(1200, 1680), note: `대체거래소 · ${clock(1260 + shift)}부터 나스닥 등 정규거래소도 · 증권사별 시간 상이` }] : []),
    { label: '프리마켓', time: span(240, 570), note: '현지 04:00 – 09:30 · 증권사별 지원 상이' },
    { label: '정규장', time: span(570, 960), note: '현지 09:30 – 16:00 · 조기 종료일 제외' },
    { label: '애프터마켓', time: span(960, 1200), note: '현지 16:00 – 20:00 · 조기 종료일 제외' },
  ];
  const session = getUsTradingSession(now);
  let earlyClose: string | null = null;
  if (session.phase === 'open' && session.closeMinute < 960) {
    earlyClose = `이번 정규장은 일찍 끝나요: ${formatKstMoment(session.closeAt, now.getTime())}(한국 시간), 현지 ${clock(session.closeMinute)}`;
  } else if (session.phase !== 'open' && session.nextOpen !== null) {
    const closeMinute = usCalendarDay(getEasternClock(new Date(session.nextOpen)).key).closeMinute;
    if (closeMinute < 960) {
      const closeAt = session.nextOpen + (closeMinute - 570) * 60000;
      earlyClose = `다음 정규장은 일찍 끝나요: ${formatKstMoment(closeAt, now.getTime())}(한국 시간), 현지 ${clock(closeMinute)}`;
    }
  }
  return { rows, earlyClose };
}

/**
 * Short label for a closed market. '휴장' only on holidays and weekends; a normal weekday evening is
 * '정규장 마감' (the old '정규장 종료·휴장' read like a holiday every evening, 2026-12-09 audit).
 */
export function closedMarketLabel(statusText: string): string {
  if (/휴장|주말/.test(statusText)) return '휴장';
  if (/확인 필요/.test(statusText)) return '일정 확인 필요';
  return '정규장 마감';
}

export function getMarketStatus(now: Date = new Date()): DualMarketStatus {
  const kr = getKrMarketLabel(now);
  const us = getMarketLabel(getUsStatus(now));
  const convert = (label: { emoji: string; text: string; accent: 'live' | 'soon' | 'closed' }, nextEvent: string): MarketStatus => ({
    status: label.accent === 'live' ? 'open' : label.accent === 'soon' ? 'preparing' : 'closed',
    labelSimple: label.accent === 'live' ? '정규장 진행' : label.accent === 'soon' ? '개장 전' : closedMarketLabel(label.text),
    color: label.accent === 'live' ? '#16A34A' : label.accent === 'soon' ? '#F59E0B' : '#8B95A1',
    dot: label.emoji,
    statusText: label.text,
    nextEvent,
  });
  const kst = new Date(now.getTime() + 9 * 3600000);
  return { kr: convert(kr, kr.next), us: convert(us, usNextEvent(now)), isWeekend: [0, 6].includes(kst.getUTCDay()) };
}
