import { FINANCIAL_TERMS, financialTerm } from './financialTerms';
import { withEunNeun } from '@/utils/koreanJosa';

/**
 * 로그인 전에도 바로 답할 수 있는 질문. AI·이용 횟수를 쓰지 않고 주식사전에 이미 있는 설명을 보여준다.
 * 실시간 자료나 내 종목이 필요한 질문은 그대로 로그인으로 이어진다(2026-12-11).
 */
export type GuestStarterRoute =
  | { kind: 'term'; termId: string; compareId?: string }
  | { kind: 'login'; needs: 'live-market' | 'company-evidence' };

export const GENERAL_STARTERS = ['오늘 시장에 무슨 일이 있었어요?', 'ETF는 주식과 뭐가 달라요?'] as const;
export const STOCK_STARTERS = ['최근 주가가 왜 움직였어요?', '이 종목을 쉽게 설명해 주세요'] as const;
/** 종목 대화의 기본 질문은 모두 실시간 자료가 필요해서, 로그인 전에는 바로 답할 수 있는 질문을 하나 더 보여준다. */
export const GUEST_STOCK_STARTER = '시가총액은 주가와 뭐가 달라요?';

/** 기본 질문마다 답하는 곳을 직접 정한다. 비슷한 말을 추측해서 고르지 않는다. */
export const STARTER_ROUTES: Readonly<Record<string, GuestStarterRoute>> = {
  '오늘 시장에 무슨 일이 있었어요?': { kind: 'login', needs: 'live-market' },
  'ETF는 주식과 뭐가 달라요?': { kind: 'term', termId: 'etf', compareId: 'stock' },
  '최근 주가가 왜 움직였어요?': { kind: 'login', needs: 'live-market' },
  '이 종목을 쉽게 설명해 주세요': { kind: 'login', needs: 'company-evidence' },
  [GUEST_STOCK_STARTER]: { kind: 'term', termId: 'market-cap', compareId: 'stock-price' },
};

export function joobiStarters(general: boolean, guest: boolean): string[] {
  if (general) return [...GENERAL_STARTERS];
  return guest ? [...STOCK_STARTERS, GUEST_STOCK_STARTER] : [...STOCK_STARTERS];
}

/**
 * 직접 적은 질문은 사전 단어 하나를 그대로 묻는 경우에만 바로 답한다.
 * 예: "ETF", "ETF가 뭐예요?", "공매도란?", "PER 뜻", "시가총액이 무슨 뜻이에요". "ETF 사도 돼요?"처럼 다른 말이 붙으면 답하지 않는다.
 */
const ASKS_MEANING = new RegExp('^'
  + '(?:\\s*(?:이란|란|이라는\\s*(?:게|건|말은?)|라는\\s*(?:게|건|말은?)|이|가|은|는))?'
  + '(?:\\s*(?:의\\s*)?(?:뜻|의미)(?:이|은|는)?)?'
  + '(?:\\s*(?:뭐예요|뭐에요|뭐야|뭔가요|뭔데요|뭐죠|뭐지|뭘까요|무엇인가요|무엇이에요|무슨\\s*뜻(?:이에요|이야|인가요|이죠)?|알려\\s*(?:줘|주세요)|설명해\\s*(?:줘|주세요)))?'
  + '\\s*[?？.!~]*$');
const LATIN_END = /[A-Za-z]$/, LATIN_START = /^[A-Za-z]/;
const ALIASES = FINANCIAL_TERMS.flatMap(term => term.aliases.map(alias => ({ alias, lower: alias.toLowerCase(), termId: term.id })))
  .sort((a, b) => b.alias.length - a.alias.length);

export function guestTermFromText(text: string): string | null {
  const question = text.trim();
  const lower = question.toLowerCase();
  for (const { alias, lower: aliasLower, termId } of ALIASES) {
    if (!lower.startsWith(aliasLower)) continue;
    const rest = question.slice(alias.length);
    if (LATIN_END.test(alias) && LATIN_START.test(rest)) continue;
    if (ASKS_MEANING.test(rest)) return termId;
  }
  return null;
}

export interface GuestOfflineAnswer { termId: string; compareId?: string }

/** 로그인 전 질문 하나를 사전 설명으로 바로 답할 수 있으면 그 용어를, 아니면 null(기존 로그인 흐름). */
export function guestOfflineAnswer(text: string): GuestOfflineAnswer | null {
  const route = STARTER_ROUTES[text.trim()];
  if (route) return route.kind === 'term' && financialTerm(route.termId) ? { termId: route.termId, compareId: route.compareId } : null;
  const termId = guestTermFromText(text);
  return termId ? { termId } : null;
}

/** "펀드는 뭐예요?"처럼 사전 이름으로 다시 묻는 질문. guestTermFromText가 같은 용어로 되돌려 받는다. */
export function termQuestion(termId: string): string | null {
  const name = financialTerm(termId)?.aliases[0];
  return name ? `${withEunNeun(name)} 뭐예요?` : null;
}

/** 바로 보여준 설명 다음에 이어서 볼 함께 알아둘 용어. 비교에 이미 쓴 용어는 빼요. */
export function guestFollowUps(answer: GuestOfflineAnswer): string[] {
  const related = financialTerm(answer.termId)?.related ?? [];
  return related.filter(id => id !== answer.compareId && financialTerm(id))
    .map(termQuestion).filter((text): text is string => !!text).slice(0, 3);
}
