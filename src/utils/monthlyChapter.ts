/**
 * Monthly Chapter — 30일 시즌으로 작동하는 투자 일지 척추.
 *
 * 핵심 철학 (전문가 회의 결과):
 *   "데이터는 같아도, 프레임/진행률/Streak를 매일 달리하면 뇌는 새 자극으로 처리한다."
 *
 * 매일 신선도 엔진 (P1~P4 우선순위):
 *   P1 — 희소·강력: 임계 돌파, 신고가, 최고/최악의 하루
 *   P2 — 행동 기반: streak 갱신, 거래 카운트
 *   P3 — 패턴 인식: 평균 대비 분위, 이번 달 평균 비교
 *   P4 — Fallback: 컨텍스트 리프레이밍 (30일 전 오늘 vs 지금) — 항상 존재
 */

import type {
  PortfolioStocks,
  QuoteData,
  CandleRaw,
  StockNote,
  StockItem,
  Broker,
} from '@/config/constants';
import { BROKER_LABELS, STOCK_KR } from '@/config/constants';
import { resolveUsdKrwState } from '@/utils/koreanNumber';
import {
  getSnapshotKrwTotals,
  isCanonicalKrwSnapshot,
  sameSnapshotScope,
  snapshotMatchesHoldings,
  type DailySnapshot,
} from '@/utils/dailySnapshot';
import {
  getStockCurrency,
  getStockIdentityKey,
  getYahooSymbolCandidates,
} from '@/utils/stockCurrency';
import {
  amountIn,
  holdingPrice,
  isRegisteredHolding,
  quoteCurrencyOf,
  type HoldingFx,
} from '@/utils/mergedHoldings';

// ─── Phase 결정 (D-카운트다운 라벨) ────────────────────────────────────────
//
// 이전 구현은 새 달 1~5일을 "이전 달 recap phase"로 보여줬음.
// → "5월 시작했는데 4월 챕터가 살아있다"는 UX 혼란.
// 변경: 새 달 1일부터 즉시 새 챕터. 지난달 회고는 ChapterShelf에서 접근.
// type은 backward compat 위해 유지하지만 'recap' 값은 더 이상 생성 안 됨.
export type ChapterPhase = 'progress' | 'closing' | 'recap';

export interface ChapterTime {
  /** 1~31. 오늘이 이번 달 며칠째 */
  dayOfMonth: number;
  /** 이번 달 말일 (일수) */
  lastDay: number;
  /** D-N (남은 일) */
  daysRemaining: number;
  /** 진행률 0~1 */
  progress: number;
  /** 1~25일 progress / 26~말일 closing */
  phase: ChapterPhase;
  /** "5월" 같은 현재 달 라벨 */
  monthLabel: string;
  /** 챕터 ID (YYYY-MM, 항상 현재 달) */
  chapterId: string;
  /** 새 달 첫 7일이면 true — "지난달 회고 보기" CTA 노출 트리거 */
  isFreshMonth: boolean;
  /** 지난달 chapterId — isFreshMonth일 때 ChapterShelf 진입점으로 사용 */
  previousChapterId: string;
  /** P1-3 — 챕터 마무리 카운트다운 강화: 7일 이내 남았는지 */
  isFinalWeek: boolean;
}

export function computeChapterTime(now: Date = new Date()): ChapterTime {
  const dayOfMonth = now.getDate();
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const isLastWeek = dayOfMonth >= lastDay - 4;
  const daysRemaining = lastDay - dayOfMonth;

  const phase: ChapterPhase = isLastWeek ? 'closing' : 'progress';

  const monthLabel = now.toLocaleDateString('ko-KR', { month: 'long' });
  const chapterId = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  // 지난달 chapterId — 새 달 첫 7일 동안 회고 진입점으로 노출
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousChapterId = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;

  return {
    dayOfMonth,
    lastDay,
    daysRemaining,
    progress: dayOfMonth / lastDay,
    phase,
    monthLabel,
    chapterId,
    isFreshMonth: dayOfMonth <= 7,
    previousChapterId,
    // P1-3 — D-7 카운트다운: closing(4일 이내)보다 더 일찍 알림 시작
    isFinalWeek: daysRemaining >= 0 && daysRemaining <= 7,
  };
}


