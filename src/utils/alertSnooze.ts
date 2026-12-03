/**
 * 알림 Snooze — 일시 숨김 관리
 * - localStorage 기반, 유저 기기 로컬
 * - 기한 지나면 자동 복귀
 */

import { getEasternClock, getUsTradingSession } from '@/utils/usTradingSession';
import { usCalendarDay } from '@/config/usTradingCalendar';

const STORAGE_KEY = 'solb_alert_snoozes';

export type SnoozeDuration = '1h' | '3h' | '24h' | 'market_close';

interface SnoozeRecord {
  [alertId: string]: number; // until timestamp (ms)
}

function load(): SnoozeRecord {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SnoozeRecord;
    // 만료된 항목 정리
    const now = Date.now();
    const cleaned: SnoozeRecord = {};
    for (const [id, until] of Object.entries(parsed)) {
      if (until > now) cleaned[id] = until;
    }
    // 만료된 게 있었다면 다시 저장
    if (Object.keys(cleaned).length !== Object.keys(parsed).length) {
      saveRaw(cleaned);
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveRaw(record: SnoozeRecord) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch { /* silent */ }
}

/**
 * '장 마감까지'의 끝 시각 — 미국 정규장 실제 마감.
 *
 * NYSE 거래 달력(src/config/usTradingCalendar.ts)을 따른다. 장이 열려 있으면 오늘 마감(조기 종료일은 13:00 ET),
 * 아니면 다음 거래일의 마감이다. 주말·휴장일은 건너뛴다(2026-12-24 조기 종료 재감사 M-11a).
 * 달력 범위 밖(2029년~)에서는 평일 16:00 ET로 추정한다.
 */
export function marketCloseUntil(nowDate: Date = new Date()): number {
  const now = nowDate.getTime();
  const session = getUsTradingSession(nowDate);
  if (session.phase === 'open') return session.closeAt;
  if (session.phase !== 'unknown' && session.nextOpen !== null) {
    const closeMinute = usCalendarDay(getEasternClock(new Date(session.nextOpen)).key).closeMinute;
    return session.nextOpen + (closeMinute - 570) * 60000;
  }
  // 달력 밖: 평일 16:00 ET (예전 계산). 이미 지났으면 다음 평일.
  const { day, minutes } = getEasternClock(nowDate);
  const dow = day.getUTCDay();
  const CLOSE_MIN = 16 * 60;
  let daysAhead = 0;
  if (minutes >= CLOSE_MIN) daysAhead = dow === 5 ? 3 : dow === 6 ? 2 : 1;
  else if (dow === 0) daysAhead = 1;
  else if (dow === 6) daysAhead = 2;
  const minsUntil = daysAhead === 0 ? CLOSE_MIN - minutes : (24 * 60 - minutes) + (daysAhead - 1) * 24 * 60 + CLOSE_MIN;
  return now + minsUntil * 60 * 1000;
}

/** Duration → until timestamp 계산 */
function computeUntil(duration: SnoozeDuration): number {
  const now = Date.now();
  switch (duration) {
    case '1h':  return now + 60 * 60 * 1000;
    case '3h':  return now + 3 * 60 * 60 * 1000;
    case '24h': return now + 24 * 60 * 60 * 1000;
    case 'market_close': return marketCloseUntil(new Date(now));
  }
}

/**
 * 알림을 기간 동안 snooze
 */
export function snoozeAlert(alertId: string, duration: SnoozeDuration) {
  const record = load();
  record[alertId] = computeUntil(duration);
  saveRaw(record);
}

/**
 * 특정 알림이 현재 snooze 중인지
 */
export function isAlertSnoozed(alertId: string): boolean {
  const record = load();
  const until = record[alertId];
  return typeof until === 'number' && until > Date.now();
}

/**
 * Snooze 해제
 */
export function unsnoozeAlert(alertId: string) {
  const record = load();
  if (record[alertId]) {
    delete record[alertId];
    saveRaw(record);
  }
}

/**
 * 전체 snooze 초기화
 */
export function clearAllSnoozes() {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* silent */ }
}

/**
 * Duration 라벨 (UI용)
 */
export function getSnoozeLabel(duration: SnoozeDuration): string {
  switch (duration) {
    case '1h':           return '1시간';
    case '3h':           return '3시간';
    case '24h':          return '24시간';
    case 'market_close': return '장 마감까지';
  }
}
