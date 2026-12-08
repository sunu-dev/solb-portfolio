import { describe, expect, it } from 'vitest';
import { effectiveDarkMode } from '@/hooks/useDarkMode';

describe('dark mode follows the system until the button is pressed', () => {
  it('follows the phone setting when nothing was chosen', () => {
    expect(effectiveDarkMode(false, undefined, true)).toBe(true);
    expect(effectiveDarkMode(false, undefined, false)).toBe(false);
  });
  it('keeps a choice made with the button', () => {
    expect(effectiveDarkMode(false, true, true)).toBe(false);
    expect(effectiveDarkMode(true, true, false)).toBe(true);
  });
  it('treats an older saved dark choice as chosen (default used to be light)', () => {
    expect(effectiveDarkMode(true, undefined, false)).toBe(true);
  });
});
