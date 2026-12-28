import { kstDate } from '@/utils/kstDate';
import { MAX_PIECES, REST, RICE, type Piece } from './cake';

/**
 * 새해 첫 장에 적은 것. 이 브라우저의 저장소에만 있고, 이 파일은 네트워크를 쓰지 않는다.
 * 해마다 다른 이름으로 남겨 두어, 다음 새해에 지난 장을 나란히 펼칠 수 있다. 로그아웃하거나 계정을 바꾸면 지운다(useAuth).
 */
export const NEW_YEAR = 2027;
export const newYearKey = (year: number = NEW_YEAR) => `joobi_new_year_${year}`;
export const REASON_LENGTH = 120;
export const MAX_MARKS = 3;
/** 고르기만 하는 칸. 고른 말이 글로 적히지는 않는다. */
export const STARTS = ['회사·제품', '실적·숫자', '뉴스', '누가 알려줌', '오래 모으려고', '그냥 궁금해서'] as const;
export const FORGOT = '기억이 안 나요';

export interface Reason { text: string; from: string[] }
export interface NewYearPage {
  pieces: Piece[];
  /** 종목 코드마다 산 이유. 떡에서 뺀 종목의 글도 남겨 두어, 다시 고르면 그대로 나온다. */
  reasons: Record<string, Reason>;
  /** 동그라미 친 날(YYYY-MM-DD). 적은 차례대로. */
  marks: string[];
  /** 도장을 찍은 날(한국 날짜). */
  stamped: string | null;
  /** '계좌에 넣어 두기'를 눌렀는가. 홈에서 로그인한 뒤에 이어서 묻고, 답을 들으면 지운다. */
  keep: boolean;
}
export const BLANK_PAGE: NewYearPage = { pieces: [], reasons: {}, marks: [], stamped: null, keep: false };
/** 하다 만 사람에게 남은 일 가운데 첫 번째. 아무것도 하지 않았으면 null이다. */
export type Step = 'cake' | 'reason' | 'day' | 'stamp';
export function nextStep({ pieces, reasons, marks }: NewYearPage): Step | null {
  if (!pieces.length) return marks.length ? 'cake' : null;
  // '뉴스'처럼 고르기만 하고 글은 적지 않은 것도 답한 것으로 본다.
  if (!pieces.some(({ symbol }) => reasons[symbol]?.text.trim() || reasons[symbol]?.from.length)) return 'reason';
  return marks.length ? 'stamp' : 'day';
}

/** 지금 떡에 있는 종목 가운데 글을 적은 것. 긴 조각부터. */
export const writtenReasons = ({ pieces, reasons }: NewYearPage) => pieces
  .filter(({ symbol }) => symbol !== REST && reasons[symbol]?.text.trim()).sort((a, b) => b.pct - a.pct)
  .map(({ symbol, name }) => ({ symbol, name, text: reasons[symbol].text.trim() }));

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function defaultStorage(): StorageLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

const SYMBOL = /^[A-Z0-9][A-Z0-9.\-^=]{0,19}$/, DAY = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

function readPieces(value: unknown): Piece[] {
  if (!Array.isArray(value) || value.length > MAX_PIECES) return [];
  const pieces = value.map(item => {
    const { symbol, name, pct, rice } = record(item);
    if (typeof symbol !== 'string' || !(symbol === REST || SYMBOL.test(symbol)) || typeof name !== 'string' || !name.trim()) return null;
    if (!Number.isInteger(pct) || (pct as number) < 1 || (pct as number) > 100) return null;
    return { symbol, name: name.trim().slice(0, 40), pct: pct as number, rice: Number.isInteger(rice) && (rice as number) >= 0 && (rice as number) < RICE.length ? rice as number : -1 };
  });
  const good = pieces.filter(piece => piece !== null);
  // 한 조각이라도 깨졌으면 몫의 합이 맞지 않는다. 틀린 떡을 보이느니 처음부터 썰게 한다.
  return good.length === value.length && new Set(good.map(piece => piece.symbol)).size === good.length && good.reduce((sum, piece) => sum + piece.pct, 0) === 100 ? good : [];
}
function readReasons(value: unknown): Record<string, Reason> {
  const reasons: Record<string, Reason> = {};
  for (const [symbol, item] of Object.entries(record(value)).slice(0, 30)) {
    const { text, from } = record(item);
    if (!SYMBOL.test(symbol) || typeof text !== 'string') continue;
    const chosen = Array.isArray(from) ? [...STARTS, FORGOT].filter(start => from.includes(start)) : [];
    if (text.trim() || chosen.length) reasons[symbol] = { text: text.slice(0, REASON_LENGTH), from: chosen };
  }
  return reasons;
}

