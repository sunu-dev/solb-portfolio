import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ upsert: vi.fn(), rpc: vi.fn(), getSession: vi.fn(async () => ({ data: { session: { user: { id: 'user-1' }, access_token: 't' } }, error: null })) }));
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: mocks.rpc, from: () => ({ upsert: mocks.upsert }), auth: { getSession: mocks.getSession } },
}));

import type { PortfolioStocks, StockItem } from '@/config/constants';
import { usePortfolioStore } from '@/store/portfolioStore';
import {
  GUEST_WATCHLIST_KEY, readGuestWatchlist, stripLocalOnlyStocks, withoutGuestWatch,
} from '@/lib/guestWatchlist';
import { addToWatchlist, isGuestWatchMode } from '@/lib/watchlistAccess';
import { addGuestWatchlistToAccount, canOfferGuestWatchlist, keepAccountWithoutGuestWatchlist } from '@/lib/guestWatchlistTransfer';
import { portfolioWriteBlockReason, requirePortfolioWriteAccess } from '@/lib/portfolioWriteAccess';
import { savePortfolioToDB } from '@/lib/portfolioSync';
import { normalizePortfolioSyncPayload, readPortfolioSyncOutbox, writePortfolioSyncOutbox } from '@/lib/portfolioSyncOutbox';
import { preparePortfolioIdentity, type LocalPortfolio } from '@/lib/portfolioIdentity';
import { clearUserStorage } from '@/lib/userStorage';
import { getDetailRecords } from '@/lib/stockDetailRecords';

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

const EMPTY: PortfolioStocks = { investing: [], watching: [], sold: [] };
const GUEST = { portfolioOwnerId: null, portfolioCloudLoadStatus: 'guest' as const, portfolioSyncStatus: 'idle' as const };
const SIGNED_IN = { portfolioOwnerId: 'user-1', portfolioCloudLoadStatus: 'ready' as const, portfolioSyncStatus: 'synced' as const, portfolioProtectionStatus: 'legacy' as const };
const holding = (symbol: string, extra: Partial<StockItem> = {}): StockItem => ({ symbol, avgCost: 100, shares: 2, targetReturn: 0, ...extra });

let storage: Storage;
let dispatchEvent: ReturnType<typeof vi.fn>;
let alert: ReturnType<typeof vi.fn>;
const initial = usePortfolioStore.getState();