// ─── 가격 변화 계산 — 이번 달 기록·회고·책장·기간 차트 공통 ─────────────────
//
// 2026-12-02 재점검 P-10c: 이번 달 손익을 '자료가 있는 종목의 가격 변화 ÷ 전체 보유 원금'으로 나눠
// 두 종목 중 한 종목만 자료가 있으면 +10%가 +1.0%로 보였다. 기준가를 '이달 첫 종가'로 잡아 첫 거래일의
// 움직임도 빠졌고, 같은 기간을 화면마다 다른 식으로 계산했다.
//
// 공통 규칙
//  - 기준가: 비교 시작 직전의 마지막 종가(달이면 전달 마지막 거래일 종가).
//  - 금액: Σ (끝 가격 − 기준가) × 보유 수량. 원화는 현재 환율로 환산하고, 환율을 모르면 다른 통화 종목은 뺀다.
//  - 비율: 금액 ÷ 같은 종목들의 Σ (기준가 × 보유 수량). 전체 보유의 원금으로 나누지 않는다.
//  - 보유 수량은 계산에 쓴 날의 수량이다. 그사이 사고판 내역과 입출금은 반영하지 않는다.
//  - 일부 종목만 자료가 있으면 '전체 N개 중 M개 종목 기준'을 함께 밝힌다.

/** 홈 '최근 7일·31일'과 같은 기준 — 자료가 있는 종목이 절반 미만이면 숫자를 만들지 않는다. */
export const MIN_PRICE_CHANGE_COVERAGE = 0.5;

const dayFormatters = new Map<string, Intl.DateTimeFormat>();
function dayIn(timeZone: string, ms: number): string {
  let formatter = dayFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayFormatters.set(timeZone, formatter);
  }
  return formatter.format(ms);
}

/** 거래소 시간대 — 한국 종목은 서울, 그 밖은 뉴욕. */
export function exchangeTimeZone(symbol: string): 'Asia/Seoul' | 'America/New_York' {
  return getStockCurrency(symbol) === 'KRW' ? 'Asia/Seoul' : 'America/New_York';
}

/** 일봉의 거래일(거래소 현지 날짜). 한국·미국 일봉 시각이 달라도 같은 거래일로 묶인다. */
export function candleTradingDay(symbol: string, seconds: number): string {
  return dayIn(exchangeTimeZone(symbol), seconds * 1000);
}

/** 그 종목 거래소의 오늘 날짜. */
export function exchangeToday(symbol: string, nowMs: number): string {
  return dayIn(exchangeTimeZone(symbol), nowMs);
}

/** 한국 시간 기준 날짜(YYYY-MM-DD). */
export function kstDay(ms: number): string {
  return dayIn('Asia/Seoul', ms);
}

/** 한국 시간 기준 달 ID(YYYY-MM). */
export function kstChapterId(ms: number): string {
  return kstDay(ms).slice(0, 7);
}

/** 달의 첫날·마지막 날·다음 달 첫날(YYYY-MM-DD). */
export function monthDays(chapterId: string): { first: string; last: string; next: string } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(chapterId);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const next = new Date(Date.UTC(year, month, 1));
  return {
    first: `${chapterId}-01`,
    last: `${chapterId}-${String(lastDay).padStart(2, '0')}`,
    next: `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`,
  };
}

export function previousChapterIdOf(chapterId: string): string | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(chapterId);
  if (!match) return null;
  const previous = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 'M월 D일' (YYYY-MM-DD → 사람이 읽는 날짜). */
export function koreanDayLabel(day: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(day);
  return match ? `${Number(match[1])}월 ${Number(match[2])}일` : day;
}

