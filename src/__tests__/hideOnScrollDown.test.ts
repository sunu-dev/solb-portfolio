import { describe, expect, it } from 'vitest';
import { nextScrollHidden } from '@/hooks/useHideOnScrollDown';

describe('Joobi button while scrolling', () => {
  it('hides when reading down past the top', () => expect(nextScrollHidden(false, 300, 340)).toBe(true));
  it('comes back on a scroll up', () => expect(nextScrollHidden(true, 500, 480)).toBe(false));
  it('stays visible near the top', () => expect(nextScrollHidden(true, 40, 50)).toBe(false));
  it('ignores tiny moves either way', () => {
    expect(nextScrollHidden(true, 500, 497)).toBe(true);
    expect(nextScrollHidden(false, 500, 504)).toBe(false);
  });
});
