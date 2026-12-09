import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import MarketSummary from '@/components/layout/MarketSummary';

const state = vi.hoisted(() => ({
  macroData: { 'S&P 500': { value: 6800, changePercent: 0.4 }, NASDAQ: { value: 23000, changePercent: 0.8 } } as Record<string, unknown>,
}));
vi.mock('@/hooks/useNow', () => ({ useNow: () => Date.parse('2026-12-09T11:00:00Z') }));
vi.mock('@/store/portfolioStore', () => ({ usePortfolioStore: (select: (value: typeof state) => unknown) => select(state) }));

describe('국내장·미장 status buttons', () => {
  it('announce that they open a collapsed popover', () => {
    const html = renderToStaticMarkup(<MarketSummary />);
    const buttons = html.match(/<button[^>]*market-status-button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toContain('type="button"');
      expect(button).toContain('aria-expanded="false"');
    }
  });
});