/** 저장된 일봉 중 같은 종목(한국 코드 별칭 포함)의 것. */
export function candlesFor(rawCandles: Record<string, CandleRaw>, symbol: string): CandleRaw | undefined {
  const direct = rawCandles[symbol] ?? rawCandles[symbol.trim().toUpperCase()];
  if (direct?.t?.length) return direct;
  const identity = getStockIdentityKey(symbol);
  for (const [key, candles] of Object.entries(rawCandles)) {
    if (candles?.t?.length && getStockIdentityKey(key) === identity) return candles;
  }
  return direct;
}

const validClose = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** day보다 앞선 거래일의 마지막 종가. */
export function closeBeforeDay(symbol: string, candles: CandleRaw | undefined, day: string): number | null {
  if (!candles?.t?.length || !candles?.c?.length) return null;
  for (let i = candles.t.length - 1; i >= 0; i -= 1) {
    if (!validClose(candles.c[i])) continue;
    if (candleTradingDay(symbol, candles.t[i]) < day) return candles.c[i];
  }
  return null;
}

/** day 당일까지의 마지막 종가와 그 거래일. */
export function closeOnOrBeforeDay(symbol: string, candles: CandleRaw | undefined, day: string): { close: number; day: string } | null {
  if (!candles?.t?.length || !candles?.c?.length) return null;
  for (let i = candles.t.length - 1; i >= 0; i -= 1) {
    if (!validClose(candles.c[i])) continue;
    const tradingDay = candleTradingDay(symbol, candles.t[i]);
    if (tradingDay <= day) return { close: candles.c[i], day: tradingDay };
  }
  return null;
}

/** 기준 시각(초)까지의 마지막 종가 — 홈 '최근 7일·31일'의 비교 기준과 같다. */
export function closeAtOrBefore(candles: CandleRaw | undefined, seconds: number): number | null {
  if (!candles?.t?.length || !candles?.c?.length) return null;
  for (let i = candles.t.length - 1; i >= 0; i -= 1) {
    if (candles.t[i] <= seconds) return validClose(candles.c[i]) ? candles.c[i] : null;
  }
  return null;
}

export interface PriceChangeHolding {
  symbol: string;
  shares: number;
  broker?: Broker;
}

export interface PriceChangeRow {
  holding: PriceChangeHolding;
  /** 종목 가격 변화율(상장 통화 기준) */
  pct: number;
  amountKrw: number;
  baseKrw: number;
}

export interface PriceChange {
  /** Σ (끝 가격 − 기준가) × 수량, 원화 */
  amountKrw: number;
  /** Σ 기준가 × 수량, 원화 — 같은 종목들만 */
  baseKrw: number;
  /** amountKrw ÷ baseKrw × 100 */
  pct: number;
  /** 계산에 들어간 보유 수 */
  covered: number;
  /** 수량이 있는 보유 수 */
  total: number;
  rows: PriceChangeRow[];
}

/** 공통 가격 변화. 기준가·끝 가격을 모두 알고 원화로 바꿀 수 있는 보유만 계산에 넣는다. */
export function priceChange(
  holdings: ReadonlyArray<PriceChangeHolding>,
  start: (holding: PriceChangeHolding) => number | null,
  end: (holding: PriceChangeHolding) => number | null,
  fx: HoldingFx,
): PriceChange | null {
  const eligible = holdings.filter(holding => Number.isFinite(holding.shares) && holding.shares > 0);
  if (!eligible.length) return null;
  let amountKrw = 0;
  let baseKrw = 0;
  const rows: PriceChangeRow[] = [];
  for (const holding of eligible) {
    const startPrice = start(holding);
    const endPrice = end(holding);
    if (!validClose(startPrice) || !validClose(endPrice)) continue;
    // 시세는 상장 시장 통화다 — 기록 통화(currency)는 매입가 단위라 붙이지 않는다.
    const currency = quoteCurrencyOf(holding.symbol);
    const base = amountIn(startPrice * holding.shares, currency, 'KRW', fx);
    const now = amountIn(endPrice * holding.shares, currency, 'KRW', fx);
    if (base === null || now === null || !(base > 0)) continue;
    amountKrw += now - base;
    baseKrw += base;
    rows.push({ holding, pct: ((endPrice - startPrice) / startPrice) * 100, amountKrw: now - base, baseKrw: base });
  }
  if (!rows.length || !(baseKrw > 0)) return null;
  return { amountKrw, baseKrw, pct: (amountKrw / baseKrw) * 100, covered: rows.length, total: eligible.length, rows };
}

