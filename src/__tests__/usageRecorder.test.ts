import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 이용 기록기를 브라우저 흉내 안에서 실제로 돌려 본다(2026-12-26).
 * 스레드 같은 앱 안 브라우저는 화면이 보여도 document.hasFocus()가 내내 false라, 초점만 보던 때에는 방문이 0초로 남았다.
 */
vi.mock('react', () => ({ useEffect: (run: () => void | (() => void)) => { const stop = run(); if (stop) cleanups.push(stop); }, useRef: (value: unknown) => ({ current: value }) }));
const cleanups = vi.hoisted(() => [] as (() => void)[]);
import { useUsageTelemetry as startRecorder } from '@/hooks/useUsageTelemetry';
import { usageEvent } from '@/lib/usageTelemetry';
import { parseUsagePayload, type UsageEvent } from '@/lib/usageMetrics';

type Sent = { event: string | null; feature: string; active_ms: number };
const screen = { visible: true, focused: true, touch: false };
let sent: Sent[] = [];
let stored: Map<string, string>;
const memory = () => { const map = new Map<string, string>(); return { map, api: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, String(v)); }, removeItem: (k: string) => { map.delete(k); } } }; };

function open(device: Partial<typeof screen>, navigatorExtra: Record<string, unknown> = {}) {
  Object.assign(screen, { visible: true, focused: true, touch: false }, device);
  vi.stubGlobal('navigator', { webdriver: false, ...navigatorExtra });
  startRecorder({ enabled: true, userId: null, feature: 'about', guestOnly: true });
}
const seconds = async (n: number) => { await vi.advanceTimersByTimeAsync(n * 1000); };
const signal = async (target: 'window' | 'document', name: string) => { (target === 'window' ? window : document).dispatchEvent(new Event(name)); await vi.advanceTimersByTimeAsync(0); };
/** 화면을 닫는다: 실제 앱 안 브라우저에서 본 순서 그대로(pagehide → 숨음). */
const close = async () => { await signal('window', 'pagehide'); screen.visible = false; await signal('document', 'visibilitychange'); };
const activeSeconds = () => Math.round(sent.reduce((n, s) => n + s.active_ms, 0) / 1000);
const steps = () => sent.map(s => s.event).filter((e): e is UsageEvent => !!e);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.setSystemTime(new Date('2026-12-26T01:00:00Z'));
  sent = [];
  const local = memory(); stored = local.map;
  const page = Object.assign(new EventTarget(), { querySelector: () => null, querySelectorAll: () => [], hasFocus: () => screen.focused });
  Object.defineProperty(page, 'visibilityState', { get: () => (screen.visible ? 'visible' : 'hidden') });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
    matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' && screen.touch }),
  }));
  vi.stubGlobal('localStorage', local.api); vi.stubGlobal('sessionStorage', memory().api);
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
    const parsed = parseUsagePayload(JSON.parse(init.body)); // 서버가 받지 않을 기록이면 여기서 드러난다
    if (!parsed) throw new Error('서버가 거절할 기록');
    sent.push(...parsed.samples); return { ok: true, status: 204 };
  }));
});
afterEach(() => { cleanups.splice(0).forEach(stop => stop()); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('이용 기록기 — 무엇을 보고 있는 화면으로 세나', () => {
  it('앱 안 브라우저(보이지만 초점이 없다)에서도 본 시간과 누른 단계를 남긴다', async () => {
    open({ touch: true, focused: false });
    await seconds(12); usageEvent('about_pick'); await seconds(8); await close();
    expect(activeSeconds()).toBe(20);
    expect(steps()).toEqual(['view', 'about_pick']);
  });

  it('처음 누를 때 초점이 오는 앱 안 브라우저(안드로이드)에서도 시간을 두 번 세지 않는다', async () => {
    open({ touch: true, focused: false });
    await seconds(5); await signal('window', 'pointerdown'); screen.focused = true; await signal('window', 'focus');
    await seconds(5); await close();
    expect(activeSeconds()).toBe(10);
  });

  it('휴대폰에서도 다른 앱으로 넘어가 가려진 동안은 세지 않는다', async () => {
    open({ touch: true, focused: false });
    await seconds(5); screen.visible = false; await signal('document', 'visibilitychange');
    await seconds(40); screen.visible = true; await signal('document', 'visibilitychange');
    await seconds(5); await close();
    expect(activeSeconds()).toBe(10);
  });

  it('휴대폰에서 초점만 잃은 것은 손댄 것이 아니다 — 마지막으로 손댄 때부터 1분까지만 센다', async () => {
    open({ touch: true, focused: true });
    await seconds(50); screen.focused = false; await signal('window', 'blur');
    await seconds(50); await close();
    expect(activeSeconds()).toBe(60);
  });

  it('PC에서는 초점이 없는 창을 세지 않고, 초점이 오면 세기 시작한다', async () => {
    open({ focused: false });
    await seconds(30); expect(activeSeconds()).toBe(0);
    screen.focused = true; await signal('window', 'focus');
    await seconds(10); screen.focused = false; await signal('window', 'blur');
    await seconds(30); await close();
    expect(activeSeconds()).toBe(10);
  });

  it('자동화 브라우저는 기록하지 않는다', async () => {
    open({}, { webdriver: true });
    await seconds(40); await close();
    expect(sent).toEqual([]); expect(stored.size).toBe(0);
  });

  it('방문 수에서 빼기로 한 브라우저는 기록하지 않고 번호도 만들지 않는다', async () => {
    stored.set('joobi_usage_off', '1');
    open({ touch: true });
    await seconds(40); usageEvent('about_pick'); await close();
    expect(sent).toEqual([]); expect([...stored.keys()]).toEqual(['joobi_usage_off']);
  });
});
