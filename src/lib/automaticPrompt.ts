/** Automatic notices must not take over another task. Explicit opens are separate. */
export function canShowAutomaticPrompt(doc: Document = document): boolean {
  if (doc.visibilityState !== 'visible') return false;
  if (doc.querySelector('[aria-modal="true"], dialog[open], [data-sidecar-state="live"]')) return false;
  // 첫 안내를 막 마친 회원에게는 화면 둘러보기가 곧 시작된다. 그 위를 덮지 않는다.
  try { if (doc.defaultView?.localStorage.getItem('solb_tour_pending')) return false; } catch { /* storage 차단 */ }
  return !doc.activeElement?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}