/** '전체 3개 중 2개 종목 기준' — 일부 종목만 계산에 들어갔을 때만. */
export function coverageNote(covered: number, total: number): string | null {
  return covered < total ? `전체 ${total}개 중 ${covered}개 종목 기준` : null;
}

export type MonthEnd =
  /** 지금 시세(진행 중인 달) */
  | { kind: 'live'; quotes: Record<string, unknown> }
  /** 각 거래소의 오늘보다 앞선 마지막 종가(어제 장 마감 기준) */
  | { kind: 'previous-close'; nowMs: number }
  /** 그 달 마지막 거래일 종가(끝난 달) */
  | { kind: 'closed' };

/** 한 달의 가격 변화 — 전달 마지막 거래일 종가부터. */
export function monthPriceChange(input: {
  chapterId: string;
  holdings: ReadonlyArray<PriceChangeHolding>;
  rawCandles: Record<string, CandleRaw>;
  fx: HoldingFx;
  end: MonthEnd;
}): PriceChange | null {
  const days = monthDays(input.chapterId);
  if (!days) return null;
  const candles = (symbol: string) => candlesFor(input.rawCandles, symbol);
  const { end } = input;
  return priceChange(
    input.holdings,
    holding => closeBeforeDay(holding.symbol, candles(holding.symbol), days.first),
    holding => {
      if (end.kind === 'live') return holdingPrice(holding.symbol, end.quotes);
      if (end.kind === 'previous-close') {
        return closeBeforeDay(holding.symbol, candles(holding.symbol), exchangeToday(holding.symbol, end.nowMs));
      }
      const last = closeOnOrBeforeDay(holding.symbol, candles(holding.symbol), days.last);
      return last && last.day >= days.first ? last.close : null;
    },
    input.fx,
  );
}

/** 최근 N일 가격 변화 — 홈 '최근 7일·31일'과 같은 규칙(N일 전 시각까지의 마지막 종가 → 지금 시세). */
export function periodPriceChange(input: {
  holdings: ReadonlyArray<PriceChangeHolding>;
  rawCandles: Record<string, CandleRaw>;
  quotes: Record<string, unknown>;
  fx: HoldingFx;
  nowMs: number;
  days: number;
}): PriceChange | null {
  const cutoff = input.nowMs / 1000 - input.days * 86400;
  return priceChange(
    input.holdings,
    holding => closeAtOrBefore(candlesFor(input.rawCandles, holding.symbol), cutoff),
    holding => holdingPrice(holding.symbol, input.quotes),
    input.fx,
  );
}

/** 홈과 같은 보유 범위 — 등록한 보유가 있으면 그것만, 없을 때만 체험용 샘플을 쓴다. */
export function chapterHoldings(investingRows: ReadonlyArray<StockItem> | undefined): { holdings: StockItem[]; sample: boolean } {
  const investing = investingRows || [];
  const registered = investing.filter(isRegisteredHolding);
  if (registered.length) return { holdings: registered, sample: false };
  const demo = investing.filter(stock => stock.demo && Number.isFinite(stock.shares) && stock.shares > 0);
  return { holdings: demo, sample: demo.length > 0 };
}

export function stockDisplayName(symbol: string): string {
  return getYahooSymbolCandidates(symbol).map(candidate => STOCK_KR[candidate]).find(Boolean) ?? STOCK_KR[symbol] ?? symbol;
}

export interface ChapterMover {
  symbol: string;
  pctReturn: number;
  absReturn: number;
}

/** 가격이 가장 많이 오른 종목(모두 내렸으면 가장 적게 내린 종목). 여러 계좌의 같은 종목은 하나로 센다. */
export function topMover(rows: ReadonlyArray<PriceChangeRow>): ChapterMover | null {
  const merged = new Map<string, ChapterMover>();
  for (const row of rows) {
    const key = getStockIdentityKey(row.holding.symbol);
    const previous = merged.get(key);
    merged.set(key, previous
      ? { ...previous, absReturn: previous.absReturn + row.amountKrw }
      : { symbol: row.holding.symbol, pctReturn: row.pct, absReturn: row.amountKrw });
  }
  return [...merged.values()].sort((a, b) => b.pctReturn - a.pctReturn)[0] ?? null;
}