export function parseNewYearPage(raw: string | null, year: number = NEW_YEAR): NewYearPage {
  if (!raw) return BLANK_PAGE;
  try {
    const saved = record(JSON.parse(raw));
    return {
      pieces: readPieces(saved.pieces), reasons: readReasons(saved.reasons),
      marks: Array.isArray(saved.marks) ? [...new Set(saved.marks.filter(isDay).filter(day => day.startsWith(`${year}-`)))].slice(0, MAX_MARKS) : [],
      stamped: isDay(saved.stamped) ? saved.stamped : null,
      keep: saved.keep === true,
    };
  } catch { return BLANK_PAGE; }
}

// 이 탭에서 마지막으로 읽거나 고친 장. 저장이 막힌 브라우저에서도 보고 있는 동안에는 적은 것이 남는다.
let current: NewYearPage | null = null, saved = true;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(listener => listener());

export function readNewYearPage(storage: StorageLike | null = defaultStorage()): NewYearPage {
  if (current) return current;
  let raw: string | null = null;
  try { raw = storage?.getItem(newYearKey()) ?? null; } catch { /* 차단된 저장소 */ }
  return current = parseNewYearPage(raw);
}
export function updateNewYearPage(change: (page: NewYearPage) => NewYearPage, storage: StorageLike | null = defaultStorage()): void {
  const next = change(readNewYearPage(storage));
  if (next === current) return;
  current = next;
  try { if (!storage) throw new Error('no storage'); storage.setItem(newYearKey(), JSON.stringify({ v: 1, ...next })); saved = true; } catch { saved = false; }
  tell();
}
export function clearNewYearPage(storage: StorageLike | null = defaultStorage()): void {
  try { storage?.removeItem(newYearKey()); } catch { /* 차단된 저장소 */ }
  current = null; saved = true;
  tell();
}
/** 산 이유를 종목 메모에 넣겠다고 고른 것을 적어 둔다. 로그인하러 다른 화면에 다녀와도 이어진다. */
export const askToKeep = () => updateNewYearPage(page => page.keep ? page : { ...page, keep: true });
export const answerKeep = () => updateNewYearPage(page => page.keep ? { ...page, keep: false } : page);
/** 마지막으로 고친 것이 브라우저에 저장됐는가. 저장을 막아 둔 브라우저에서는 false다. */
export const isNewYearSaved = () => saved;

export function watchNewYearPage(listener: () => void): () => void {
  // 다른 탭에서 고치면 다시 읽는다.
  const changed = (event: StorageEvent) => { if (event.key === null || event.key === newYearKey()) { current = null; listener(); } };
  listeners.add(listener);
  window.addEventListener('storage', changed);
  return () => { listeners.delete(listener); window.removeEventListener('storage', changed); };
}

/** 홈에 새해 카드를 거는 때. 1월이 지나면 내린다. */
export const isNewYearSeason = (now: number = Date.now(), year: number = NEW_YEAR) => now >= Date.parse(`${year - 1}-12-27T00:00:00+09:00`) && now < Date.parse(`${year}-02-01T00:00:00+09:00`);
/** 홈에 걸 카드. 동그라미 친 날에는 한 해 내내 적은 장이 다시 나오고, 1월까지는 도장을 찍지 않은 사람에게 시작 카드가 나온다. */
export const homeCard = (page: NewYearPage, now: number): 'day' | 'start' | null =>
  page.marks.includes(kstDate(now).key) ? 'day' : !page.stamped && isNewYearSeason(now) ? 'start' : null;

/**
 * 화면을 그리기 전에 먼저 도는 한 줄. 적어 둔 장이 있으면 html[data-new-year]에 saved나 stamped를 적는다.
 * 새해 첫 장은 이것을 보고 빈 장을 숨기고(diary.module.css), 홈은 다 채운 사람에게 시작 카드 자리를 비워 두지 않는다(home.module.css).
 */
export const NEW_YEAR_HINT = `try{var p=JSON.parse(localStorage.getItem('${newYearKey()}'));if(p)document.documentElement.dataset.newYear=p.stamped?'stamped':'saved'}catch(e){}`;