beforeEach(() => {
  storage = memoryStorage();
  dispatchEvent = vi.fn();
  alert = vi.fn();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('window', { dispatchEvent, alert, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  usePortfolioStore.setState({ ...initial, ...GUEST, stocks: structuredClone(EMPTY) }, true);
  mocks.upsert.mockReset();
  mocks.rpc.mockReset();
});
afterEach(() => {
  usePortfolioStore.setState(initial, true);
  vi.unstubAllGlobals();
});

/** The startup path of page.tsx for a visitor: routine guest reset, then the guest list is shown again. */
function reloadAsGuest() {
  const store = usePortfolioStore.getState();
  const persisted = usePortfolioStore.persist.getOptions().partialize!(store) as LocalPortfolio;
  // A real reload starts from what the account store saved, never from memory.
  usePortfolioStore.setState({ ...initial, ...GUEST, stocks: structuredClone(EMPTY) }, true);
  preparePortfolioIdentity(null, persisted, storage, () => {
    clearUserStorage({ preservePendingConsent: true, preserveGuestDiscovery: !persisted.portfolioOwnerId });
    usePortfolioStore.getState().resetPortfolio();
  }, portfolioOwnerId => usePortfolioStore.setState({ portfolioOwnerId }));
  usePortfolioStore.getState().hydrateGuestWatchlist();
}

describe('비로그인 관심 종목 — 이 브라우저에만 저장', () => {
  it('로그인 창 없이 추가되고 새로고침 뒤에도 남는다', () => {
    expect(isGuestWatchMode()).toBe(true);
    expect(addToWatchlist({ symbol: 'nvda', name: '엔비디아' })).toBe('added');
    expect(addToWatchlist({ symbol: '005930.KS', name: '삼성전자' })).toBe('added');
    expect(addToWatchlist({ symbol: 'NVDA' })).toBe('exists');
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();

    const watching = usePortfolioStore.getState().stocks.watching;
    expect(watching.map(s => [s.symbol, s.guestWatch, s.shares, s.avgCost])).toEqual([['NVDA', true, 0, 0], ['005930.KS', true, 0, 0]]);
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['NVDA', '005930.KS']);

    reloadAsGuest();
    expect(usePortfolioStore.getState().stocks.watching.map(s => s.symbol)).toEqual(['NVDA', '005930.KS']);
    expect(usePortfolioStore.getState().stocks.watching.every(s => s.guestWatch)).toBe(true);
  });

  it('삭제하면 저장소에서도 지워져 새로고침 뒤 다시 나타나지 않고, 되돌리기는 다시 저장한다', () => {
    addToWatchlist({ symbol: 'AAPL', name: '애플' });
    addToWatchlist({ symbol: 'MSFT', name: '마이크로소프트' });
    const removed = usePortfolioStore.getState().stocks.watching[0];
    usePortfolioStore.getState().deleteStock('watching', 0);
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['MSFT']);
    reloadAsGuest();
    expect(usePortfolioStore.getState().stocks.watching.map(s => s.symbol)).toEqual(['MSFT']);

    // PortfolioSection's undo re-adds the removed row object through addStock.
    usePortfolioStore.getState().addStock('watching', removed);
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['MSFT', 'AAPL']);
  });

  it('계정 저장소(solb-portfolio-storage)에는 비로그인 관심 항목을 쓰지 않는다', () => {
    addToWatchlist({ symbol: 'TSLA' });
    const persisted = usePortfolioStore.persist.getOptions().partialize!(usePortfolioStore.getState()) as { stocks: PortfolioStocks };
    expect(persisted.stocks.watching).toEqual([]);
    const raw = storage.getItem('solb-portfolio-storage') ?? '';
    expect(raw).not.toContain('TSLA');
  });

  it('다른 탭이 추가한 종목을 덮어쓰지 않는다', () => {
    addToWatchlist({ symbol: 'AAPL' });
    // Another tab writes its own add directly to the shared key.
    storage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify({ v: 1, items: [{ symbol: 'AAPL', addedAt: '' }, { symbol: 'AMZN', addedAt: '' }] }));
    addToWatchlist({ symbol: 'GOOGL' });
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['AAPL', 'AMZN', 'GOOGL']);
  });

  it('깨진 저장 값과 잘못된 종목 코드는 버린다', () => {
    storage.setItem(GUEST_WATCHLIST_KEY, '{not json');
    expect(readGuestWatchlist(storage)).toEqual([]);
    storage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify({ items: [{ symbol: '<script>' }, { symbol: 'aapl', name: 7 }, { symbol: 'AAPL' }] }));
    expect(readGuestWatchlist(storage)).toEqual([{ symbol: 'AAPL', addedAt: '' }]);
  });

  it('비로그인 관심 종목으로는 알림을 만들지 않는다', () => {
    const stocks: PortfolioStocks = { investing: [holding('AAPL', { demo: true })], watching: [{ ...holding('NVDA', { shares: 0, avgCost: 0 }), guestWatch: true }], sold: [] };
    expect(withoutGuestWatch(stocks).watching).toEqual([]);
    expect(withoutGuestWatch(stocks).investing).toHaveLength(1);
  });

  it('상세 화면은 비로그인 관심 항목을 내 기록(메모·보유)으로 다루지 않는다', () => {
    addToWatchlist({ symbol: 'AAPL' });
    expect(getDetailRecords(usePortfolioStore.getState().stocks, 'AAPL')).toEqual([]);
  });
});

describe('서버 업로드에서 제외', () => {
  const mixed: PortfolioStocks = {
    investing: [holding('AAPL')],
    watching: [{ symbol: 'NVDA', avgCost: 0, shares: 0, targetReturn: 0, guestWatch: true }, { symbol: 'MSFT', avgCost: 0, shares: 0, targetReturn: 0 }],
    sold: [],
  };

  it('savePortfolioToDB는 guestWatch 항목을 서버에 보내지 않는다', async () => {
    // 2026-12-14부터 저장은 /api/portfolio(서버가 암호화)를 거친다.
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ result: { save_status: 'ok', saved_updated_at: '2026-12-11T00:00:00Z' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await savePortfolioToDB('user-1', mixed, [], [], null);
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.stocks.watching.map((s: StockItem) => s.symbol)).toEqual(['MSFT']);
    expect(JSON.stringify(sent)).not.toContain('NVDA');
    vi.unstubAllGlobals();
  });

  it('동기화 대기열(outbox)과 정규화 사본에도 남지 않는다', () => {
    expect(normalizePortfolioSyncPayload({ stocks: mixed, snapshots: [], history: [] })!.stocks.watching.map(s => s.symbol)).toEqual(['MSFT']);
    writePortfolioSyncOutbox('user-1', { stocks: mixed, snapshots: [], history: [] }, null, storage);
    expect(readPortfolioSyncOutbox('user-1', storage)!.payload.stocks.watching.map(s => s.symbol)).toEqual(['MSFT']);
    expect(JSON.stringify(stripLocalOnlyStocks(mixed))).not.toContain('NVDA');
  });

  it('로그인 상태에서는 guestWatch 항목을 계정 목록에 넣을 수 없다', () => {
    usePortfolioStore.setState({ ...SIGNED_IN, stocks: structuredClone(EMPTY) });
    usePortfolioStore.getState().addStock('watching', { symbol: 'NVDA', avgCost: 0, shares: 0, targetReturn: 0, guestWatch: true });
    expect(usePortfolioStore.getState().addGuestWatch({ symbol: 'NVDA' })).toBe('not-guest');
    storage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify({ items: [{ symbol: 'NVDA' }] }));
    usePortfolioStore.getState().hydrateGuestWatchlist();
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
  });
});

