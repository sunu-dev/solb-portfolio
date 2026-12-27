// ==========================================
// 산 이유 다시 보기 — 크게 오르거나 떨어진 날, 사용자가 적어둔 메모를 다시 보여준다.
// ==========================================
//
// 보여주는 것은 사용자 자신의 말, 적은 날짜, 그날의 가격 변화뿐이다(서술).
// 매매 판단·전망·권유 문구는 만들지 않는다(자본시장법 §6, descriptive only).
// 오른 날과 떨어진 날을 똑같이 보여준다. 떨어진 날에만 나오면 내 말이 늘 나쁜 소식과 함께 온다(2026-12-28).
// 기준은 급락 알림과 같은 일일 급등락 기준(DAILY_MOVE_ALERT_PCT, docs/THRESHOLDS.md #3)이다.

import type { QuoteData, StockItem, StockNote } from '@/config/constants';
import { DAILY_MOVE_ALERT_PCT } from '@/utils/alertsEngine';
import { getStockCurrency } from '@/utils/stockCurrency';

/** 시세가 이보다 오래됐으면 '그날의 움직임'으로 쓰지 않는다(digestBrief와 같은 4일). */
const QUOTE_MAX_AGE_MS = 4 * 86_400_000;
/** 서버 시계 차이 허용 범위. */
const QUOTE_FUTURE_SKEW_MS = 5 * 60_000;

export const BUY_REASON_DISMISS_STORAGE_KEY = 'joobi_buy_reason_dismissed';
const DISMISS_KEEP = 30;

type HoldingRow = Pick<StockItem, 'symbol' | 'shares' | 'demo' | 'notes' | 'name' | 'currency'>;
type QuoteLike = Pick<QuoteData, 'dp' | 't'>;

interface RecallBase {
  symbol: string;
  /** 일일 등락률(%). */
  changePercent: number;
  /** 시세가 속한 거래소 현지 날짜(YYYY-MM-DD). */
  sessionDate: string;
  /** 한국 시간 오늘과 같은 날이면 '오늘', 아니면 'M월 D일'. */
  dayLabel: string;
  /** 상세에서 열 보유 기록(같은 종목이 여러 계좌에 있으면 메모가 있는 행). */
  record: { category: 'investing'; index: number };
  /** '닫기' 기억 키 — 종목 + 거래소 현지 날짜. 다음 거래일에는 다시 보인다. */
  dismissKey: string;
}

export type BuyReasonRecall =
  | (RecallBase & { kind: 'note'; note: StockNote; noteDay: string; noteLabel: string; noteCount: number })
  | (RecallBase & { kind: 'noNote' });

export interface BuyReasonRecallInput {
  investing: readonly HoldingRow[];
  quotes: Readonly<Record<string, QuoteLike | unknown>>;
  now: number;
  dismissed?: ReadonlySet<string>;
  threshold?: number;
}

function zoneDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

function exchangeZone(row: HoldingRow): string {
  return getStockCurrency(row.symbol, row.currency) === 'KRW' ? 'Asia/Seoul' : 'America/New_York';
}

function monthDay(isoDate: string, currentYear?: string): string {
  const [year, month, day] = isoDate.split('-');
  const label = `${Number(month)}월 ${Number(day)}일`;
  return currentYear && year !== currentYear ? `${year}년 ${label}` : label;
}

