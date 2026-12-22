import type { UsageEvent } from './usageMetrics';

/**
 * 기록기(useUsageTelemetry)가 켜지기 전에 생긴 단계 — 예: ?signup=1로 들어와 로그인 창이 먼저 열린 경우 —
 * 를 2분까지 모아 두었다가 기록기가 켜질 때 넘긴다(2026-12-22). 켜져 있을 때는 쌓지 않는다.
 */
let recorders = 0;
let early: { event: UsageEvent; at: number }[] = [];

/** Deliberately carries no ticker, URL, search text, holdings or explanation text. */
export function usageEvent(event: UsageEvent) {
  if (typeof window === 'undefined') return;
  if (!recorders) early = [...early.filter(item => item.at > Date.now() - 120000), { event, at: Date.now() }].slice(-20);
  window.dispatchEvent(new CustomEvent('joobi-usage', { detail: event }));
}

export function attachUsageRecorder(): { early: { event: UsageEvent; at: number }[]; detach: () => void } {
  recorders += 1;
  const taken = early.filter(item => item.at > Date.now() - 120000);
  early = [];
  let attached = true;
  return { early: taken, detach: () => { if (attached) { attached = false; recorders = Math.max(0, recorders - 1); } } };
}
