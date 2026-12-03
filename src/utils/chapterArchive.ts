/**
 * Chapter Archive — 지난 달 회고 책장.
 *
 * 끝난 달의 '가격 변화'와 메모 기록을 이 기기(localStorage)에 한 권씩 저장한다.
 * 계산 규칙은 이번 달 기록·회고와 같다(`monthlyChapter.ts`의 공통 가격 변화).
 *
 * 2026-12-02 재점검 N1·P-10c: 예전에는 새 달 첫 진입에서 일봉이 일부 종목만 도착해도 바로 저장하고
 * 다시 계산하지 않았다. 비율도 '자료가 있는 종목의 변화 ÷ 전체 원금'이라 틀렸다. 이제
 *  - 끝난 달만, 모든 보유의 자료가 모였거나 달이 끝나고 3일이 지났을 때 저장한다.
 *  - 예전 방식 기록(version 없음)과 일부 종목만 계산한 기록은 더 나은 자료가 있으면 다시 계산해 덮어쓴다.
 *    사용자가 적은 키워드는 그대로 둔다.
 *  - 다시 계산할 수 없는 예전 기록은 숫자를 사실처럼 보여주지 않는다(`isLegacyChapter`).
 *  - 체험용 샘플 보유는 넣지 않는다.
 * 알려진 한계: 이 기기에만 저장된다. 다른 기기·브라우저의 책장과 합쳐지지 않는다.
 */

import type {
  PortfolioStocks,
  QuoteData,
  CandleRaw,
  StockItem,
} from '@/config/constants';
import type { DailySnapshot } from '@/utils/dailySnapshot';
import { resolveUsdKrwState } from '@/utils/koreanNumber';
import { isRegisteredHolding } from '@/utils/mergedHoldings';
import {
  bestRecordedDay,
  kstChapterId,
  kstDay,
  monthDays,
  monthPriceChange,
  previousChapterIdOf,
  topMover,
  type PriceChangeHolding,
} from '@/utils/monthlyChapter';

/** 지금 계산 방식의 기록 버전. 이 값이 없는 기록은 예전 방식(다른 분모·기준가)으로 계산됐다. */
export const CHAPTER_ARCHIVE_VERSION = 2;
/** 달이 끝난 뒤 일부 종목 자료가 오지 않아도 저장하기까지 기다리는 날 수 */
export const ARCHIVE_GRACE_DAYS = 3;

export interface ArchivedChapter {
  /** YYYY-MM */
  chapterId: string;
  /** "4월" */
  monthLabel: string;
  /** 사용자 입력 키워드 (있다면) */
  keyword: string | null;
  /**
   * 그 달의 가격 변화율 %(같은 종목들의 전달 마지막 거래일 종가 대비).
   * version이 없는 예전 기록은 다른 방식으로 계산돼 화면에 숫자로 쓰지 않는다.
   */
  totalPctReturn: number;
  /** 그 달의 가격 변화 금액(원화) */
  totalAbsReturn: number;
  /** 신규 아카이브는 KRW로 정규화. 없으면 레거시 단위 미확정 */
  valuationCurrency?: 'KRW';
  /** 그 달 가격이 가장 많이 오른 종목(모두 내렸으면 가장 적게 내린 종목) */
  championSymbol: string | null;
  championPctReturn: number | null;
  /** 메모 작성 수 */
  notesCount: number;
  /** 메모를 남긴 날 수 */
  memoStreak: number;
  /** 기록 중 평가금액이 가장 많이 늘어난 날 (있다면) */
  bestDayDate: string | null;
  bestDayPctChange: number | null;
  /** 저장(또는 다시 계산) 시각 ISO */
  archivedAt: string;
  /** 계산 방식 버전 — 지금은 CHAPTER_ARCHIVE_VERSION */
  version?: number;
  /** 계산에 들어간 보유 수 / 수량이 있던 보유 수 */
  coverage?: { covered: number; total: number };
  /** 가격 변화를 계산한 보유 수량의 날짜(YYYY-MM-DD) */
  quantityDate?: string;
  /** 'month-record' = 그 달 마지막 기록의 보유 수량, 'holdings-at-archive' = 저장한 날의 보유 수량 */
  quantitySource?: 'month-record' | 'holdings-at-archive';
}

const ARCHIVE_KEY = 'solb_chapter_archive';
const ARCHIVE_UPDATED = 'joobi:chapter-archive-updated';

/** 지금 방식으로 계산하지 않은 예전 기록 — 숫자를 사실처럼 보여주지 않는다. */
export function isLegacyChapter(chapter: ArchivedChapter): boolean {
  return chapter.version !== CHAPTER_ARCHIVE_VERSION;
}

