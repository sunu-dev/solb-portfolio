import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Deterministic React harness (same approach as authStartupFailure.test.ts) around the real store,
// the real user-storage cleanup and the real guest watchlist storage.
const m = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>, index: 0, values: [] as unknown[],
  getSession: vi.fn(), listen: vi.fn(), signOut: vi.fn(),
}));
vi.mock('react', () => ({
  useState: (value: unknown) => { const i = m.index++; m.values[i] = value; return [value, (next: unknown) => { m.values[i] = next; }]; },
  useRef: (current: unknown) => ({ current }),
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void | (() => void)) => m.effects.push(fn),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: m.getSession, onAuthStateChange: m.listen, signOut: m.signOut } } }));
vi.mock('@/lib/browserPush', () => ({ releaseBrowserPushOnSignOut: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/portfolioVaultHandoff', () => ({ finishPortfolioVaultHandoff: vi.fn().mockResolvedValue(false) }));

import { useAuth as mountAuthHarness } from '@/hooks/useAuth';
import { usePortfolioStore } from '@/store/portfolioStore';
import { GUEST_WATCHLIST_KEY, readGuestWatchlist } from '@/lib/guestWatchlist';
import { addToWatchlist } from '@/lib/watchlistAccess';
import { BLANK_PAGE, clearNewYearPage, newYearKey, readNewYearPage, updateNewYearPage } from '@/lib/newYear/store';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}

let storage: Storage;
let event: ((type: string, session: unknown) => void) | undefined;
let cleanup: (() => void) | undefined;
const initial = usePortfolioStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', memoryStorage());
  const target = new EventTarget();
  vi.stubGlobal('window', Object.assign(target, { location: { href: '', reload: vi.fn() }, alert: vi.fn() }));
  m.index = 0; m.effects = []; m.values = [];
  m.signOut.mockReset().mockResolvedValue({ error: null });
  m.listen.mockImplementation((listener) => { event = listener; return { data: { subscription: { unsubscribe: vi.fn() } } }; });
  usePortfolioStore.setState({ ...initial, portfolioOwnerId: null, portfolioCloudLoadStatus: 'guest', stocks: { investing: [], watching: [], sold: [] } }, true);
  clearNewYearPage();
});
afterEach(() => {
  cleanup?.();
  usePortfolioStore.setState(initial, true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(sessionUser: string | null) {
  m.getSession.mockResolvedValue({ data: { session: sessionUser ? { user: { id: sessionUser }, access_token: 't' } : null }, error: null });
  const auth = mountAuthHarness();
  cleanup = (m.effects[0]() || undefined) as (() => void) | undefined;
  return auth;
}

/** A New Year page with a reason in it, written in this browser. */
const writeNewYearPage = () => updateNewYearPage(page => ({ ...page, keep: true, pieces: [{ symbol: 'NVDA', name: '엔비디아', pct: 100, rice: 0 }], reasons: { NVDA: { text: '새해에 적은 이유', from: [] } } }));

/** An account workspace with holdings, plus a guest list from before login that is still waiting for the choice. */
function signedInWithPendingGuestList() {
  writeNewYearPage();
  storage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify({ v: 1, items: [{ symbol: 'NVDA', addedAt: '' }] }));
  usePortfolioStore.setState({
    portfolioOwnerId: 'A', portfolioCloudLoadStatus: 'ready', portfolioSyncStatus: 'synced',
    stocks: { investing: [{ symbol: 'AAPL', avgCost: 150, shares: 3, targetReturn: 0 }], watching: [{ symbol: 'TSLA', avgCost: 0, shares: 0, targetReturn: 0 }], sold: [] },
  });
}

function expectNoAccountData() {
  const state = usePortfolioStore.getState();
  expect(state.portfolioOwnerId).toBeNull();
  expect(state.stocks).toEqual({ investing: [], watching: [], sold: [] });
  expect(readGuestWatchlist(storage)).toEqual([]);
  expect(readNewYearPage()).toEqual(BLANK_PAGE);
  expect(storage.getItem(newYearKey())).toBeNull();
  for (let i = 0; i < storage.length; i++) {
    const value = storage.getItem(storage.key(i)!) ?? '';
    expect(value).not.toContain('AAPL');
    expect(value).not.toContain('TSLA');
    expect(value).not.toContain('NVDA');
  }
}

describe('로그인·로그아웃 경계의 비로그인 관심 종목', () => {
  it('로그아웃 버튼: 계정 기록을 지우고 비로그인 관심 목록도 빈 상태로 시작한다', async () => {
    const auth = mount('A');
    await vi.advanceTimersByTimeAsync(0);
    signedInWithPendingGuestList();
    await auth.signOut();
    expect(m.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expectNoAccountData();
    expect((window as unknown as { location: { href: string } }).location.href).toBe('/');
  });

  it('다른 탭 로그아웃·세션 만료도 같은 정리를 한다', async () => {
    mount('A');
    await vi.advanceTimersByTimeAsync(0);
    signedInWithPendingGuestList();
    event?.('SIGNED_OUT', null);
    await vi.advanceTimersByTimeAsync(0);
    expectNoAccountData();
  });

  it('다른 계정으로 바뀌면 새해 첫 장도 함께 지운다', async () => {
    mount('A');
    await vi.advanceTimersByTimeAsync(0);
    signedInWithPendingGuestList();
    event?.('SIGNED_IN', { user: { id: 'B' } });
    await vi.advanceTimersByTimeAsync(0);
    expectNoAccountData();
  });

  it('로그인하러 다녀와도 새해 첫 장과 넣겠다고 고른 것이 남는다', async () => {
    mount(null);
    await vi.advanceTimersByTimeAsync(0);
    writeNewYearPage();
    event?.('SIGNED_IN', { user: { id: 'B' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(readNewYearPage()).toMatchObject({ keep: true, reasons: { NVDA: { text: '새해에 적은 이유' } } });
    expect(storage.getItem(newYearKey())).toContain('새해에 적은 이유');
  });

  it('비로그인 → 로그인: 화면의 비로그인 관심 항목은 걷어내고, 고르기 전까지 이 브라우저 목록은 남긴다', async () => {
    mount(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(addToWatchlist({ symbol: 'NVDA' })).toBe('added');
    expect(usePortfolioStore.getState().stocks.watching).toHaveLength(1);
    event?.('SIGNED_IN', { user: { id: 'B' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['NVDA']);
  });
});
