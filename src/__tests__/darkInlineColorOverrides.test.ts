import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
const rgb = (hex: string) => {
  const full = hex.length === 3 ? [...hex].map(c => c + c).join('') : hex;
  return `rgb(${parseInt(full.slice(0, 2), 16)}, ${parseInt(full.slice(2, 4), 16)}, ${parseInt(full.slice(4, 6), 16)})`;
};

describe('dark-mode overrides for inline light colors', () => {
  // Server HTML keeps `color:#191F28`, but React writes client-rendered styles as `color: rgb(25, 31, 40)`.
  // Each override must match both spellings or client-rendered text stays dark on a dark background.
  it('pairs every hex selector with the rgb spelling the browser writes', () => {
    const selectors = [...css.matchAll(/\.dark \[style\*="([a-z-]+): ([^"']*?)#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b([^"']*)"\]/g)];
    expect(selectors.length).toBeGreaterThan(10);
    for (const [, prop, before, hex, after] of selectors) {
      expect(css, `${prop}: ${before}#${hex}${after}`).toContain(`.dark [style*="${prop}: ${before}${rgb(hex)}${after}"]`);
    }
  });

  it('keeps the market strip on theme tokens instead of fixed light text colors', () => {
    const strip = readFileSync(join(process.cwd(), 'src/components/layout/MarketSummary.tsx'), 'utf8');
    expect(strip).not.toMatch(/color: '#(191F28|8B95A1|B0B8C1|E5E8EB)'/);
  });
});