/** 일부 종목만 계산에 들어간 기록 */
export function isPartialChapter(chapter: ArchivedChapter): boolean {
  return !!chapter.coverage && chapter.coverage.covered < chapter.coverage.total;
}

/** 책장에 보일 만한 기록 — 다시 계산하지 못한 예전 기록 중 키워드·메모도 없는 것은 보여줄 사실이 없다. */
export function isShelfVisible(chapter: ArchivedChapter): boolean {
  if (!isLegacyChapter(chapter)) return true;
  return !!chapter.keyword?.trim() || (Number.isFinite(chapter.notesCount) && chapter.notesCount > 0);
}

/** Refresh a mounted shelf when delayed market data creates a chapter. */
export function subscribeChapters(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === ARCHIVE_KEY || event.key === null) onChange();
  };
  window.addEventListener(ARCHIVE_UPDATED, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ARCHIVE_UPDATED, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** 책장에서 챕터 리스트 로드 */
export function loadChapters(): ArchivedChapter[] {
  try {
    const raw = localStorage.getItem(ARCHIVE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

/** 책장에 챕터 1개 추가 (chapterId 중복 시 덮어쓰기) */
export function saveChapter(chapter: ArchivedChapter): void {
  try {
    const existing = loadChapters().filter(c => c.chapterId !== chapter.chapterId);
    const next = [...existing, chapter].sort((a, b) => b.chapterId.localeCompare(a.chapterId));
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(ARCHIVE_UPDATED));
  } catch { /* quota or storage err */ }
}

interface ArchiveInput {
  stocks: PortfolioStocks;
  macroData: Record<string, QuoteData | unknown>;
  rawCandles: Record<string, CandleRaw>;
  snapshots: DailySnapshot[];
  now?: Date;
}

/** 그 달 마지막 기록의 보유 수량. 없으면 null. */
function monthRecordHoldings(snapshots: DailySnapshot[], first: string, last: string): { holdings: PriceChangeHolding[]; date: string } | null {
  const record = [...snapshots]
    .filter(snapshot => snapshot.date >= first && snapshot.date <= last && (snapshot.stocks || []).some(row => row.shares > 0))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!record) return null;
  return {
    holdings: record.stocks.filter(row => Number.isFinite(row.shares) && row.shares > 0).map(row => ({ symbol: row.symbol, shares: row.shares })),
    date: record.date,
  };
}

/**
 * 끝난 한 달을 계산한다. 저장은 하지 않는다.
 * 보유 수량은 그 달 마지막 기록이 있으면 그것을, 없으면(바로 지난달일 때만) 지금 등록한 보유를 쓴다.
 */
export function computeArchivedChapter(input: ArchiveInput & { chapterId: string; keyword: string | null }): ArchivedChapter | null {
  const now = input.now ?? new Date();
  const days = monthDays(input.chapterId);
  if (!days) return null;
  // 아직 끝나지 않은 달은 저장하지 않는다(한국 시간 기준).
  if (kstDay(now.getTime()) < days.next) return null;

  const record = monthRecordHoldings(input.snapshots, days.first, days.last);
  const registered: StockItem[] = (input.stocks.investing || []).filter(isRegisteredHolding);
  const isPreviousMonth = previousChapterIdOf(kstChapterId(now.getTime())) === input.chapterId;
  const source = record
    ? { holdings: record.holdings, date: record.date, kind: 'month-record' as const }
    : isPreviousMonth && registered.length
      ? { holdings: registered.map(stock => ({ symbol: stock.symbol, shares: stock.shares, broker: stock.broker })), date: kstDay(now.getTime()), kind: 'holdings-at-archive' as const }
      : null;
  if (!source) return null;

  const change = monthPriceChange({
    chapterId: input.chapterId,
    holdings: source.holdings,
    rawCandles: input.rawCandles,
    fx: resolveUsdKrwState(input.macroData as Record<string, unknown>),
    end: { kind: 'closed' },
  });
  if (!change) return null;

  const champion = topMover(change.rows);
  const bestDay = bestRecordedDay(input.snapshots, days.first, days.last);

  // 메모 통계 — 한국 시간 날짜로 그 달에 쓴 메모만. 체험용 샘플은 세지 않는다.
  const allStocks = [...(input.stocks.investing || []), ...(input.stocks.watching || []), ...(input.stocks.sold || [])].filter(stock => !stock.demo);
  let notesCount = 0;
  const noteDates = new Set<string>();
  for (const stock of allStocks) {
    for (const note of (stock.notes || [])) {
      const written = Date.parse(note.date.split('_')[0]);
      if (!Number.isFinite(written)) continue;
      const day = kstDay(written);
      if (day >= days.first && day <= days.last) {
        notesCount++;
        noteDates.add(day);
      }
    }
  }

  return {
    chapterId: input.chapterId,
    monthLabel: `${Number(input.chapterId.slice(5, 7))}월`,
    keyword: input.keyword,
    totalPctReturn: change.pct,
    totalAbsReturn: change.amountKrw,
    valuationCurrency: 'KRW',
    championSymbol: champion?.symbol ?? null,
    championPctReturn: champion?.pctReturn ?? null,
    notesCount,
    memoStreak: noteDates.size,
    bestDayDate: bestDay?.date ?? null,
    bestDayPctChange: bestDay?.pctChange ?? null,
    archivedAt: now.toISOString(),
    version: CHAPTER_ARCHIVE_VERSION,
    coverage: { covered: change.covered, total: change.total },
    quantityDate: source.date,
    quantitySource: source.kind,
  };
}

function storedKeyword(chapterId: string): string | null {
  try {
    const value = localStorage.getItem(`solb_chapter_keyword_${chapterId}`);
    return value?.trim() ? value : null;
  } catch { return null; }
}

const coverageRatio = (chapter: ArchivedChapter) =>
  chapter.coverage && chapter.coverage.total > 0 ? chapter.coverage.covered / chapter.coverage.total : 0;

/**
 * 책장 정리 — 앱을 열 때마다(자료가 도착할 때마다) 호출해도 같은 결과가 된다.
 *  - 바로 지난달: 기록이 없으면, 모든 보유의 자료가 모였거나 달이 끝나고 ARCHIVE_GRACE_DAYS일이 지났을 때 저장.
 *  - 예전 방식 기록: 지금 방식으로 계산할 수 있으면 바로 다시 계산해 덮어쓴다(일부 종목만이어도 틀린 숫자보다 낫다).
 *  - 일부 종목만 계산한 기록: 더 많은 종목을 계산할 수 있게 되면 덮어쓴다.
 *  - 모든 보유를 계산한 지금 방식 기록은 다시 계산하지 않는다.
 * 저장(또는 덮어쓴) 기록을 돌려준다.
 */
export function archiveChapters(input: ArchiveInput): ArchivedChapter[] {
  const now = input.now ?? new Date();
  const hasRegistered = (input.stocks.investing || []).some(isRegisteredHolding);
  if (!hasRegistered && input.snapshots.length === 0) return [];

  const current = kstChapterId(now.getTime());
  const previous = previousChapterIdOf(current);
  const existing = loadChapters();
  const candidates = new Set<string>();
  if (previous) candidates.add(previous);
  for (const chapter of existing) {
    if (typeof chapter?.chapterId !== 'string' || chapter.chapterId >= current) continue;
    if (isLegacyChapter(chapter) || isPartialChapter(chapter)) candidates.add(chapter.chapterId);
  }

  const saved: ArchivedChapter[] = [];
  for (const chapterId of [...candidates].sort()) {
    const stored = existing.find(chapter => chapter.chapterId === chapterId);
    if (stored && !isLegacyChapter(stored) && !isPartialChapter(stored)) continue;
    const keyword = stored?.keyword?.trim() ? stored.keyword : storedKeyword(chapterId);
    const computed = computeArchivedChapter({ ...input, now, chapterId, keyword });
    if (!computed) continue;
    const complete = !isPartialChapter(computed);
    const days = monthDays(chapterId)!;
    const graceOver = Date.parse(`${days.next}T00:00:00+09:00`) + ARCHIVE_GRACE_DAYS * 86400000 <= now.getTime();

    let shouldSave: boolean;
    if (!stored) shouldSave = complete || graceOver;
    else if (isLegacyChapter(stored)) shouldSave = true;
    else shouldSave = coverageRatio(computed) > coverageRatio(stored);

    if (shouldSave) {
      saveChapter(computed);
      saved.push(computed);
    }
  }
  return saved;
}

/** 예전 진입점 — 책장을 정리하고 바로 지난달 기록이 새로 저장됐으면 돌려준다. */
export function autoArchiveLastMonth(input: ArchiveInput): ArchivedChapter | null {
  const now = input.now ?? new Date();
  const previous = previousChapterIdOf(kstChapterId(now.getTime()));
  return archiveChapters({ ...input, now }).find(chapter => chapter.chapterId === previous) ?? null;
}