/** 가격 변화 1위의 이름표 — 모두 내린 달에는 '가장 적게 내린 종목'. */
export function moverLabel(pctReturn: number): string {
  return pctReturn < 0 ? '가장 적게 내린 종목' : '가장 많이 오른 종목';
}

export interface ChapterBestDay {
  date: string;
  absChange: number;
  pctChange: number;
}

/**
 * 이 달 기록 중 평가금액이 가장 많이 늘어난 날. 앞뒤 기록의 보유 종목·수량이 다르면 매수·매도가 섞여
 * 가격 변화로 볼 수 없으므로 비교하지 않는다.
 */
export function bestRecordedDay(snapshots: ReadonlyArray<DailySnapshot>, firstDay: string, lastDay: string): ChapterBestDay | null {
  const monthSnaps = snapshots
    .filter(isCanonicalKrwSnapshot)
    .filter(snapshot => snapshot.date >= firstDay && snapshot.date <= lastDay)
    .sort((a, b) => a.date.localeCompare(b.date));
  let best: ChapterBestDay | null = null;
  for (let i = 1; i < monthSnaps.length; i += 1) {
    const before = monthSnaps[i - 1];
    const after = monthSnaps[i];
    // 평가액 집계 범위(매수가가 빈 보유 포함 여부)나 보유 구성이 바뀐 날은 가격 변화로 비교하지 않는다.
    if (!sameSnapshotScope(before, after) || !snapshotMatchesHoldings(before, after.stocks || [])) continue;
    const previous = getSnapshotKrwTotals(before)?.totalValueKrw ?? 0;
    const current = getSnapshotKrwTotals(after)?.totalValueKrw ?? 0;
    if (!(previous > 0)) continue;
    const change = current - previous;
    if (!best || change > best.absChange) best = { date: after.date, absChange: change, pctChange: (change / previous) * 100 };
  }
  return best;
}

const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

// ─── 챕터 회고 자연어 자동 생성 (P1-3) ─────────────────────────────────────

export interface ChapterRecap {
  headline: string;       // 한 줄 요약 (큰 글씨)
  bullets: string[];      // 3~5개 세부 사실
  emoji: string;          // 분위기 이모지
  tone: 'gain' | 'loss' | 'flat';
}

/**
 * 챕터 통계 → 자연어 회고. 월말 D-7부터 미리 보여줄 수 있음.
 * 숫자는 '이번 달 가격 변화'(위 공통 규칙) 하나만 쓴다.
 */
