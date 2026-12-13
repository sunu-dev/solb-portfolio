import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import JoobiAssistantLauncher, { needsUsClockNotice } from '@/components/learning/JoobiAssistantLauncher';
import DeferredJoobiChat from '@/components/learning/DeferredJoobiChat';

const state = vi.hoisted(() => ({
  now: Date.parse('2026-11-05T03:00:00Z'),
  stocks: { investing: [] as { symbol: string; demo?: boolean }[], watching: [] as { symbol: string; demo?: boolean }[] },
}));
vi.mock('@/hooks/useNow', () => ({ useNow: () => state.now }));
vi.mock('@/store/portfolioStore', () => ({ usePortfolioStore: (select: (value: typeof state) => unknown) => select(state) }));
afterEach(() => {
  state.now = Date.parse('2026-11-05T03:00:00Z');
  state.stocks = { investing: [], watching: [] };
});

describe('discoverable Joobi entry and relevant clock notices', () => {
  it.each([[true, '주비 질문창 닫기'], [false, '질문 접기']] as const)('keeps one dismiss control on a cold chat entry (modal %s)', (embedded, label) => {
    const html = renderToStaticMarkup(<DeferredJoobiChat embedded={embedded} onClose={() => {}} />);
    expect(html).toContain('role="status"');
    expect(html).toContain(`aria-label="${label}"`);
    expect(html.match(/<button\b/g)).toHaveLength(1);
  });
  it('shows the default character and a named dialog button before any question is opened', () => {
    const html = renderToStaticMarkup(<JoobiAssistantLauncher />);
    expect(html).toContain('sprout-avatar-v1.png');
    expect(html).toContain('주비에게 물어보기');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('늦어졌어요');
  });
  it('inside the stock detail, wraps the same floating button in a dock that asks about that stock', () => {
    const shell = renderToStaticMarkup(<JoobiAssistantLauncher />);
    const detail = renderToStaticMarkup(<JoobiAssistantLauncher symbol="005930.KS" name="삼성전자" inDialog />);
    expect(shell).not.toContain('data-joobi-dock');
    // eager 그림은 React가 <link rel=preload>를 앞에 붙인다(실제 화면에서는 head로 옮겨진다).
    expect(detail).toMatch(/^(?:<link[^>]*>)*<div[^>]* data-joobi-dock="true">/);
    expect(detail).toContain('주비에게 물어보기');
    expect(detail).toContain('aria-label="주비에게 물어보기 삼성전자, 어떤 점이 궁금하세요?"');
    expect(detail).not.toContain('>질문하기<');
    const buttonClasses = (html: string) => html.match(/<button[^>]*class="([^"]*)"/)?.[1].split(' ') ?? [];
    expect(buttonClasses(detail)).toEqual(expect.arrayContaining(buttonClasses(shell)));
  });
  // 2026-12-11 P2: the clock-change notice stays in the chat and on the home dashboard, not in the launcher subtitle.
  it('keeps a fixed purpose line as the subtitle even while the US clock notice is current', () => {
    const us = renderToStaticMarkup(<JoobiAssistantLauncher symbol="MU" name="마이크론" inDialog />);
    expect(us).not.toContain('늦어졌어요');
    expect(us).toContain('마이크론, 어떤 점이 궁금하세요?');
    state.stocks.investing = [{ symbol: 'MU' }];
    const shell = renderToStaticMarkup(<JoobiAssistantLauncher />);
    expect(shell).not.toContain('늦어졌어요');
    expect(shell).toContain('aria-label="주비에게 물어보기 궁금한 주식 이야기를 들려주세요"');
  });
  it('carries the clock notice into the chat for the US stock being read or a real US holding or watch', () => {
    const none = { investing: [], watching: [] };
    expect(needsUsClockNotice('MU', none)).toBe(true);
    expect(needsUsClockNotice('340810.KQ', { investing: [{ symbol: 'MU' }], watching: [] })).toBe(false);
    expect(needsUsClockNotice(undefined, none)).toBe(false);
    expect(needsUsClockNotice(undefined, { investing: [], watching: [{ symbol: 'SOXL', demo: true }] })).toBe(false);
    expect(needsUsClockNotice(undefined, { investing: [], watching: [{ symbol: 'SOXL' }] })).toBe(true);
  });
});
