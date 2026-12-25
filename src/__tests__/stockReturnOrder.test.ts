import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const now = Date.parse('2026-12-25T07:00:00Z');
const visit = vi.hoisted(() => ({ stocks: {} as Record<string, unknown> }));
vi.mock('@/hooks/useDiscoveryHistory', () => ({ useDiscoveryHistory: () => ({ ready: true, history: visit }) }));
vi.mock('@/hooks/useNow', () => ({ useNow: () => Date.parse('2026-12-25T07:00:00Z') }));
vi.mock('@/lib/usageTelemetry', () => ({ usageEvent: vi.fn() }));
import StockReturnBrief from '@/components/analysis/StockReturnBrief';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { vi.useRealTimers(); visit.stocks = {}; });
const item = (title: string, hoursAgo: number, marks = {}) => ({ title, link: `https://example.com/${title}`, source: '매체', description: '', pubDate: new Date(now - hoursAgo * 3600000).toISOString(), ...marks });
const items = [item('새 차트 분석', 1, { templated: true }), item('새 공장 착공', 5), item('새 다른 회사 소식', 2, { aboutOther: true }), item('지난 실적 발표', 40)];
const order = () => {
  const html = renderToStaticMarkup(createElement(StockReturnBrief, { owner: 'guest', symbol: 'MU', items, newsStatus: 'ok', price: 0, currency: 'USD', onLearn: () => {} }));
  return { html, titles: items.map(({ title }) => title).sort((a, b) => html.indexOf(`>${a}<`) - html.indexOf(`>${b}<`)) };
};

it('처음 온 사람에게는 이 회사 기사, 다른 회사 기사, 틀에 맞춘 글 차례로 보인다', () => {
  expect(order().titles).toEqual(['새 공장 착공', '지난 실적 발표', '새 다른 회사 소식', '새 차트 분석']);
});

it('다시 온 사람에게 새 기사를 먼저 보일 때도 틀에 맞춘 글은 맨 뒤에 두고 새 기사로 세지 않는다', () => {
  visit.stocks = { MU: { viewedAt: now - 24 * 3600000, news: [] } };
  const { html, titles } = order();
  expect(titles).toEqual(['새 공장 착공', '새 다른 회사 소식', '지난 실적 발표', '새 차트 분석']);
  expect(html).toContain('지난 확인 뒤 발행된 새 기사 2건');
});