/** note.date는 'ISO_접미사' 형식일 수 있다(utils/noteId). 앞의 ISO만 시각으로 쓴다. */
export function noteTime(note: Pick<StockNote, 'date'>): number {
  const ms = Date.parse(String(note.date ?? '').split('_')[0]);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function readQuote(value: unknown, now: number): { dp: number; t: number } | null {
  if (!value || typeof value !== 'object') return null;
  const { dp, t } = value as Partial<QuoteLike>;
  if (typeof dp !== 'number' || !Number.isFinite(dp)) return null;
  if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return null;
  const at = t * 1000;
  if (at > now + QUOTE_FUTURE_SKEW_MS || now - at >= QUOTE_MAX_AGE_MS) return null;
  return { dp, t: at };
}

export function buyReasonDismissKey(symbol: string, sessionDate: string): string {
  return `${symbol}:${sessionDate}`;
}

interface Group {
  symbol: string;
  changePercent: number;
  sessionDate: string;
  firstIndex: number;
  notes: { note: StockNote; index: number; at: number }[];
}

/**
 * 오늘 보여줄 종목을 최대 하나 고른다.
 * - 보유 중(수량 > 0)이고 샘플(demo)이 아닌 종목만.
 * - 일일 등락률이 급락 알림과 같은 기준보다 더 움직인 종목만(|dp| > 기준, 급락 알림과 같은 경계).
 * - 메모가 있는 종목을 우선한다. 이 카드의 목적이 '적어둔 이유'를 다시 보여주는 것이기 때문이다.
 *   그 안에서 가장 크게 움직인 종목. 메모가 있는 종목이 없으면 가장 크게 내린 종목에 메모 남기기를 제안한다.
 *   메모를 권하는 카드는 오른 날에는 내지 않는다. 카드가 너무 자주 나온다.
 * - 닫은 종목·날짜는 건너뛴다.
 */
export function selectBuyReasonRecall(input: BuyReasonRecallInput): BuyReasonRecall | null {
  const { investing, quotes, now, dismissed, threshold = DAILY_MOVE_ALERT_PCT } = input;
  const groups = new Map<string, Group>();

  investing.forEach((row, index) => {
    if (!row || row.demo || !(row.shares > 0)) return;
    const quote = readQuote(quotes[row.symbol], now);
    if (!quote || !(Math.abs(quote.dp) > threshold)) return;
    const sessionDate = zoneDate(quote.t, exchangeZone(row));
    let group = groups.get(row.symbol);
    if (!group) {
      group = { symbol: row.symbol, changePercent: quote.dp, sessionDate, firstIndex: index, notes: [] };
      groups.set(row.symbol, group);
    }
    for (const note of row.notes ?? []) {
      const at = noteTime(note);
      if (!note || typeof note.text !== 'string' || !note.text.trim() || !Number.isFinite(at)) continue;
      group.notes.push({ note, index, at });
    }
  });

  const open = [...groups.values()].filter(group =>
    !dismissed?.has(buyReasonDismissKey(group.symbol, group.sessionDate)));
  if (!open.length) return null;

  const byMove = (a: Group, b: Group) => Math.abs(b.changePercent) - Math.abs(a.changePercent) || a.symbol.localeCompare(b.symbol);
  const chosen = open.filter(group => group.notes.length > 0).sort(byMove)[0] ?? open.filter(group => group.changePercent < 0).sort(byMove)[0];
  if (!chosen) return null;

  const todayKst = zoneDate(now, 'Asia/Seoul');
  const currentYear = todayKst.slice(0, 4);
  const base: RecallBase = {
    symbol: chosen.symbol,
    changePercent: chosen.changePercent,
    sessionDate: chosen.sessionDate,
    dayLabel: chosen.sessionDate === todayKst ? '오늘' : monthDay(chosen.sessionDate, currentYear),
    record: { category: 'investing', index: chosen.firstIndex },
    dismissKey: buyReasonDismissKey(chosen.symbol, chosen.sessionDate),
  };
  if (!chosen.notes.length) return { ...base, kind: 'noNote' };

  const earliest = [...chosen.notes].sort((a, b) => a.at - b.at)[0];
  const noteDay = zoneDate(earliest.at, 'Asia/Seoul');
  return {
    ...base,
    kind: 'note',
    record: { category: 'investing', index: earliest.index },
    note: earliest.note,
    noteDay,
    noteLabel: monthDay(noteDay, currentYear),
    noteCount: chosen.notes.length,
  };
}

type KeyStore = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): KeyStore | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; }
  catch { return null; }
}

/** 저장된 원문을 읽는다. 깨진 값은 빈 목록이다. */
export function parseDismissedBuyReasons(raw: string | null | undefined): Set<string> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []);
  } catch {
    return new Set();
  }
}

export function readDismissedBuyReasonsRaw(store: KeyStore | null = defaultStore()): string {
  try { return store?.getItem(BUY_REASON_DISMISS_STORAGE_KEY) ?? '[]'; }
  catch { return '[]'; }
}

export function readDismissedBuyReasons(store: KeyStore | null = defaultStore()): Set<string> {
  return parseDismissedBuyReasons(readDismissedBuyReasonsRaw(store));
}

/** 같은 탭의 다른 카드에 닫기를 알리는 이벤트. */
export const BUY_REASON_DISMISS_EVENT = 'joobi-buy-reason-dismissed';

export function rememberDismissedBuyReason(key: string, store: KeyStore | null = defaultStore()): Set<string> {
  const keys = [...readDismissedBuyReasons(store)].filter(existing => existing !== key);
  keys.push(key);
  const kept = keys.slice(-DISMISS_KEEP);
  try { store?.setItem(BUY_REASON_DISMISS_STORAGE_KEY, JSON.stringify(kept)); } catch { /* 저장 공간이 없으면 이번 화면에서만 닫는다 */ }
  return new Set(kept);
}
