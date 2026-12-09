/**
 * Enter in the stock search box opens the highlighted result, or the first one when nothing is highlighted.
 * Typing "NVDA" and pressing Enter used to do nothing until ArrowDown was pressed (2026-12-09 audit).
 * Returns -1 when there is nothing to open.
 */
export function enterResultIndex(activeIndex: number, resultCount: number): number {
  if (resultCount <= 0) return -1;
  return activeIndex >= 0 && activeIndex < resultCount ? activeIndex : 0;
}
