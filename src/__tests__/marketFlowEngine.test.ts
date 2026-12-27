import { describe, expect, it } from 'vitest';
import { buildMarketFlowBriefs } from '@/lib/marketFlowEngine';
import { WATCH_TARGETS } from '@/config/marketWatch';
import type { WatchEvent, WatchRun } from '@/lib/marketWatch';

const now = Date.parse('2026-10-31T02:30:00Z');
const stamp = '2026-10-30T20:00:00Z';
const runs: WatchRun[] = [{ scope: 'market', checkedAt: new Date(now).toISOString(), coverage: [], warnings: [] }];
function move(symbol: string, change: number, asOf = stamp): WatchEvent {
  const target = WATCH_TARGETS.find(item => item.symbol === symbol)!;
  return { id: `quote:${symbol}`, kind: 'move', market: target.market, title: target.label, summary: '',
    meaning: '', path: [], watch: '', limits: '', sectors: target.sectors, status: 'observed', priority: 0,
    asOf, fingerprint: `${symbol}:${change}`, firstSeenAt: asOf, updatedAt: asOf, lastObservedAt: asOf, history: [],
    sources: [{ label: 'fixture', url: 'https://finance.yahoo.com/', at: asOf }],
    measure: { symbol, change, unit: '%', date: asOf.slice(0, 10) } };
}
function selloff() {
  return [move('^GSPC', -1.82), move('^IXIC', -2.86), move('INTC', -28.6), move('AMZN', -1.4),
    ...['XLK', 'XLC', 'XLY', 'XLP', 'XLE', 'XLF', 'XLV', 'XLI', 'XLB', 'XLRE', 'XLU'].map((s, i) => move(s, -0.1 - i * .3))];
}
describe('evidence-led market flow engine', () => {
  it('joins market, industry breadth and exceptional company moves without claiming one universal cause', () => {
    const [brief] = buildMarketFlowBriefs(selloff(), runs, now);
    expect(brief.sessionDate).toBe('2026-10-30');
    expect(brief.severity).toBe('large-move');
    expect(brief.pattern).toBe('decline');
    expect(brief.breadth).toEqual({ available: 11, total: 11, declining: 11, advancing: 0 });
    expect(brief.companies[0]).toMatchObject({ symbol: 'INTC', relativeToIndex: -26.78 });
    expect(brief.evidence).toHaveLength(2);
    expect(brief.sectorExplanation).toContain('상대적으로 강한 쪽도 하락');
    expect(brief.summary).toContain('여러 업종');
  });
  it('does not count the semiconductor ETF twice in broad industry coverage', () => {
    const [brief] = buildMarketFlowBriefs([...selloff(), move('SOXX', -8.24)], runs, now);
    expect(brief.breadth?.available).toBe(11);
  });
  it('keeps quiet observations in the denominator and deduplicates identical observations', () => {
    const events = selloff(); events.push(...events);
    expect(buildMarketFlowBriefs(events, runs, now)[0].breadth?.available).toBe(11);
  });
  it('does not compare different sessions or invent a missing index', () => {
    expect(buildMarketFlowBriefs([move('^GSPC', -1), move('^IXIC', -2, '2026-10-29T20:00:00Z')], runs, now)).toEqual([]);
    expect(buildMarketFlowBriefs([move('^GSPC', -1)], runs, now)).toEqual([]);
  });
  it('does not mix early-session sectors or indexes with later intraday prices', () => {
    const early = '2026-10-30T14:00:00Z'; const late = '2026-10-30T17:00:00Z';
    expect(buildMarketFlowBriefs([move('^GSPC', -1, late), move('^IXIC', -2, early)], runs, now)).toEqual([]);
    const [brief] = buildMarketFlowBriefs([move('^GSPC', -1, late), move('^IXIC', -2, late), move('XLK', -6, early)], runs, now);
    expect(brief.breadth?.available).toBe(0);
  });
  it('uses the real closing time on a half day (2026-12-24 closed at 13:00 in New York)', () => {
    const halfDay = Date.parse('2026-12-27T13:00:00Z');
    const pair = (first: string, second: string) => buildMarketFlowBriefs([move('^GSPC', .71, first), move('^IXIC', .63, second), move('XLK', .4, '2026-12-24T18:00:00Z')], runs, halfDay);
    const [brief] = pair('2026-12-24T18:41:06Z', '2026-12-24T22:15:59Z'); // 13:41과 17:15, 둘 다 마감 뒤에 찍힌 같은 날의 마지막 값
    expect(brief).toMatchObject({ sessionDate: '2026-12-24', headline: '미국 주요 지수가 함께 올랐어요' });
    expect(brief.breadth?.available).toBe(1);
    expect(pair('2026-12-24T16:00:00Z', '2026-12-24T18:41:06Z')).toEqual([]); // 11시와 마감 뒤는 여전히 섞지 않는다
  });
  it('ignores previous-session company crashes when explaining the current session', () => {
    const [brief] = buildMarketFlowBriefs([...selloff(), move('GOOGL', -12.6, '2026-10-29T20:00:00Z')], runs, now);
    expect(brief.companies.some(item => item.symbol === 'GOOGL')).toBe(false);
  });
  it('fails closed on contradictory values at the same timestamp', () => {
    expect(buildMarketFlowBriefs([...selloff(), move('^IXIC', 3)], runs, now)).toEqual([]);
  });
  it('rejects nonfinite, future and undated values', () => {
    for (const invalid of [move('^IXIC', NaN), move('^IXIC', -3, '2026-11-01T20:00:00Z'),
      { ...move('^IXIC', -3), measure: { ...move('^IXIC', -3).measure!, date: '2026-10-29' } }]) {
      expect(buildMarketFlowBriefs([move('^GSPC', -1), invalid], runs, now)).toEqual([]);
    }
  });
  it('does not treat one falling sector as widespread weakness', () => {
    const [brief] = buildMarketFlowBriefs([move('^GSPC', -1.8), move('^IXIC', -2.8), move('XLK', -5)], runs, now);
    expect(brief.summary).not.toContain('여러 업종');
    expect(brief.sectorExplanation).toBeNull();
  });
  it('separates Korean index observations from US sector proxies', () => {
    const kr = [move('^KS11', -3.48, '2026-10-30T06:30:00Z'), move('^KQ11', -3.83, '2026-10-30T06:30:00Z')];
    const brief = buildMarketFlowBriefs([...selloff(), ...kr], runs, now).find(item => item.market === 'kr')!;
    expect(brief.breadth).toBeNull(); expect(brief.evidence).toEqual([]); expect(brief.companies).toEqual([]);
  });
  it('shows old data as delayed, and does not reuse dated explanations for another day', () => {
    expect(buildMarketFlowBriefs(selloff(), [], now)[0].freshness).toBe('delayed');
    const next = selloff().map(e => move(e.measure!.symbol, e.measure!.change, '2026-11-02T21:00:00Z'));
    expect(buildMarketFlowBriefs(next, [], Date.parse('2026-11-03T01:00:00Z'))[0].explanationState).toBe('awaiting-evidence');
    expect(buildMarketFlowBriefs(selloff(), runs, now + 5 * 86400000)).toEqual([]);
  });
  it('does not label a small same-direction session as conflicting directions', () => {
    const [brief] = buildMarketFlowBriefs([move('^GSPC', .1), move('^IXIC', .2)], runs, now);
    expect(brief.headline).toContain('변화가 크지');
    expect(brief.severity).toBe('ordinary');
  });
  it('says which index rose and which fell when they part ways', () => {
    const kr = (kospi: number, kosdaq: number) => buildMarketFlowBriefs([move('^KS11', kospi, '2026-10-30T06:30:00Z'), move('^KQ11', kosdaq, '2026-10-30T06:30:00Z')], runs, now)[0];
    const us = (sp: number, nasdaq: number) => buildMarketFlowBriefs([move('^GSPC', sp), move('^IXIC', nasdaq)], runs, now)[0];
    expect(kr(.44, -.45)).toMatchObject({ pattern: 'mixed', headline: '코스피는 올랐고 코스닥은 내렸어요', summary: '코스피 +0.44%, 코스닥 -0.45%예요.' });
    expect(kr(-1.2, 2.1).headline).toBe('코스피는 내렸고 코스닥은 올랐어요');
    expect(us(-.6, .9).headline).toBe('S&P 500은 내렸고 나스닥은 올랐어요');
  });
  it('names the index that moved first when the other one barely did', () => {
    const headline = (kospi: number, kosdaq: number) => buildMarketFlowBriefs([move('^KS11', kospi, '2026-10-30T06:30:00Z'), move('^KQ11', kosdaq, '2026-10-30T06:30:00Z')], runs, now)[0].headline;
    expect(headline(.5, .1)).toBe('코스피는 올랐고 코스닥은 변화가 크지 않아요');
    expect(headline(-.5, .29)).toBe('코스피는 내렸고 코스닥은 변화가 크지 않아요');
    expect(headline(-.1, 1.4)).toBe('코스닥은 올랐고 코스피는 변화가 크지 않아요');
    expect(headline(0, -.3)).toBe('코스닥은 내렸고 코스피는 변화가 크지 않아요');
  });
  it('talks about differences between industries only when some rose and some fell', () => {
    const sectors = ['XLK', 'XLC', 'XLY', 'XLP', 'XLE', 'XLF', 'XLV', 'XLI', 'XLB', 'XLRE', 'XLU'];
    const breadth = (changes: number[]) => buildMarketFlowBriefs([move('^GSPC', .71), move('^IXIC', .63), ...changes.map((change, i) => move(sectors[i], change))], runs, now)[0].summary.replace(/^.*?예요\.\s?/, '');
    const some = (up: number, down: number, flat = 0) => [...Array(up).fill(.4), ...Array(down).fill(-.4), ...Array(flat).fill(0)];
    expect(breadth(some(11, 0))).toBe('확인된 미국 업종 ETF 11개가 모두 올라 상승이 여러 업종에 걸쳤어요.');
    expect(breadth(some(0, 11))).toBe('확인된 미국 업종 ETF 11개가 모두 내려 하락이 여러 업종에 걸쳤어요.');
    expect(breadth(some(9, 2))).toBe('확인된 미국 업종 ETF 11개 중 9개가 올라 상승이 여러 업종에 걸쳤어요.');
    expect(breadth(some(3, 8))).toBe('미국 업종 ETF 11개 중 8개는 내리고 3개는 올라 업종별 차이가 있어요.');
    expect(breadth(some(6, 0, 4))).toBe('미국 업종 ETF 10개 중 6개가 올랐어요.');
    expect(breadth(some(0, 0, 11))).toBe('');
    expect(breadth(some(7, 0))).toBe('');
  });
  it('does not promote related headlines to causal evidence', () => {
    const news = { ...move('INTC', -28.6), kind: 'market-news' as const, status: 'reported' as const,
      sources: [{ title: '급락 원인 확정이라는 미검증 제목', label: 'fixture', url: 'https://example.com/news', at: stamp }] };
    const [brief] = buildMarketFlowBriefs([...selloff(), news], runs, now, []);
    expect(brief.evidence).toEqual([]); expect(brief.explanationState).toBe('awaiting-evidence');
    expect(brief.relatedNews).toHaveLength(1);
  });
});