describe('로그인 후 한 번 묻기', () => {
  beforeEach(() => {
    addToWatchlist({ symbol: 'NVDA', name: '엔비디아' });
    addToWatchlist({ symbol: 'AAPL', name: '애플' });
    // Login: useAuth strips the guest rows; page.tsx resets the store and assigns the owner;
    // usePortfolioSync loads the account. The browser key stays until the user chooses.
    usePortfolioStore.getState().clearGuestWatchView();
    usePortfolioStore.setState({ ...SIGNED_IN, stocks: { investing: [holding('AAPL')], watching: [], sold: [] } });
  });

  it('로그인 직후 계정 목록에는 자동으로 섞이지 않는다', () => {
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
    expect(readGuestWatchlist(storage)).toHaveLength(2);
    expect(canOfferGuestWatchlist()).toBe(true);
  });

  it('추가: 일반 추가 경로로 계정 관심 목록에 넣고 이 브라우저 목록을 지운다', () => {
    const addStock = vi.spyOn(usePortfolioStore.getState(), 'addStock');
    usePortfolioStore.setState({ addStock });
    const result = addGuestWatchlistToAccount(readGuestWatchlist(storage));
    expect(result).toEqual({ added: ['NVDA'], alreadyInAccount: ['AAPL'], overLimit: [] });
    expect(addStock).toHaveBeenCalledWith('watching', expect.objectContaining({ symbol: 'NVDA', name: '엔비디아', shares: 0, avgCost: 0 }));
    const watching = usePortfolioStore.getState().stocks.watching;
    expect(watching.map(s => s.symbol)).toEqual(['NVDA']);
    expect(watching[0].guestWatch).toBeUndefined();
    expect(storage.getItem(GUEST_WATCHLIST_KEY)).toBeNull();
    expect(canOfferGuestWatchlist()).toBe(true); // the offer component hides itself after the choice
  });

  it('그대로 두기: 계정에 아무것도 넣지 않고 이 브라우저 목록을 지운다', () => {
    keepAccountWithoutGuestWatchlist();
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
    expect(storage.getItem(GUEST_WATCHLIST_KEY)).toBeNull();
  });

  it('계정 기록을 불러오는 중이거나 충돌 중이면 묻지 않고, 눌러도 지우지 않는다', () => {
    usePortfolioStore.setState({ portfolioCloudLoadStatus: 'loading' });
    expect(canOfferGuestWatchlist()).toBe(false);
    expect(addGuestWatchlistToAccount(readGuestWatchlist(storage))).toBeNull();
    expect(alert).toHaveBeenCalled();
    usePortfolioStore.setState({ portfolioCloudLoadStatus: 'ready', portfolioSyncStatus: 'conflict' });
    expect(canOfferGuestWatchlist()).toBe(false);
    expect(readGuestWatchlist(storage)).toHaveLength(2);
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
  });

  it('계정 종목 한도(50개)를 넘는 종목은 넣지 않고 알려준다', () => {
    const many = Array.from({ length: 49 }, (_, i) => holding(`T${i}`));
    usePortfolioStore.setState({ stocks: { investing: many, watching: [], sold: [] } });
    const result = addGuestWatchlistToAccount([{ symbol: 'NVDA', addedAt: '' }, { symbol: 'AMD', addedAt: '' }]);
    expect(result).toEqual({ added: ['NVDA'], alreadyInAccount: [], overLimit: ['AMD'] });
    expect(alert).not.toHaveBeenCalled();
  });
});