export function buildChapterRecap(stats: ChapterStats, time: ChapterTime): ChapterRecap {
  const { totalPctReturn, totalAbsReturn, champion, bestDay, notesThisMonth, memoStreak } = stats;
  const isGain = totalPctReturn >= 0;
  const isFlat = Math.abs(totalPctReturn) < 0.5;

  const tone: ChapterRecap['tone'] = isFlat ? 'flat' : isGain ? 'gain' : 'loss';
  const emoji = isFlat ? '🧘' : isGain ? '🌱' : '🍂';

  let headline: string;
  if (isFlat) {
    headline = `${time.monthLabel} 챕터는 차분한 한 달이었어요`;
  } else if (isGain) {
    headline = totalPctReturn >= 5
      ? `${time.monthLabel} 챕터는 빛난 달이었어요`
      : `${time.monthLabel} 챕터는 한 걸음 전진한 달이었어요`;
  } else {
    headline = totalPctReturn <= -5
      ? `${time.monthLabel} 챕터는 힘들었지만 배움이 큰 달이었어요`
      : `${time.monthLabel} 챕터는 조정이 있었지만 견뎌낸 달이었어요`;
  }

  const bullets: string[] = [];
  const coverage = coverageNote(stats.coveredCount, stats.holdingCount);

  if (!isFlat) {
    bullets.push(`이번 달 가격 변화 ${signed(totalPctReturn, 1)}% (${totalAbsReturn >= 0 ? '+' : '-'}₩${Math.abs(totalAbsReturn).toLocaleString('ko-KR', { maximumFractionDigits: 0 })})${coverage ? ` · ${coverage}` : ''}`);
  } else {
    bullets.push('이번 달 가격 변화는 크지 않았어요');
  }

  if (champion && champion.pctReturn >= 1) {
    bullets.push(`🏆 가장 많이 오른 종목: ${stockDisplayName(champion.symbol)} ${signed(champion.pctReturn, 1)}%`);
  }

  // Phase B-2 — 증권사별 가격 변화 1위 (2개 이상 broker 발견 시)
  if (stats.brokerChampions && stats.brokerChampions.length >= 2) {
    const top2 = [...stats.brokerChampions]
      .sort((a, b) => b.pctReturn - a.pctReturn)
      .slice(0, 2);
    const summary = top2
      .map(c => `${c.brokerLabel} ${stockDisplayName(c.symbol)} ${signed(c.pctReturn, 1)}%`)
      .join(' · ');
    bullets.push(`🏦 증권사별로 가장 많이 오른 종목: ${summary}`);
  }

  if (bestDay && bestDay.pctChange >= 0.5) {
    bullets.push(`☀️ 평가금액이 가장 많이 늘어난 날: ${koreanDayLabel(bestDay.date)} (${signed(bestDay.pctChange, 1)}%)`);
  }

  if (notesThisMonth > 0) {
    bullets.push(`📝 메모 ${notesThisMonth}개${memoStreak >= 3 ? ` · 연속 ${memoStreak}일 작성` : ''}`);
  }

  if (time.daysRemaining > 0 && time.isFinalWeek) {
    bullets.push(`⏳ 챕터 마감 D-${time.daysRemaining}`);
  } else if (time.daysRemaining === 0) {
    bullets.push('🎬 오늘이 챕터 마지막 날');
  }

  return { headline, bullets, emoji, tone };
}

// ─── 챕터 통계 ─────────────────────────────────────────────────────────────
export interface ChapterStats {
  /** 이번 달 가격 변화(원화) — 지금 보유 수량 기준, 위 공통 규칙 */
  totalAbsReturn: number;
  /** 이번 달 가격 변화율 % — 같은 종목들의 기준가 대비 */
  totalPctReturn: number;
  /** 어제 장 마감 기준 같은 계산(같은 종목). 비교할 수 없으면 null */
  prevTotalAbsReturn: number | null;
  prevTotalPctReturn: number | null;
  /** 이번 달 가격이 가장 많이 오른 종목(모두 내렸으면 가장 적게 내린 종목) */
  champion: ChapterMover | null;
  /** Phase B-2 — 증권사별 가격 변화 1위 (broker 등록 종목 기준) */
  brokerChampions?: { broker: string; brokerLabel: string; symbol: string; pctReturn: number }[];
  /** 이번 달 기록 중 평가금액이 가장 많이 늘어난 날(보유 구성이 같은 날끼리) */
  bestDay: ChapterBestDay | null;
  /** 이번 달 작성된 메모 수 */
  notesThisMonth: number;
  /** 메모 streak (연속 작성 일수) */
  memoStreak: number;
  /** 계산에 들어간 보유 비율 0~1 */
  coverage: number;
  coveredCount: number;
  holdingCount: number;
  /** 등록한 보유가 없어 체험용 샘플로 계산했는지 */
  sample: boolean;
}

interface BuildStatsInput {
  stocks: PortfolioStocks;
  macroData: Record<string, QuoteData | unknown>;
  rawCandles: Record<string, CandleRaw>;
  snapshots: DailySnapshot[];
  now?: Date;
}

