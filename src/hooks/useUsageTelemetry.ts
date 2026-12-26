'use client';

import { useEffect, useRef } from 'react';
import { attachUsageRecorder } from '@/lib/usageTelemetry';
import { activeElapsed, kstDay, type UsageFeature, type UsageSample, USAGE_EVENTS, USAGE_FEATURES, type UsageEvent } from '@/lib/usageMetrics';
import { visitorId, visitsOff } from '@/lib/visitsOff';

/**
 * 지금 보고 있는 화면인가. PC는 창을 여러 개 띄워 두므로 초점이 있는 창만 센다.
 * 손가락으로 쓰는 기기는 보이는 화면이 곧 보는 화면이라 초점을 묻지 않는다. 스레드·인스타그램 같은 앱 안 브라우저는 화면이 보여도
 * hasFocus()가 false라(안드로이드는 처음 누를 때까지, 아이폰은 그대로) 홍보 글에서 온 방문이 0초로 남았다(2026-12-26 iOS 27.3·안드로이드 16에서 확인).
 */
function watching(): boolean {
  return document.visibilityState === 'visible' && (document.hasFocus() || window.matchMedia('(pointer: coarse)').matches);
}

/**
 * 한 방문 = 같은 탭에서 30분 안에 이어진 이용(2026-12-22). 소개 화면에서 앱으로 넘어가거나 새로고침해도 같은 방문으로 이어 세야
 * '어디까지 갔다가 멈췄는지'를 볼 수 있다. 탭 저장소(sessionStorage)라 탭을 닫으면 사라진다.
 */
const SESSION_KEY = 'joobi_usage_session_v1';
const SESSION_IDLE_MS = 1800000;
// 비회원↔회원이 바뀌면(로그인·로그아웃) 새 방문으로 시작한다 — 같은 방문 번호로 비회원 기록과 계정이 이어지지 않게.
type Who = 'guest' | 'member';
function resumeSession(now: number, who: Who): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null') as { id?: unknown; at?: unknown; who?: unknown } | null;
    if (saved && saved.who === who && typeof saved.id === 'string' && /^[0-9a-f-]{36}$/i.test(saved.id) && typeof saved.at === 'number' && now - saved.at < SESSION_IDLE_MS) return saved.id;
  } catch { /* 저장소를 못 쓰면 이 화면만의 방문으로 센다. */ }
  return crypto.randomUUID();
}
function touchSession(id: string, now: number, who: Who) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id, at: now, who })); } catch { /* 위와 같음 */ }
}

const isFeature = (value: string | undefined): value is UsageFeature => !!value && (USAGE_FEATURES as readonly string[]).includes(value);

function readingFeature(fallback: UsageFeature): UsageFeature {
  // 로그인·가입 창(<dialog>)과 주비 질문창처럼 스스로 이름표를 단 창이 맨 위에 있으면 그 이름으로 센다.
  const tagged = document.querySelector<HTMLElement>('dialog[open][data-usage-feature]')?.dataset.usageFeature;
  if (isFeature(tagged)) return tagged;
  const modals = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  const modal = modals[modals.length - 1];
  if (!modal) return fallback;
  if (isFeature(modal.dataset.usageFeature)) return modal.dataset.usageFeature;
  const bounds = modal.getBoundingClientRect();
  const line = bounds.top + Math.min(bounds.height * .35, 200);
  const company = modal.querySelector<HTMLElement>('[data-context-exploration], [data-catalog-exploration]');
  if (company) { const r = company.getBoundingClientRect(); if (r.top <= line && r.bottom > line) return 'company'; }
  const ids: [string, UsageFeature][] = [['anchor-chart','chart'],['anchor-news','news'],['anchor-fundamentals','fundamentals'],['anchor-assistant','assistant'],['anchor-learning','learning']];
  let current: UsageFeature = 'analysis';
  for (const [id, feature] of ids) {
    const target = modal.querySelector<HTMLElement>(`#${id}`);
    if (target && target.getBoundingClientRect().top <= line) current = feature;
  }
  return current;
}

/**
 * guestOnly: 소개 화면처럼 로그인 라이브러리를 싣지 않는 화면. 로그인 기록이 있는 브라우저에서는 켜지 않는다(부르는 쪽이 판단).
 */
