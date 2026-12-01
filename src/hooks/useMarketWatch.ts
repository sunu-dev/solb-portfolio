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

function publish(next: FeedState) {
  state = next;
  listeners.forEach(notify => notify());
}

function update(force = false) {
  if (!navigator.onLine) {
    publish({ ...state, loading: false, error: unavailable });
    return;
  }
  if (pending || (!force && !state.error && Date.now() - fetchedAt < 30_000)) return;
  pending = fetch('/api/market-watch', { signal: AbortSignal.timeout(12_000) }).then(async response => {
    if (!response.ok) throw new Error('Market watch unavailable');
    const data = await response.json() as WatchFeed;
    if (!Array.isArray(data.events) || !Array.isArray(data.runs) || !Number.isFinite(Date.parse(data.servedAt))) throw new Error('Invalid market watch');
    fetchedAt = Date.now();
    publish({ data, loading: false, error: navigator.onLine ? undefined : unavailable });
  }).catch(() => publish({ ...state, loading: false, error: unavailable })).finally(() => { pending = undefined; });
}

function updateVisible() { if (document.visibilityState === 'visible') update(); }
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    update();
    timer = setInterval(updateVisible, 60_000);
    document.addEventListener('visibilitychange', updateVisible);
    window.addEventListener('online', updateVisible);
    window.addEventListener('offline', updateVisible);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', updateVisible);
      window.removeEventListener('online', updateVisible);
      window.removeEventListener('offline', updateVisible);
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