export function buildChapterStats(input: BuildStatsInput): ChapterStats | null {
  const { stocks, macroData, rawCandles, snapshots, now = new Date() } = input;
  const { holdings, sample } = chapterHoldings(stocks.investing);
  if (holdings.length === 0) return null;
  const time = computeChapterTime(now);
  const days = monthDays(time.chapterId);
  if (!days) return null;
  const quotes = macroData as Record<string, unknown>;
  const fx = resolveUsdKrwState(quotes);

  const change = monthPriceChange({
    chapterId: time.chapterId, holdings, rawCandles, fx, end: { kind: 'live', quotes },
  });
  if (!change || change.covered / change.total < MIN_PRICE_CHANGE_COVERAGE) return null;

  // 어제 장 마감 기준 — 같은 종목만 같은 방식으로. 종목 구성이 달라지면 비교하지 않는다.
  const previous = monthPriceChange({
    chapterId: time.chapterId,
    holdings: change.rows.map(row => row.holding),
    rawCandles, fx, end: { kind: 'previous-close', nowMs: now.getTime() },
  });
  const comparable = previous !== null && previous.covered === change.covered;

  const champion = topMover(change.rows);

  // Phase B-2 — broker별 가격 변화 1위 (2개 이상 broker 발견 시만)
  const brokerChampions: NonNullable<ChapterStats['brokerChampions']> = [];
  const brokers = Array.from(new Set(change.rows.map(row => row.holding.broker).filter((broker): broker is Broker => !!broker)));
  if (brokers.length >= 2) {
    for (const broker of brokers) {
      const top = topMover(change.rows.filter(row => row.holding.broker === broker));
      if (top) brokerChampions.push({ broker, brokerLabel: BROKER_LABELS[broker] || broker, symbol: top.symbol, pctReturn: top.pctReturn });
    }
  }

  const bestDay = bestRecordedDay(snapshots, days.first, days.last);

  // 이번 달 메모 + Streak (체험용 샘플 메모는 세지 않는다)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  monthStart.setHours(0, 0, 0, 0);
  let notesThisMonth = 0;
  const allNoteDates = new Set<string>();
  const allStocks = [...(stocks.investing || []), ...(stocks.watching || []), ...(stocks.sold || [])].filter(stock => !stock.demo);
  for (const stock of allStocks) {
    for (const note of (stock.notes || []) as StockNote[]) {
      const isoPart = note.date.split('_')[0];
      const noteDate = new Date(isoPart);
      if (isNaN(noteDate.getTime())) continue;
      const dateKey = noteDate.toISOString().split('T')[0];
      if (noteDate.getTime() >= monthStart.getTime()) notesThisMonth++;
      allNoteDates.add(dateKey);
    }
  }

  // Memo streak — 오늘부터 거꾸로 메모 작성된 연속 일수
  let memoStreak = 0;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  for (let i = 0; i < 365; i++) {
    const d = new Date(today.getTime() - i * 86400 * 1000);
    const key = d.toISOString().split('T')[0];
    if (allNoteDates.has(key)) memoStreak++;
    else if (i > 0) break; // 오늘 메모 없어도 OK, 어제부터 끊기면 종료
  }

  return {
    totalAbsReturn: change.amountKrw,
    totalPctReturn: change.pct,
    prevTotalAbsReturn: comparable ? previous.amountKrw : null,
    prevTotalPctReturn: comparable ? previous.pct : null,
    champion,
    bestDay,
    notesThisMonth,
    memoStreak,
    coverage: change.covered / change.total,
    coveredCount: change.covered,
    holdingCount: change.total,
    sample,
    brokerChampions: brokerChampions.length > 0 ? brokerChampions : undefined,
  };
}

// ─── 오늘의 한 줄 (P1~P4 신선도 엔진) ─────────────────────────────────────
export interface TodayLine {
  text: string;
  priority: 'P1' | 'P2' | 'P3' | 'P4';
  emoji?: string;
}

interface TodayLineInput {
  time: ChapterTime;
  stats: ChapterStats;
  now?: Date;
}

/**
 * 매일 다른 카피 1개 생성. P1→P4 순으로 발견 즉시 반환.
 * 숫자는 모두 '이번 달 가격 변화' 한 기준이다(어제 값도 같은 계산). 평가손익·30일 전 기록처럼
 * 기준이 다른 숫자와 섞어 비교하지 않는다. 사실만 말하고 행동을 권하지 않는다.
 */
