/**
 * 알림 사용자 설정 (Settings → 알림 토글)
 *
 * 정책 SSOT: docs/NOTIFICATION_POLICY.md §5
 *
 * - 카테고리별 ON/OFF (price/indicator/market/portfolio/celebrate/digest)
 * - 무음 시간대 (KST 22:00 ~ 07:00)
 *
 * 저장: 로그인 사용자는 계정(`notification_preferences`)이 기준이고 localStorage는 이 기기의 사본이다.
 * 서버 푸시 크론이 계정 값을 읽어 꺼진 종류와 무음 시간대를 거른다(2026-12-01 재감사 #3).
 * 비로그인 사용자는 localStorage에만 저장한다.
 *
 * 이 파일의 순수 함수(normalizeAlertPrefs·isQuietHourKst·isAlertCategoryAllowed)는 서버 크론도 쓴다.
 */

import type { AlertCategory } from '@/config/alertPolicy';

const STORAGE_KEY = 'solb_alert_prefs';

export interface AlertPrefs {
  categories: Record<AlertCategory, boolean>;
  /** KST 22:00 ~ 07:00 동안 토스트·푸시 무음 */
  quietHours: boolean;
}

/** 이 기기 사본. owner가 있으면 그 계정의 값이고, 없으면 비로그인(또는 서버 저장 이전) 값이다. */
interface StoredAlertPrefs extends AlertPrefs {
  owner?: string;
}

export const ALERT_CATEGORIES: readonly AlertCategory[] = ['price', 'portfolio', 'market', 'indicator', 'celebrate', 'digest'];

/**
 * 디폴트 — 모두 ON (사용자 발견성 우선).
 * 시끄러우면 사용자가 명시 OFF.
 */
export const DEFAULT_ALERT_PREFS: AlertPrefs = {
  categories: {
    price: true,
    portfolio: true,
    market: true,
    indicator: true,
    celebrate: true,
    digest: true,
  },
  quietHours: false,
};

/** 저장값·서버 행을 검증해 합친다. 모르는 키와 불리언이 아닌 값은 버리고 기본값을 쓴다. */
export function normalizeAlertPrefs(raw: unknown): AlertPrefs {
  const value = raw && typeof raw === 'object' ? raw as { categories?: unknown; quietHours?: unknown } : {};
  const source = value.categories && typeof value.categories === 'object' && !Array.isArray(value.categories)
    ? value.categories as Record<string, unknown> : {};
  const categories = { ...DEFAULT_ALERT_PREFS.categories };
  for (const category of ALERT_CATEGORIES) {
    if (typeof source[category] === 'boolean') categories[category] = source[category] as boolean;
  }
  return {
    categories,
    quietHours: typeof value.quietHours === 'boolean' ? value.quietHours : DEFAULT_ALERT_PREFS.quietHours,
  };
}

export function isDefaultAlertPrefs(prefs: AlertPrefs): boolean {
  return prefs.quietHours === DEFAULT_ALERT_PREFS.quietHours
    && ALERT_CATEGORIES.every(category => prefs.categories[category] === DEFAULT_ALERT_PREFS.categories[category]);
}

function readStored(): StoredAlertPrefs | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { owner?: unknown };
    return { ...normalizeAlertPrefs(parsed), ...(typeof parsed?.owner === 'string' ? { owner: parsed.owner } : {}) };
  } catch {
    return null;
  }
}

function writeStored(prefs: AlertPrefs, owner?: string) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const stored: StoredAlertPrefs = { categories: prefs.categories, quietHours: prefs.quietHours, ...(owner ? { owner } : {}) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    // 다른 탭/컴포넌트에서 변경 감지
    window.dispatchEvent(new CustomEvent('solb-alert-prefs-changed'));
  } catch { /* silent */ }
}

export function getAlertPrefs(): AlertPrefs {
  const stored = readStored();
  return stored ? { categories: stored.categories, quietHours: stored.quietHours } : DEFAULT_ALERT_PREFS;
}

/** 이 기기 사본의 주인. 없으면 undefined(비로그인 또는 서버 저장 이전 값). */
export function getAlertPrefsOwner(): string | undefined {
  return readStored()?.owner;
}

/**
 * 이 기기 사본만 바꾼다. 로그인 사용자는 먼저 계정 저장에 성공한 뒤 owner와 함께 호출한다.
 * owner를 넘기지 않으면 기존 owner를 유지한다.
 */
export function setAlertPrefs(prefs: Partial<AlertPrefs>, owner?: string) {
  const current = readStored();
  const base = current ? { categories: current.categories, quietHours: current.quietHours } : DEFAULT_ALERT_PREFS;
  const merged: AlertPrefs = {
    categories: { ...base.categories, ...(prefs.categories || {}) },
    quietHours: prefs.quietHours ?? base.quietHours,
  };
  writeStored(merged, owner ?? current?.owner);
}

/** 특정 카테고리가 사용자에 의해 활성화됐는지 */
export function isCategoryEnabled(category: AlertCategory): boolean {
  return getAlertPrefs().categories[category] ?? true;
}

/** KST 22:00 ~ 07:00인지. 서버 크론과 화면이 같은 기준을 쓴다. */
export function isQuietHourKst(now: Date = new Date()): boolean {
  const kstHour = new Date(now.getTime() + 9 * 3600_000).getUTCHours();
  return kstHour >= 22 || kstHour < 7;
}

/** 현재 무음 시간대인지 (KST 22:00 ~ 07:00) */
export function isQuietHours(): boolean {
  if (!getAlertPrefs().quietHours) return false;
  return isQuietHourKst();
}

/** 이 설정으로 지금 이 종류의 알림을 내보내도 되는지. 서버 크론용 순수 함수. */
export function isAlertCategoryAllowed(prefs: AlertPrefs, category: AlertCategory, now: Date = new Date()): boolean {
  if (prefs.categories[category] === false) return false;
  if (prefs.quietHours && isQuietHourKst(now)) return false;
  return true;
}

/**
 * 알림이 사용자 설정에 의해 노출 가능한지 통합 체크.
 * 토스트·푸시 라우터에서 호출. 사이드바는 별도 (학습 억제만 적용).
 */
export function isAlertAllowedByPrefs(category: AlertCategory): boolean {
  if (!isCategoryEnabled(category)) return false;
  if (isQuietHours()) return false;
  return true;
}

export const CATEGORY_LABELS: Record<AlertCategory, { label: string; desc: string; emoji: string }> = {
  price:     { label: '가격 도달',   desc: '목표가·손절가·관심가 도달',         emoji: '🎯' },
  portfolio: { label: '포트폴리오',  desc: '평단 하회·전체 -10% 손실',         emoji: '📊' },
  market:    { label: '시장 변동',   desc: '일간 ±5% 급등락·이례적 변동',       emoji: '📈' },
  indicator: { label: '기술 지표',   desc: 'RSI·MACD·볼린저·52주·이동평균',     emoji: '🔍' },
  celebrate: { label: '달성·배지',   desc: '목표 달성·연속 출석',                 emoji: '🎉' },
  digest:    { label: '정기 알림',   desc: '모닝브리프·월말 D-3 리마인더',        emoji: '📬' },
};
