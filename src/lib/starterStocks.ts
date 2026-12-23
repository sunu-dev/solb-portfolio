import { usePortfolioStore } from '@/store/portfolioStore';
import { ECON_EDUCATION, RATE_STORIES, type ImpactStory } from '@/lib/economicEducation';
import { recentResults, type EconomicEvent } from '@/lib/economicEvents';
import { addGuestWatchlistToAccount } from '@/lib/guestWatchlistTransfer';
import { portfolioWriteBlockReason } from '@/lib/portfolioWriteAccess';
import type { GlanceQuote } from '@/lib/stockGlance';
import type { StockPick } from '@/lib/stockPicks';

/** 첫 안내(OnboardingStart)의 저장·계산. 화면과 떼어 시험한다. */
export interface StarterStock extends StockPick { held?: { avgCost: number; shares: number } }
export type StarterSaveResult = { ok: true; holding: number; watching: number } | { ok: false; message: string };

/**
 * 고른 종목을 로그인 계정에 담는다. 산 가격과 수량을 적은 종목은 보유로, 나머지는 관심으로 간다.
 * 계정 기록을 지금 바꿀 수 없으면 아무것도 넣지 않고 이유를 돌려준다. 성공하면 이 브라우저의 비로그인 목록도 정리된다.
 * 달러 종목의 매수 환율은 묻지 않았으므로 비워 둔다(지금 환율로 채우면 없던 과거 환율이 생긴다).
 */
export function saveStarterStocks(stocks: readonly StarterStock[]): StarterSaveResult {
  const state = usePortfolioStore.getState();
  const blocked = portfolioWriteBlockReason(state);
  if (blocked) return { ok: false, message: blocked === 'login' ? '로그인이 풀렸어요. 다시 로그인한 뒤 담아 주세요.' : blocked };
  const owned = new Set(state.stocks.investing.map(stock => stock.symbol.toUpperCase()));
  let holding = 0;
  for (const { symbol, name, held } of stocks) {
    if (!held || owned.has(symbol.toUpperCase())) continue;
    state.addStock('investing', { symbol, name, avgCost: held.avgCost, shares: held.shares, targetReturn: 0, buyBelow: 0 });
    owned.add(symbol.toUpperCase());
    holding += 1;
  }
  const watching = addGuestWatchlistToAccount(stocks.filter(stock => !stock.held).map(({ symbol, name }) => ({ symbol, name, addedAt: '' })));
  if (!watching) return { ok: false, message: '종목을 모두 담지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  return { ok: true, holding, watching: watching.added.length };
}

/** 적는 동안 세 자리마다 쉼표를 넣는다. 숫자와 소수점 하나만 남긴다. */
export function formatAmountInput(text: string): string {
  const raw = text.replace(/[^\d.]/g, '');
  const dot = raw.indexOf('.');
  const whole = (dot < 0 ? raw : raw.slice(0, dot)).replace(/^0+(?=\d)/, '').slice(0, 12);
  const grouped = whole ? Number(whole).toLocaleString('en-US') : dot < 0 ? '' : '0';
  return dot < 0 ? grouped : `${grouped}.${raw.slice(dot + 1).replace(/\./g, '').slice(0, 6)}`;
}

/** 0보다 큰 숫자만 값으로 본다. */
export function parseAmountInput(text: string): number | null {
  const value = Number(text.replace(/,/g, ''));
  return text.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

export interface StarterPosition { value: number; diff: number; diffPct: number; sinceClose: number }

/** 적은 가격과 수량으로 본 지금 금액. 수수료·세금·환율은 넣지 않는다. */
export function starterPosition(quote: GlanceQuote, avgCost: number, shares: number): StarterPosition {
  return {
    value: quote.price * shares,
    diff: (quote.price - avgCost) * shares,
    diffPct: (quote.price / avgCost - 1) * 100,
    sinceClose: quote.change * shares,
  };
}

/** 달러로 적어야 하는 칸에 원화를 적은 것 같은가. 국내 증권앱은 미국 주식 평균단가를 원화로도 보여 준다. */
export function looksLikeWon(quote: GlanceQuote, avgCost: number): boolean {
  return avgCost > 1000 && avgCost / quote.price >= 100;
}

export interface MarketStory { event: EconomicEvent; term: string; definition: string; steps: ImpactStory['steps'] }

/**
 * 종목을 고르기 어려운 사람에게 보여 줄 시장 이야기 하나 — 최근 7일 안에 결과가 나온 발표.
 * 결과 숫자가 없는 발표(결정문 공개만 확인된 경우)는 고르지 않는다. 금리 결정은 실제로 올렸는지 내렸는지에 맞는 설명을 쓴다.
 */
export function pickMarketStory(events: readonly EconomicEvent[], now: number): MarketStory | null {
  for (const event of recentResults([...events], now)) {
    if (event.kind === 'earnings' || event.kind === 'holiday' || !event.result?.actual) continue;
    const education = ECON_EDUCATION[event.kind];
    let steps = education.story.steps;
    if (event.kind === 'fomc') {
      const upper = (range?: string) => Number(range?.match(/([\d.]+)%$/)?.[1] ?? NaN);
      const next = upper(event.result.actual), before = upper(event.result.previous);
      if (!Number.isFinite(next) || !Number.isFinite(before)) continue;
      steps = RATE_STORIES[next > before ? 'up' : next < before ? 'down' : 'hold'].steps;
    }
    return { event, term: education.term, definition: education.definition, steps };
  }
  return null;
}