export function buildTodayLine(input: TodayLineInput): TodayLine {
  const { time, stats, now = new Date() } = input;
  const { totalPctReturn, prevTotalPctReturn, champion, bestDay, memoStreak } = stats;

  // ── P1: 희소·강력 ──────────────────────────────────────────────────────
  // P1.1 — 이번 달 가격 변화가 어제 마감 대비 기준선을 넘은 날
  if (prevTotalPctReturn !== null) {
    const thresholds = [10, 5, 3, 1, -1, -3, -5, -10];
    for (const t of thresholds) {
      if (t > 0 && prevTotalPctReturn < t && totalPctReturn >= t) {
        return { text: `이번 달 가격 변화가 오늘 +${t}%를 넘었어요`, priority: 'P1', emoji: '📈' };
      }
      if (t < 0 && prevTotalPctReturn > t && totalPctReturn <= t) {
        return { text: `이번 달 가격 변화가 오늘 ${t}% 아래로 내려왔어요`, priority: 'P1', emoji: '📉' };
      }
    }
  }

  // P1.2 — 이번 달 가장 많이 오른 종목이 5% 이상
  if (champion && champion.pctReturn >= 5) {
    return {
      text: `${stockDisplayName(champion.symbol)} 이번 달 ${signed(champion.pctReturn, 1)}% — 보유 종목 중 가장 많이 올랐어요`,
      priority: 'P1',
      emoji: '🏆',
    };
  }

  // P1.3 — 평가금액이 가장 많이 늘어난 날이 최근
  if (bestDay && bestDay.pctChange > 0) {
    const daysAgo = Math.floor((now.getTime() - Date.parse(`${bestDay.date}T00:00:00+09:00`)) / 86400000);
    if (daysAgo === 0) {
      return { text: `오늘이 이번 달 기록 중 평가금액이 가장 많이 늘어난 날이에요 (${signed(bestDay.pctChange, 2)}%)`, priority: 'P1', emoji: '🌟' };
    }
    if (daysAgo > 0 && daysAgo <= 3) {
      return { text: `${daysAgo}일 전이 이번 달 기록 중 평가금액이 가장 많이 늘어난 날이에요 (${signed(bestDay.pctChange, 2)}%)`, priority: 'P1', emoji: '✨' };
    }
  }

  // ── P2: 행동 기반 ──────────────────────────────────────────────────────
  if (memoStreak >= 3) {
    return { text: `${memoStreak}일째 메모를 이어가고 있어요`, priority: 'P2', emoji: '🔥' };
  }

  // ── P3: 패턴 인식 ──────────────────────────────────────────────────────
  if (Math.abs(time.progress - 0.5) < 0.04) {
    return {
      text: `이번 달 절반이 지났어요 — 가격 변화 ${signed(totalPctReturn, 2)}%, 남은 ${time.daysRemaining}일`,
      priority: 'P3',
      emoji: '📍',
    };
  }

  if (time.daysRemaining <= 7 && time.daysRemaining > 0) {
    return { text: `이번 달 챕터 마감까지 ${time.daysRemaining}일 남았어요`, priority: 'P3', emoji: '⏳' };
  }

  if (prevTotalPctReturn !== null && Math.abs(totalPctReturn - prevTotalPctReturn) >= 0.3) {
    const delta = totalPctReturn - prevTotalPctReturn;
    return {
      text: `어제 마감보다 ${signed(delta, 2)}%p — 이번 달 가격 변화 ${signed(totalPctReturn, 2)}%`,
      priority: 'P3',
      emoji: delta >= 0 ? '📈' : '📉',
    };
  }

  // ── P4: Fallback (항상 존재) ───────────────────────────────────────────
  return {
    text: `${time.monthLabel} ${time.dayOfMonth}일째 — 이번 달 가격 변화 ${signed(totalPctReturn, 2)}%`,
    priority: 'P4',
    emoji: '📖',
  };
}
