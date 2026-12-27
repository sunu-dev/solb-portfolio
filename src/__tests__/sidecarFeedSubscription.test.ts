import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Subscribe = (notify: () => void) => () => void;
const hooks = vi.hoisted(() => ({ subscribe: null as Subscribe | null }));
vi.mock('react', () => ({
  useSyncExternalStore: (subscribe: Subscribe, get: () => unknown) => { hooks.subscribe = subscribe; return get(); },
}));

const data = { events: [], runs: [], servedAt: '2026-12-27T13:00:00.000Z' };
const answer = (body: unknown = data) => ({ ok: true, status: 200, json: async () => body });
const refuse = (status: number) => ({ ok: false, status, json: async () => ({}) });
const connection = { onLine: true };
let browser: EventTarget;
let fetcher: ReturnType<typeof vi.fn>;

/** 모듈이 상태를 들고 있어 시험마다 새로 불러온다. */
async function open() {
  // 훅이지만 여기서는 react를 흉내 낸 것으로 바꿔 상태를 읽는 함수로만 쓴다.
  const { useMarketWatch: read } = await import('@/hooks/useMarketWatch');
  const now = () => { const { data: feed, loading, error, retry } = read(); return { data: feed, loading, error, retry }; };
  now();
  const seen: ReturnType<typeof now>[] = [];
  const close = hooks.subscribe!(() => { seen.push(now()); });
  return { now, seen, close };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers();
  browser = new EventTarget(); connection.onLine = true;
  fetcher = vi.fn().mockResolvedValue(answer());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('window', browser); vi.stubGlobal('navigator', connection); vi.stubGlobal('fetch', fetcher);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('shares a poll and errors across the home, detail and briefing; stops after the last unmount', async () => {
  const replay = await open(); replay.close(); // StrictMode replay
  const home = await open();
  await pass(35_000);
  const detail = await open();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(home.now().data).toEqual(data);
  fetcher.mockRejectedValueOnce(new Error('dropped'));
  await pass(25_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(home.now()).toMatchObject({ data, error: undefined }); // 한 번 놓친 것은 아직 알리지 않는다
  await pass(1_000);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(home.now().error).toBeUndefined();
  home.close(); connection.onLine = false; browser.dispatchEvent(new Event('offline'));
  expect(detail.now()).toMatchObject({ data, error: expect.any(String) }); // 끊긴 것은 바로 알린다
  connection.onLine = true; browser.dispatchEvent(new Event('online'));
  await pass(0);
  expect(detail.now().error).toBeUndefined();
  detail.close();
  await pass(120_000);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

describe('the first answer fails (12/23~26 reports of the banner on the first screen)', () => {
  it('asks again without showing the banner', async () => {
    fetcher.mockResolvedValueOnce(refuse(503)).mockRejectedValueOnce(new TypeError('network changed'));
    const screen = await open();
    await pass(1_000); await pass(3_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.now()).toMatchObject({ data, loading: false });
    expect(screen.seen.some(state => state.error)).toBe(false);
  });
  it('says so after three failures, then asks once a minute', async () => {
    fetcher.mockResolvedValue(refuse(503));
    const screen = await open();
    await pass(3_999);
    expect(screen.now()).toMatchObject({ loading: true, error: undefined });
    await pass(1);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.now()).toMatchObject({ loading: false, error: expect.any(String) });
    await pass(56_000 + 60_000);
    expect(fetcher).toHaveBeenCalledTimes(5);
    fetcher.mockResolvedValue(answer());
    await pass(60_000);
    expect(screen.now()).toMatchObject({ data, error: undefined });
  });
  it('treats a broken body like a failed answer', async () => {
    fetcher.mockResolvedValueOnce(answer({ message: 'checkpoint' }));
    const screen = await open();
    await pass(1_000);
    expect(screen.now()).toMatchObject({ data, error: undefined });
  });
  it('does not repeat a refusal that would only be refused again', async () => {
    fetcher.mockResolvedValue(refuse(429));
    const screen = await open();
    await pass(10_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.now().error).toBeTruthy();
  });
  it('gives up near 25 seconds when every answer hangs', async () => {
    fetcher.mockImplementation((_url, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const stop = new AbortController(); setTimeout(() => stop.abort(new Error('timeout')), ms); return stop.signal; });
    const screen = await open();
    await pass(24_999);
    expect(screen.now().error).toBeUndefined();
    await pass(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(screen.now().error).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe('the device says it is offline', () => {
  it('still asks once, because that flag can be wrong', async () => {
    connection.onLine = false;
    const screen = await open();
    await pass(0);
    expect(screen.now()).toMatchObject({ data, error: undefined });
  });
  it('asks a few more times right after the connection returns', async () => {
    const screen = await open();
    await pass(0);
    connection.onLine = false; browser.dispatchEvent(new Event('offline'));
    fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    connection.onLine = true; browser.dispatchEvent(new Event('online'));
    await pass(0);
    expect(screen.now().error).toBeTruthy();
    await pass(1_000);
    expect(screen.now()).toMatchObject({ data, error: undefined });
  });
  it('does not make a really offline person wait for retries', async () => {
    connection.onLine = false;
    fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    const screen = await open();
    await pass(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.now()).toMatchObject({ loading: false, error: expect.any(String) });
  });
});

it('shows that it is asking when the button is pressed, and keeps the notice until an answer comes', async () => {
  const screen = await open();
  await pass(0);
  browser.dispatchEvent(new Event('offline'));
  expect(screen.now().error).toBeTruthy();
  fetcher.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(answer()), 500)));
  screen.now().retry();
  expect(screen.now()).toMatchObject({ data, loading: true, error: expect.any(String) });
  await pass(500);
  expect(screen.now()).toMatchObject({ data, loading: false, error: undefined });
});
