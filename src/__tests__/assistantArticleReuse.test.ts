import { afterEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ create: vi.fn(), cost: vi.fn().mockResolvedValue(undefined) }));
const replay = (result: Promise<{ content: unknown[] }>) => ({ abort() {}, finalMessage: () => result,
  async *[Symbol.asyncIterator]() { for (const [index, content_block] of (await result).content.entries()) yield { type: 'content_block_start', index, content_block }; } });
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  static APIError = class extends Error {};
  messages = { stream: (request: unknown) => replay(Promise.resolve(state.create(request))) };
} }));
vi.mock('@/lib/aiCostLedger', () => ({ recordAiCost: state.cost }));
import { collectAssistantArticles } from '@/lib/assistantArticleSources';
import type { AssistantEvidencePacket } from '@/lib/assistantEvidence';
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it('searches for a sector business event once, separately from an already cached price-move search', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'unit-test-only');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T09:00:00Z'));
  state.create.mockClear();
  const packet: AssistantEvidencePacket = { version: 1, symbol: '^KS11', period: '1d', industryFocus: ['semiconductors'],
    checkedAt: new Date().toISOString(), comparisons: [], evidence: [], gaps: [],
    price: { symbol: '091160.KS', label: 'KODEX 반도체 ETF', day: '2026-11-06', baselineDay: '2026-11-05', at: '2026-11-06T06:30:00Z', price: 100, changePercent: -2, currency: 'KRW' } };
  const result = (title: string, body: string, day: string) => ({ model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 5 }, content: [
    { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://newspim.com/test', content: { title, source: { type: 'text', data: `입력 ${day} 12:00\n` + body.repeat(5) } } } },
  ] });
  state.create.mockResolvedValue(result('국내 반도체주 하락', '국내 반도체주가 전날보다 하락했고 코스피도 하락했다. 보도는 외국인의 순매도가 양쪽 주가에 부담이 됐다고 설명했다.\n', '2026-11-06'));
  await collectAssistantArticles(packet);
  const callsBefore = state.create.mock.calls.length;
  expect(callsBefore).toBeGreaterThan(0);
  state.create.mockResolvedValue(result('국내 반도체 수출 증가', '세관이 발표한 국내 반도체 수출 실적에 따르면 지난달 수출 물량이 늘었다. 다음 분기 주문이 늘었는지는 아직 확인되지 않았다.\n', '2026-11-07'));
  const outlook = { ...packet, sectorOutlook: true as const };
  const articles = await collectAssistantArticles(outlook);
  expect(articles).toMatchObject([{ scope: 'industry', title: '국내 반도체 수출 증가' }]);
  const request = state.create.mock.lastCall?.[0];
  expect(request.messages[0].content).toContain('국내 반도체 업종');
  expect(request.messages[0].content).toContain('2026-10-26 through 2026-11-08');
  expect(request.messages[0].content).not.toContain('priceDirection');
  expect(await collectAssistantArticles(outlook)).toEqual(articles);
  expect(state.create).toHaveBeenCalledTimes(callsBefore + 1);
});

it('reuses fetched company articles across a verified fund and its underlying without another search or duplicate cost', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'unit-test-only');
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-06T00:00:00Z'));
  state.create.mockResolvedValue({ model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 5 }, content: [
    { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://finance.yahoo.com/news/micron-reuse-test',
      content: { title: 'Micron shares and memory demand', source: { type: 'text', data: 'Published 2026-11-05\n' + 'Micron shares fell as policy concerns weighed on semiconductor demand. The report describes investor expectations and does not confirm any decline in customer orders.\n'.repeat(3) } } } },
  ] });
  const packet = (symbol: string): AssistantEvidencePacket => ({ version: 1, symbol, period: '1d', checkedAt: new Date().toISOString(), comparisons: [], evidence: [], gaps: [],
    price: { symbol, label: symbol, day: '2026-11-05', baselineDay: '2026-11-04', at: '2026-11-05T21:00:00Z', price: 100, changePercent: -3, currency: 'USD' } });
  const fundPacket = packet('MUU');
  fundPacket.comparisons = [packet('MU').price!];
  const first = await collectAssistantArticles(fundPacket);
  const callsAfterFirst = state.create.mock.calls.length, costsAfterFirst = state.cost.mock.calls.length;
  const second = await collectAssistantArticles(packet('MU'));
  expect(first).toHaveLength(1);
  expect(first[0].scope).toBe('company');
  expect(second).toEqual(first);
  expect(state.create).toHaveBeenCalledTimes(callsAfterFirst);
  expect(state.cost).toHaveBeenCalledTimes(costsAfterFirst);
});
