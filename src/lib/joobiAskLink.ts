/**
 * "주비에게 물어보기" 링크 — 소개 화면·홍보 글에서 질문창을 바로 연다(2026-12-22).
 * /?ask=1 은 일반 질문창, /?ask=<질문> 은 질문을 입력창에 채운 채로 연다. /?stock=종목&ask=<질문> 은 그 종목 화면의 질문창.
 * 질문은 채우기만 하고 보내지 않는다(비로그인 질문 1개·성인 확인은 보내는 순간에 그대로 거친다).
 */
export const ASK_LINK_MAX = 200;

export interface AskLink { question?: string; symbol?: string }

export function readAskLink(search: string): AskLink | null {
  const params = new URLSearchParams(search);
  const raw = params.get('ask');
  if (raw === null) return null;
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, ASK_LINK_MAX);
  const symbol = params.get('stock')?.trim().toUpperCase() || undefined;
  return { ...(text && text !== '1' && text.length >= 2 ? { question: text } : {}), ...(symbol ? { symbol } : {}) };
}

export function askLinkHref(question: string, symbol?: string): string {
  const params = new URLSearchParams();
  if (symbol) params.set('stock', symbol);
  params.set('ask', question.slice(0, ASK_LINK_MAX));
  return `/?${params.toString()}`;
}
