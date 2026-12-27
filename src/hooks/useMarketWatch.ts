'use client';

import { useSyncExternalStore } from 'react';
import type { WatchFeed } from '@/lib/marketWatch';

interface FeedState { data?: WatchFeed; error?: string; loading: boolean }
const initial: FeedState = { loading: true };
let state = initial;
let fetchedAt = 0;
let pending: Promise<void> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const unavailable = '시장 소식을 불러오지 못했어요.';
/**
 * 한 번 못 받았다고 바로 알리지 않는다. 첫 요청만 실패하고 곧 되는 때가 있어(12/23~26 첫 화면 보고) 조용히 두 번 더 묻는다.
 * 답이 계속 늦으면 20초를 넘긴 뒤로는 더 묻지 않고 알린다.
 */
const PAUSES_MS = [1_000, 3_000];
const PATIENCE_MS = 20_000;

function publish(next: FeedState) {
  state = next;
  listeners.forEach(notify => notify());
}

/** 다시 물어도 같은 답이 올 거절(요청이 너무 많음, 막힘). */
class Refused extends Error {}

async function request(): Promise<WatchFeed> {
  const response = await fetch('/api/market-watch', { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw response.status < 500 ? new Refused() : new Error('Market watch unavailable');
  const data = await response.json() as WatchFeed;
  if (!Array.isArray(data.events) || !Array.isArray(data.runs) || !Number.isFinite(Date.parse(data.servedAt))) throw new Error('Invalid market watch');
  return data;
}

async function load(pauses: number[]): Promise<WatchFeed> {
  const started = Date.now();
  for (const pause of pauses) {
    try { return await request(); }
    catch (error) {
      // 기기가 끊긴 것을 알면 기다릴 까닭이 없다. 이 값만 보고 묻지도 않는 일은 하지 않는다(틀릴 때가 있다).
      if (error instanceof Refused || !navigator.onLine || Date.now() - started > PATIENCE_MS) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, pause));
  }
  return request();
}

/** 이미 실패를 알린 뒤 1분마다 묻는 것은 한 번씩만 한다. 서버가 아플 때 요청을 늘리지 않는다. */
function update(force = false, pauses = force || !state.error ? PAUSES_MS : []) {
  // 사람이 누르면 묻는 중이라는 것을 바로 보인다. 앞서 알린 실패는 답을 받을 때까지 지우지 않는다.
  if (force) publish({ ...state, loading: true });
  if (pending || (!force && !state.error && Date.now() - fetchedAt < 30_000)) return;
  pending = load(pauses).then(data => {
    fetchedAt = Date.now();
    publish({ data, loading: false });
  }).catch(() => publish({ ...state, loading: false, error: unavailable })).finally(() => { pending = undefined; });
}

function updateVisible() { if (document.visibilityState === 'visible') update(); }
/** 연결이 막 돌아왔을 때는 아직 인터넷에 닿지 않을 수 있어, 1분을 기다리지 않고 조용히 더 묻는다. */
function updateOnline() { if (document.visibilityState === 'visible') update(false, PAUSES_MS); }
function markOffline() { publish({ ...state, loading: false, error: unavailable }); }
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    update();
    timer = setInterval(updateVisible, 60_000);
    document.addEventListener('visibilitychange', updateVisible);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', markOffline);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', updateVisible);
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', markOffline);
    }
  };
}
const snapshot = () => state;
const serverSnapshot = () => initial;
const retry = () => update(true);

/** The home notice, briefing and market news subscribe to one public feed and timer. */
export function useMarketWatch() {
  return { ...useSyncExternalStore(subscribe, snapshot, serverSnapshot), retry };
}
