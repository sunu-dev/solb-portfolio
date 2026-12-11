import { usePortfolioStore } from '@/store/portfolioStore';
import { requirePortfolioWriteAccess } from '@/lib/portfolioWriteAccess';
import { GUEST_WATCHLIST_LIMIT } from '@/lib/guestWatchlist';

/** 로그인 기록이 없는 비로그인 상태 — 관심 종목만 이 브라우저에 담을 수 있다. */
export function isGuestWatchMode(state = usePortfolioStore.getState()): boolean {
  return !state.portfolioOwnerId && state.portfolioCloudLoadStatus === 'guest';
}

export type WatchAddOutcome = 'added' | 'exists' | 'blocked';

/**
 * 관심 추가의 단일 입구(검색·종목 상세·AI촉·움직인 종목 등).
 * - 비로그인: 이 브라우저에만 저장(guestWatch). 로그인 창을 띄우지 않는다.
 * - 로그인: 기존과 같이 쓰기 가능 상태를 확인한 뒤 계정 관심 목록에 추가.
 * 보유(매수가·수량) 등록은 이 함수가 하지 않으며 계속 로그인이 필요하다.
 */
export function addToWatchlist(entry: { symbol: string; name?: string }): WatchAddOutcome {
  const state = usePortfolioStore.getState();
  const symbol = entry.symbol.trim().toUpperCase();
  if (!symbol) return 'blocked';
  if (isGuestWatchMode(state)) {
    const result = state.addGuestWatch({ symbol, name: entry.name });
    if (result === 'added' || result === 'exists') return result;
    if (typeof window !== 'undefined') {
      if (result === 'full') window.alert(`관심 종목은 이 브라우저에 ${GUEST_WATCHLIST_LIMIT}개까지 담을 수 있어요. 로그인하면 기기 간에 이어서 관리할 수 있어요.`);
      else if (result === 'storage-error') window.alert('이 브라우저에 관심 종목을 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인해주세요.');
      else window.dispatchEvent(new CustomEvent('open-login'));
    }
    return 'blocked';
  }
  if (state.stocks.watching.some(s => s.symbol.toUpperCase() === symbol)) return 'exists';
  if (!requirePortfolioWriteAccess()) return 'blocked';
  usePortfolioStore.getState().addStock('watching', {
    symbol, ...(entry.name ? { name: entry.name } : {}),
    avgCost: 0, shares: 0, targetReturn: 0, buyBelow: 0,
  });
  return 'added';
}