export function useUsageTelemetry({ enabled, userId, feature, guestOnly = false }: { enabled: boolean; userId: string | null; feature: UsageFeature; guestOnly?: boolean }) {
  const featureRef = useRef(feature);
  useEffect(() => { featureRef.current = feature; }, [feature]);
  useEffect(() => {
    if (!enabled || navigator.webdriver || visitsOff()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    const identity: { token?: string } = {};
    const begin = (unsubscribe: () => void) => {
      const visitor = visitorId();
      const who: Who = userId ? 'member' : 'guest';
      let sessionId = resumeSession(Date.now(), who);
      touchSession(sessionId, Date.now(), who);
      let previous = performance.now();
      let lastInteraction = previous;
      let foreground = watching();
      let current = readingFeature(featureRef.current);
      let pending: UsageSample[] = [];
      let sending = false;
      const push = (start: number, end: number, active: number, event: UsageEvent | null = null) => {
        // Split at Korean midnight: each day receives only its own active time.
        const midnight = Date.parse(`${kstDay(start)}T00:00:00+09:00`) + 86400000;
        if (start < midnight && end > midnight) {
          const first = Math.min(active, midnight - start);
          push(start, midnight, first, event); push(midnight, end, active - first); return;
        }
        if (!active && !event) return;
        pending.push({ id: crypto.randomUUID(), session_id: sessionId, started_at: new Date(start).toISOString(),
          ended_at: new Date(end).toISOString(), active_ms: Math.floor(active), feature: current, event });
        pending = pending.filter(s => Date.parse(s.started_at) >= Date.now() - 590000).slice(-100);
      };
      const measure = () => {
        const now = performance.now();
        const elapsed = Math.floor(activeElapsed(previous, now, lastInteraction, foreground));
        if (elapsed > 0) {
          const start = Date.now() - Math.floor(now - previous);
          push(start, start + elapsed, elapsed);
          touchSession(sessionId, Date.now(), who);
        }
        previous = now;
        current = readingFeature(featureRef.current);
      };
      const flush = () => {
        if (sending || !pending.length || (userId && !identity.token)) return;
        const batch = pending.slice(0, 20);
        sending = true;
        void fetch('/api/usage', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(identity.token ? { Authorization: `Bearer ${identity.token}` } : {}) },
          body: JSON.stringify({ visitorId: visitor, samples: batch }), keepalive: true,
        }).then(response => {
          if (response.ok || response.status === 400 || response.status === 413) {
            const sent = new Set(batch.map(s => s.id)); pending = pending.filter(s => !sent.has(s.id));
          }
        }).catch(() => {}).finally(() => { sending = false; });
      };
      // 화면을 떠날 때 보내는 중이라 남은 기록(예: 소개 화면의 마지막 단계)은 비회원만 beacon으로 한 번 더 보낸다.
      // 회원은 인증 머리글이 필요해 beacon을 쓸 수 없다. 같은 id는 서버가 한 번만 저장한다.
      const beaconRest = () => {
        if (userId || !pending.length || typeof navigator.sendBeacon !== 'function') return;
        try { navigator.sendBeacon('/api/usage', new Blob([JSON.stringify({ visitorId: visitor, samples: pending.slice(0, 20) })], { type: 'application/json' })); } catch { /* 보내지 못하면 버린다 */ }
      };
      const interact = () => {
        const now = performance.now();
        // Pointer movement can fire hundreds of times per second; the 5s timer
        // measures reading position while interaction only renews the idle clock.
        if (now - lastInteraction < 1000) { lastInteraction = now; return; }
        measure();
        if (now - lastInteraction >= SESSION_IDLE_MS) sessionId = crypto.randomUUID();
        lastInteraction = now;
        touchSession(sessionId, Date.now(), who);
      };
      const focus = (e: Event) => {
        measure(); foreground = watching();
        if (!foreground) flush();
        else if (e.type !== 'blur' || document.hasFocus()) interact(); // 휴대폰에서 초점만 잃은 것은 손댄 것이 아니다.
      };
      const place = (kind: UsageEvent) => {
        if (kind === 'explore_step' || kind === 'related_company') current = 'company';
        if (kind.startsWith('learning_')) current='learning';
        if (kind==='brief_read'||kind==='fresh_news_open'||kind==='ask_open'||kind==='ask_sent'||kind==='guest_limit') current='assistant';
        if (kind.startsWith('about_')) current = 'about';
        if (kind === 'signup_open' || kind === 'kakao_click') current = 'signup';
      };
      const event = (e: Event) => {
        const kind = (e as CustomEvent<UsageEvent>).detail;
        if (!USAGE_EVENTS.includes(kind) || !foreground) return;
        interact();
        place(kind);
        push(Date.now(), Date.now(), 0, kind); flush();
      };
      const hide = () => { measure(); const busy = sending; flush(); if (busy) beaconRest(); foreground = false; };
      const inputEvents = ['pointerdown','pointermove','keydown','scroll','touchstart'] as const;
      inputEvents.forEach(e => window.addEventListener(e, interact, { passive: true, capture: true }));
      window.addEventListener('focus', focus); window.addEventListener('blur', focus);
      document.addEventListener('visibilitychange', focus); window.addEventListener('pagehide', hide);
      window.addEventListener('pageshow', focus); window.addEventListener('joobi-usage', event);
      const tick = window.setInterval(measure, 5000);
      const send = window.setInterval(() => { measure(); flush(); }, 30000);
      push(Date.now(), Date.now(), 0, 'view');
      // 기록기가 켜지기 전에 생긴 단계(바로 열린 로그인 창·질문창)를 그 시각 그대로 넣는다.
      const recorder = attachUsageRecorder();
      for (const item of recorder.early) { place(item.event); push(item.at, item.at, 0, item.event); }
      if (recorder.early.length) { current = readingFeature(featureRef.current); flush(); }
      stop = () => {
        recorder.detach();
        measure(); const busy = sending; flush(); if (busy) beaconRest(); unsubscribe();
        clearInterval(tick); clearInterval(send);
        inputEvents.forEach(e => window.removeEventListener(e, interact, true));
        window.removeEventListener('focus', focus); window.removeEventListener('blur', focus);
        document.removeEventListener('visibilitychange', focus); window.removeEventListener('pagehide', hide);
        window.removeEventListener('pageshow', focus); window.removeEventListener('joobi-usage', event);
      };
    };
    if (guestOnly) {
      if (!userId) begin(() => {});
    } else {
      // Resolve identity once and keep refreshed tokens. Never relabel old member samples as guests.
      void import('@/lib/supabase').then(({ supabase }) => supabase.auth.getSession().then(({ data }) => {
        if (disposed || (data.session?.user.id ?? null) !== userId) return;
        identity.token = data.session?.access_token;
        const auth = supabase.auth.onAuthStateChange((_event, session) => {
          if ((session?.user.id ?? null) === userId) identity.token = session?.access_token;
        });
        begin(() => auth.data.subscription.unsubscribe());
      })).catch(() => {});
    }
    return () => { disposed = true; stop?.(); };
  }, [enabled, userId, guestOnly]);
}
