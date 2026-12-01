import { afterEach, expect, it, vi } from 'vitest';

type Subscribe = (notify: () => void) => () => void;
const hooks = vi.hoisted(() => ({ subscribe: null as Subscribe | null }));
vi.mock('react', () => ({
  useSyncExternalStore: (subscribe: Subscribe, get: () => unknown) => { hooks.subscribe = subscribe; return get(); },
}));
import { useMarketWatch } from '@/hooks/useMarketWatch';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('shares a poll and errors across the home, detail and briefing; stops after the last unmount', async () => {
  vi.useFakeTimers();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const browser = new EventTarget();
  const connection = { onLine: true };
  const data = { events: [], runs: [], servedAt: new Date().toISOString() };
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => data });
  vi.stubGlobal('document', doc); vi.stubGlobal('window', browser); vi.stubGlobal('navigator', connection); vi.stubGlobal('fetch', fetcher);
  useMarketWatch();
  const subscribe = hooks.subscribe!;
  const first = subscribe(() => {}); first(); // StrictMode replay
  const home = subscribe(() => {});
  await vi.advanceTimersByTimeAsync(35_000);
  const detail = subscribe(() => {});
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(useMarketWatch().data).toEqual(data);
  fetcher.mockRejectedValueOnce(new Error('offline'));
  await vi.advanceTimersByTimeAsync(25_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(useMarketWatch()).toMatchObject({ data, error: expect.any(String) });
  home(); connection.onLine = false; browser.dispatchEvent(new Event('offline'));
  expect(useMarketWatch().error).toBeTruthy();
  connection.onLine = true; browser.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(useMarketWatch().error).toBeUndefined();
  detail();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
