import { usePortfolioStore } from '@/store/portfolioStore';
import { portfolioWriteBlockReason, requirePortfolioWriteAccess } from '@/lib/portfolioWriteAccess';
import { clearGuestWatchlist, readGuestWatchlist, type GuestWatchEntry } from '@/lib/guestWatchlist';
import { addToWatchlist, isGuestWatchMode } from '@/lib/watchlistAccess';

const ACCOUNT_STOCK_LIMIT = 50;

export interface GuestWatchTransferResult {
  added: string[];
  /** 계정에 이미 보유·관심으로 있는 종목 */
  alreadyInAccount: string[];
  /** 계정 종목 수 한도(50개) 때문에 넣지 못한 종목 */
  overLimit: string[];
}

/** 로그인한 계정이 지금 바로 기록을 바꿀 수 있는 상태인가(선택 창을 보여줄 조건). */
export function canOfferGuestWatchlist(state = usePortfolioStore.getState()): boolean {
  return !isGuestWatchMode(state)
    && !!state.portfolioOwnerId
    && state.portfolioCloudLoadStatus === 'ready'
    && portfolioWriteBlockReason(state) === null;
}

/**
 * "추가": 사용자가 고른 경우에만 이 브라우저의 비로그인 관심 종목을 로그인 계정의 관심 목록에
 * 일반 추가 경로(addToWatchlist → addStock)로 넣는다. 끝나면 이 브라우저의 목록을 지운다.
 * 계정이 아직 기록을 바꿀 수 없으면(불러오는 중·충돌 등) 아무것도 지우지 않고 null.
 */
export function addGuestWatchlistToAccount(entries: GuestWatchEntry[] = readGuestWatchlist()): GuestWatchTransferResult | null {
  const state = usePortfolioStore.getState();
  if (isGuestWatchMode(state) || !state.portfolioOwnerId) return null;
  if (portfolioWriteBlockReason(state) !== null) {
    requirePortfolioWriteAccess();
    return null;
  }
  const result: GuestWatchTransferResult = { added: [], alreadyInAccount: [], overLimit: [] };
  const inAccount = new Set([...state.stocks.investing, ...state.stocks.watching].map(s => s.symbol.toUpperCase()));
  let room = ACCOUNT_STOCK_LIMIT
    - state.stocks.investing.length - state.stocks.watching.length - state.stocks.sold.length;
  for (const entry of entries) {
    if (inAccount.has(entry.symbol)) { result.alreadyInAccount.push(entry.symbol); continue; }
    if (room <= 0) { result.overLimit.push(entry.symbol); continue; }
    const outcome = addToWatchlist({ symbol: entry.symbol, name: entry.name });
    if (outcome === 'added') { result.added.push(entry.symbol); room -= 1; inAccount.add(entry.symbol); }
    else if (outcome === 'exists') result.alreadyInAccount.push(entry.symbol);
    // 도중에 계정 기록이 잠기면 남은 목록을 지우지 않는다(다음 방문 때 다시 묻고, 이미 넣은 종목은 건너뛴다).
    else return result.added.length ? result : null;
  }
  clearGuestWatchlist();
  return result;
}

/** "그대로 두기": 계정에는 아무것도 넣지 않고 이 브라우저의 비로그인 목록을 지운다. */
export function keepAccountWithoutGuestWatchlist(): void {
  clearGuestWatchlist();
}