describe('체험 샘플(demo)과 분리', () => {
  it('비로그인 관심 종목이 있어도 체험 샘플을 켜고 끌 수 있고, 서로 섞이지 않는다', () => {
    addToWatchlist({ symbol: 'NVDA' });
    usePortfolioStore.getState().loadGuestDemo();
    const state = usePortfolioStore.getState();
    expect(state.stocks.investing.length).toBeGreaterThan(0);
    expect(state.stocks.investing.every(s => s.demo && !s.guestWatch)).toBe(true);
    expect(state.stocks.watching.map(s => [s.symbol, !!s.demo, !!s.guestWatch])).toEqual([['NVDA', false, true]]);
    // Sample rows never reach the guest key.
    expect(readGuestWatchlist(storage).map(e => e.symbol)).toEqual(['NVDA']);

    usePortfolioStore.getState().clearGuestDemo();
    expect(usePortfolioStore.getState().stocks.investing).toEqual([]);
    expect(usePortfolioStore.getState().stocks.watching.map(s => s.symbol)).toEqual(['NVDA']);

    usePortfolioStore.getState().loadGuestDemo();
    usePortfolioStore.getState().clearGuestWatchView();
    expect(usePortfolioStore.getState().stocks.investing.every(s => s.demo)).toBe(true);
    expect(usePortfolioStore.getState().stocks.watching).toEqual([]);
  });

  it('샘플은 계정 저장소·서버 업로드에서 계속 빠진다', () => {
    usePortfolioStore.getState().loadGuestDemo();
    const persisted = usePortfolioStore.persist.getOptions().partialize!(usePortfolioStore.getState()) as { stocks: PortfolioStocks };
    expect(persisted.stocks.investing).toEqual([]);
    expect(stripLocalOnlyStocks(usePortfolioStore.getState().stocks).investing).toEqual([]);
  });

  it('샘플이 켜진 상태에서 새로고침하면 샘플은 사라지고 비로그인 관심 종목만 남는다', () => {
    addToWatchlist({ symbol: 'NVDA' });
    usePortfolioStore.getState().loadGuestDemo();
    reloadAsGuest();
    expect(usePortfolioStore.getState().stocks.investing).toEqual([]);
    expect(usePortfolioStore.getState().stocks.watching.map(s => s.symbol)).toEqual(['NVDA']);
  });
});

describe('보유 기록은 계속 로그인 필요', () => {
  it('비로그인의 기록 쓰기 검사는 여전히 로그인을 요구한다', () => {
    expect(portfolioWriteBlockReason(usePortfolioStore.getState())).toBe('login');
    expect(requirePortfolioWriteAccess()).toBe(false);
    expect(dispatchEvent.mock.calls[0][0].type).toBe('open-login');
  });

  it('비로그인 관심 항목은 보유로 바꾸거나 옮기거나 메모를 남길 수 없다', () => {
    addToWatchlist({ symbol: 'NVDA' });
    const before = usePortfolioStore.getState().stocks;
    usePortfolioStore.getState().updateStock('watching', 0, { avgCost: 100, shares: 3 });
    usePortfolioStore.getState().updateStock('watching', 0, { notes: [{ text: 'x', emoji: '', date: '2026-12-11' }] });
    usePortfolioStore.getState().moveStock('watching', 0, 'investing');
    expect(usePortfolioStore.getState().stocks).toBe(before);
  });

  it('guestWatch 표시로 보유·매도 목록에 넣을 수 없다', () => {
    usePortfolioStore.getState().addStock('investing', { symbol: 'NVDA', avgCost: 10, shares: 1, targetReturn: 0, guestWatch: true });
    usePortfolioStore.getState().addStock('sold', { symbol: 'NVDA', avgCost: 10, shares: 1, targetReturn: 0, guestWatch: true });
    expect(usePortfolioStore.getState().stocks).toEqual(EMPTY);
    expect(storage.getItem(GUEST_WATCHLIST_KEY)).toBeNull();
  });

  it('로그인 상태의 관심 추가는 기존처럼 쓰기 가능 상태를 확인한다', () => {
    usePortfolioStore.setState({ ...SIGNED_IN, portfolioCloudLoadStatus: 'loading' });
    expect(addToWatchlist({ symbol: 'NVDA' })).toBe('blocked');
    expect(alert).toHaveBeenCalled();
    usePortfolioStore.setState({ portfolioCloudLoadStatus: 'ready' });
    expect(addToWatchlist({ symbol: 'NVDA' })).toBe('added');
    expect(usePortfolioStore.getState().stocks.watching[0]).toEqual(expect.objectContaining({ symbol: 'NVDA', shares: 0 }));
    expect(usePortfolioStore.getState().stocks.watching[0].guestWatch).toBeUndefined();
    expect(storage.getItem(GUEST_WATCHLIST_KEY)).toBeNull();
  });
});
