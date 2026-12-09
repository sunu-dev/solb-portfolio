import { describe, expect, it } from 'vitest';
import { enterResultIndex } from '@/utils/searchResultKeys';

describe('Enter in stock search', () => {
  it('opens the first result when nothing is highlighted (typing NVDA then Enter)', () => {
    expect(enterResultIndex(-1, 3)).toBe(0);
  });
  it('opens the highlighted result', () => {
    expect(enterResultIndex(2, 3)).toBe(2);
  });
  it('falls back to the first result when the highlight is out of range after a new search', () => {
    expect(enterResultIndex(5, 2)).toBe(0);
  });
  it('does nothing without results', () => {
    expect(enterResultIndex(-1, 0)).toBe(-1);
    expect(enterResultIndex(0, 0)).toBe(-1);
  });
});
