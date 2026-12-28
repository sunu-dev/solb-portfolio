import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsGap } from '@/lib/newsFeed';
import type { DiscoveryHistory } from '@/lib/stockDiscovery';

const now = Date.parse('2026-12-26T04:10:00+09:00'), hour = 3600_000;
const visit = vi.hoisted(() => ({ version: 1, lessons: {}, questions: {}, stocks: {} }) as DiscoveryHistory);
vi.mock('@/hooks/useDiscoveryHistory', () => ({ useDiscoveryHistory: () => ({ ready: true, history: visit }) }));
vi.mock('@/hooks/useNow', () => ({ useNow: () => Date.parse('2026-12-26T04:10:00+09:00') }));
vi.mock('@/lib/usageTelemetry', () => ({ usageEvent: vi.fn() }));
vi.mock('@/lib/stockDiscovery', async original => ({ ...await original<object>(), updateDiscovery: (_: string, mutate: (history: DiscoveryHistory) => void) => { mutate(visit); return true; } }));
// 화면을 문자열로만 그리므로, '여기까지 확인했어요'를 누를 때 할 일은 그릴 때 받아 둔다. JSX를 만드는 모듈은 시험 모드와 운영 모드(Vercel 빌드)가 달라 둘 다 지켜본다.
const button = vi.hoisted(() => {
  const found = { press: () => {}, watch: async (original: () => Promise<object>) => Object.fromEntries(Object.entries(await original()).map(([name, make]) => [name, typeof make !== 'function' ? make : (...args: [unknown, { onClick: () => void }]) => {
    if ('data-brief-ack' in args[1]) found.press = args[1].onClick;
    return make(...args);
  }])) };
  return found;
});
vi.mock('react/jsx-dev-runtime', button.watch);
vi.mock('react/jsx-runtime', button.watch);
import StockReturnBrief from '@/components/analysis/StockReturnBrief';
import StockVisitSummary from '@/components/analysis/StockVisitSummary';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now); });
afterEach(() => { vi.useRealTimers(); visit.stocks = {}; });
const items = [{ title: '삼성전자, 평택 공장 착공', link: 'https://example.com/a', source: '매체', description: '', pubDate: new Date(now - 5 * hour).toISOString() }];
const brief = (newsGap?: NewsGap, news: { items: typeof items; newsStatus: 'ok' | 'empty' | 'error' } = { items, newsStatus: 'ok' }) => renderToStaticMarkup(createElement(StockReturnBrief, { owner: 'guest', symbol: '005930.KS', ...news, newsGap, price: 0, currency: 'KRW', onLearn: () => {}, onRetryNews: () => {} }));
const keptAt = now - 3 * hour;

describe('종목 화면의 최근 소식', () => {
  it('찾아 둔 기사로 채웠으면 언제 찾은 기사인지 알리고 다시 불러올 수 있게 한다', () => {
    const html = brief({ keptAt });
    expect(html).toContain('지금은 새 기사를 다 확인하지 못했어요. 대신 12월 26일 01:10에 찾아 둔 기사로 채웠어요.');
    expect(html).toContain('뉴스 다시 불러오기');
    expect(html).toContain(items[0].title);
  });
  it('채울 기사가 없었으면 다 확인하지 못했다고만 알리고, 다 확인했으면 아무 말도 덧붙이지 않는다', () => {
    expect(brief({})).toContain('지금은 새 기사를 다 확인하지 못했어요.</p>');
    expect(brief()).not.toMatch(/다 확인하지 못했어요|뉴스 다시 불러오기/);
  });
  it('다시 불러오기는 뉴스를 받지 못했을 때도, 기사가 없을 때도 글이 아니라 누를 수 있는 단추로 보인다', () => {
    const css = readFileSync('src/components/analysis/StockReturnBrief.module.css', 'utf8');
    const pressable = [...css.matchAll(/^([^{}\n]+)\{ min-height:44px;/gm)].flatMap(rule => rule[1].split(',').map(part => part.trim()));
    const boxes = ([[brief(undefined, { items: [], newsStatus: 'error' }), '뉴스를 가져오지 못했어요. 새 소식이 없다는 뜻은 아니에요.'], [brief(undefined, { items: [], newsStatus: 'empty' }), '확인된 새 기사가 아직 없어요'], [brief({}), '다 확인하지 못했어요']] as const).map(([html, words]) => {
      const [before, after] = html.split('뉴스 다시 불러오기');
      expect(after).toBeDefined(); expect(before.replace(/\s+/g, ' ')).toContain(words);
      return before.match(/[\s\S]*class="_?(gap|empty)[_"]/)?.[1];
    });
    expect(boxes).toEqual(['gap', 'empty', 'gap']);
    for (const box of boxes) expect(pressable).toContain(`.${box} button`);
  });

  const saved = (gap?: NewsGap, viewedAt?: number) => {
    visit.stocks = viewedAt ? { '005930.KS': { viewedAt, news: [] } } : {};
    brief(gap); button.press();
    return visit.stocks['005930.KS'];
  };
  it('확인을 누르면 다 확인한 때까지만 남겨, 그 뒤에 나온 기사를 다음에 새 기사로 보인다', () => {
    expect(saved()).toMatchObject({ viewedAt: now, news: [expect.any(String)] });
    expect(saved({ keptAt }).viewedAt).toBe(keptAt);
    expect(saved({ keptAt }, keptAt - hour).viewedAt).toBe(keptAt);
  });
  it('지난번에 확인한 때보다 앞으로 되돌리지 않으면서 이번에 본 기사는 남긴다', () => {
    for (const gap of [{ keptAt }, {}]) expect(saved(gap, now - hour)).toMatchObject({ viewedAt: now - hour, news: [expect.any(String)] });
    expect(saved({}).viewedAt).toBe(now);
  });
});

describe('다시 온 사람에게 보이는 한 줄', () => {
  const line = (viewedAt: number, incomplete: boolean) => {
    visit.stocks = { '005930.KS': { viewedAt, news: [] } };
    return renderToStaticMarkup(createElement(StockVisitSummary, { owner: 'guest', symbol: '005930.KS', items, status: 'ok', incomplete, isFund: false, onCompany: () => {}, onNews: () => {} }));
  };
  it('다 확인하지 못했으면 새 기사가 없다고 하지 않는다', () => {
    expect(line(now - hour, true)).toContain('지금은 새 기사를 다 확인하지 못했어요.');
    expect(line(now - hour, false)).toContain('새 기사는 찾지 못했어요.');
    for (const incomplete of [true, false]) expect(line(now - 6 * hour, incomplete)).toContain('새 기사가 1건 있어요.');
  });
});
