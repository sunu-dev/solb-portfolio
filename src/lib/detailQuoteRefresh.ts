/**
 * 종목 상세의 장중 시세 자동 갱신 — 언제 다시 받을지 정하는 순수 함수.
 *
 * - 해당 시장의 정규장 중에만 30초 간격(홈 시세 줄의 refreshInterval 기본값과 같음).
 * - 탭이 가려져 있거나, 이전 요청이 아직 끝나지 않았으면 건너뛴다.
 * - 보유·관심 목록에 있어 홈 자동 갱신(useAutoRefresh)이 이미 같은 종목을 받고 있으면 중복 요청하지 않는다.
 * - 정규장이 끝난 뒤에는 마감 가격을 담기 위해 한 번만 더 받고 멈춘다.
 */
import type { QuoteData } from '@/config/constants';
import { getKrMarketLabel } from '@/utils/krMarketLabel';
import { getUsTradingSession } from '@/utils/usTradingSession';
import type { StockCurrency } from '@/utils/stockCurrency';

export const DETAIL_QUOTE_REFRESH_MS = 30_000;

/** KRX 정규장(09:00–15:30 한국 시간) 또는 미국 정규장(조기 종료 반영). 휴장일·주말·일정 미확인은 false. */
export function isRegularSessionOpen(currency: StockCurrency, now: Date): boolean {
  return currency === 'KRW' ? getKrMarketLabel(now).accent === 'live' : getUsTradingSession(now).phase === 'open';
}

export interface DetailQuoteTickInput {
  visible: boolean;
  sessionOpen: boolean;
  /** 직전 판단 때 정규장이었는지 — 마감 직후 한 번 더 받기 위한 표시. */
  wasOpen: boolean;
  coveredByWorkspace: boolean;
  inFlight: boolean;
  lastFetchedAt: number;
  now: number;
}

export function nextDetailQuoteTick(input: DetailQuoteTickInput): { fetch: boolean; wasOpen: boolean } {
  if (input.coveredByWorkspace) return { fetch: false, wasOpen: input.sessionOpen };
  const due = input.now - input.lastFetchedAt >= DETAIL_QUOTE_REFRESH_MS - 1000;
  const wanted = input.sessionOpen || input.wasOpen;
  if (!wanted || !input.visible || input.inFlight || !due) {
    // 가려진 채로 장이 끝나면 wasOpen을 유지해, 다시 보일 때 마감 가격을 한 번 받는다.
    return { fetch: false, wasOpen: input.sessionOpen || input.wasOpen };
  }
  return { fetch: true, wasOpen: input.sessionOpen };
}

/** 공급자 폴백이 더 오래된 시세를 돌려주면 보던 값을 되돌리지 않는다. */
export function isNewerOrSameQuote(previous: Pick<QuoteData, 't'> | undefined, next: Pick<QuoteData, 't'>): boolean {
  if (!previous || !Number.isFinite(previous.t) || !previous.t || !Number.isFinite(next.t) || !next.t) return true;
  const ms = (t: number) => t < 1e12 ? t * 1000 : t;
  return ms(next.t) >= ms(previous.t);
}
