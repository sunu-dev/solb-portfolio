import type { PortfolioStocks, StockItem } from '@/config/constants';

/**
 * 비로그인 관심 종목 — 이 브라우저에만 저장한다 (2026-12-11).
 *
 * 격리 설계 (체험 샘플 demo:true와 같은 원칙, 별도 표시 guestWatch:true):
 * ① 저장소 분리: 계정 기록(solb-portfolio-storage)과 다른 키에 종목 코드·이름만 둔다. 이 키는
 *    USER_STORAGE_KEYS에 없어서 비로그인 시작 정리와 로그인 직전 정리에 지워지지 않고, 로그인 후
 *    한 번 묻는 "내 계정에 추가할까요?" 선택이 끝나면 지운다. 로그아웃·계정 전환에서도 지운다.
 * ② 화면 표시: 비로그인 동안에만 portfolioStore의 관심 목록에 guestWatch:true로 넣어 시세·소식을
 *    그대로 쓴다. partialize와 서버 저장(stripLocalOnlyStocks)에서 빠지고, 로그인하면 바로 걷어낸다.
 * ③ 서버 전송 없음: 이 모듈은 네트워크를 쓰지 않는다. 계정으로 옮길 때는 사용자가 고른 뒤
 *    일반 추가 경로(addStock)로 새 항목을 만든다(guestWatch 표시 없음).
 */
export const GUEST_WATCHLIST_KEY = 'joobi_guest_watchlist_v1';
export const GUEST_WATCHLIST_LIMIT = 50;
export const GUEST_WATCHLIST_NOTE = '이 브라우저에만 저장돼요 · 로그인하면 기기 간에 이어져요';

export interface GuestWatchEntry {
  symbol: string;
  name?: string;
  addedAt: string;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function normalizeSymbol(symbol: unknown): string | null {
  if (typeof symbol !== 'string') return null;
  const s = symbol.trim().toUpperCase();
  // 종목 코드 형태만 허용(예: AAPL, BRK.B, 005930.KS). 저장소를 직접 고친 값은 버린다.
  return /^[A-Z0-9][A-Z0-9.\-^=]{0,19}$/.test(s) ? s : null;
}

/** 저장된 목록을 읽는다. 깨졌거나 읽을 수 없으면 빈 목록. */
export function readGuestWatchlist(storage: StorageLike | null = defaultStorage()): GuestWatchEntry[] {
  if (!storage) return [];
  let raw: string | null = null;
  try { raw = storage.getItem(GUEST_WATCHLIST_KEY); } catch { return []; }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { items?: unknown };
    if (!Array.isArray(parsed?.items)) return [];
    const seen = new Set<string>();
    const items: GuestWatchEntry[] = [];
    for (const item of parsed.items as Array<Record<string, unknown>>) {
      const symbol = normalizeSymbol(item?.symbol);
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : undefined;
      const addedAt = typeof item.addedAt === 'string' ? item.addedAt : '';
      items.push({ symbol, ...(name ? { name } : {}), addedAt });
      if (items.length >= GUEST_WATCHLIST_LIMIT) break;
    }
    return items;
  } catch { return []; }
}

function write(storage: StorageLike | null, items: GuestWatchEntry[]): boolean {
  if (!storage) return false;
  try {
    if (!items.length) storage.removeItem(GUEST_WATCHLIST_KEY);
    else storage.setItem(GUEST_WATCHLIST_KEY, JSON.stringify({ v: 1, items }));
    return true;
  } catch { return false; }
}

/** 다른 탭의 변경을 덮지 않도록 매번 저장소를 다시 읽고 고친다. 저장 실패면 false. */
export function addGuestWatchEntry(entry: { symbol: string; name?: string }, storage: StorageLike | null = defaultStorage()): boolean {
  const symbol = normalizeSymbol(entry.symbol);
  if (!symbol) return false;
  const items = readGuestWatchlist(storage);
  if (items.some(item => item.symbol === symbol)) return true;
  if (items.length >= GUEST_WATCHLIST_LIMIT) return false;
  const name = entry.name?.trim().slice(0, 80);
  return write(storage, [...items, { symbol, ...(name ? { name } : {}), addedAt: new Date().toISOString() }]);
}

export function removeGuestWatchEntry(symbol: string, storage: StorageLike | null = defaultStorage()): boolean {
  const target = normalizeSymbol(symbol);
  if (!target) return false;
  return write(storage, readGuestWatchlist(storage).filter(item => item.symbol !== target));
}

export function clearGuestWatchlist(storage: StorageLike | null = defaultStorage()): void {
  try { storage?.removeItem(GUEST_WATCHLIST_KEY); } catch { /* 차단된 저장소 */ }
}

/** 화면 표시용 관심 항목. 보유 정보는 언제나 0이다. */
export function guestWatchStock(entry: Pick<GuestWatchEntry, 'symbol' | 'name'>): StockItem {
  return {
    symbol: entry.symbol,
    ...(entry.name ? { name: entry.name } : {}),
    avgCost: 0, shares: 0, targetReturn: 0, buyBelow: 0,
    guestWatch: true,
  };
}

/** 이 브라우저에만 있는 항목(체험 샘플·비로그인 관심)을 뺀다. 서버 저장·로컬 계정 저장 직전에 쓴다. */
export function stripLocalOnlyStocks(stocks: PortfolioStocks): PortfolioStocks {
  const keep = (s: StockItem) => !s.demo && !s.guestWatch;
  return {
    investing: (stocks.investing ?? []).filter(keep),
    watching: (stocks.watching ?? []).filter(keep),
    sold: (stocks.sold ?? []).filter(keep),
  };
}

/** 비로그인 관심 항목만 뺀다(알림 계산용 — 비로그인에게는 알림을 만들지 않는다). */
export function withoutGuestWatch(stocks: PortfolioStocks): PortfolioStocks {
  return {
    investing: (stocks.investing ?? []).filter(s => !s.guestWatch),
    watching: (stocks.watching ?? []).filter(s => !s.guestWatch),
    sold: (stocks.sold ?? []).filter(s => !s.guestWatch),
  };
}
