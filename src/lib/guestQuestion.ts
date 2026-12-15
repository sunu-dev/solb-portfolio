/**
 * 비로그인 질문 1개(2026-12-15 사용자 결정). 서버가 하루 IP당 1개로 막고, 화면은 이 브라우저에서 오늘 이미 물었는지만 기억해
 * 두 번째 질문부터 바로 로그인으로 안내한다. 생년월일은 저장하지 않는다(확인에만 쓴다).
 */
const KEY = 'joobi_guest_question_day';
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST

export function guestQuestionUsedToday(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === today(); } catch { return false; }
}
export function markGuestQuestionUsed(): void {
  try { localStorage.setItem(KEY, today()); } catch { /* 사생활 모드 — 서버가 막는다 */ }
}
