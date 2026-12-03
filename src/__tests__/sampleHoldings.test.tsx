import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StockItem } from '@/config/constants';
import { withSampleFallback } from '@/lib/sampleHoldings';
import MarketFlowBriefing from '@/components/market/MarketFlowBriefing';
import type { MarketFlowBrief } from '@/lib/marketFlowEngine';

const real = { symbol: 'AAPL', name: '애플', shares: 1, avgCost: 100 } as StockItem;
const demoApple = { symbol: 'AAPL', name: '애플', shares: 3, avgCost: 10, demo: true } as StockItem;
const demoSamsung = { symbol: '005930.KS', name: '삼성전자', shares: 3, avgCost: 10, demo: true } as StockItem;

describe('체험 샘플로 연결 보여주기', () => {
  it('실제 종목이 있으면 샘플은 쓰지 않는다', () => {
    expect(withSampleFallback([real, demoSamsung])).toEqual({ stocks: [real], sample: false });
  });
  it('실제 종목이 없고 샘플만 있으면 샘플을 연결에 쓰고 샘플이라고 알린다', () => {
    const result = withSampleFallback([demoApple, demoSamsung]);
    expect(result.sample).toBe(true);
    expect(result.stocks.map(stock => stock.symbol)).toEqual(['AAPL', '005930.KS']);
    expect(result.stocks.every(stock => !stock.demo)).toBe(true);
    // 원본 기록(저장되는 샘플 표시)은 바꾸지 않는다
    expect(demoApple.demo).toBe(true);
  });
  it('아무 종목도 없으면 비어 있다', () => {
    expect(withSampleFallback([])).toEqual({ stocks: [], sample: false });
  });

  it('브리핑은 샘플 연결을 샘플 기준이라고 밝히고 조사를 이름에 맞춘다', () => {
    const brief: MarketFlowBrief = {
      id: 'test-brief', market: 'us', sessionDate: '2026-11-03', asOf: '2026-11-03T01:00:00Z', checkedAt: null,
      freshness: 'current', severity: 'ordinary', pattern: 'mixed', headline: '시험용 시장 소식', summary: '가상 자료예요.',
      benchmarks: [], breadth: null, sectorExplanation: null, sectors: [], companies: [], explanationState: 'sourced',
      evidence: [{ id: 'src', market: 'us', sessionDate: '2026-11-03', availableAfter: '2026-11-03T00:00:00Z', scope: 'company', symbols: ['AAPL'], title: '시험', fact: '가상', interpretation: '연결', next: '다음', sources: [] }],
      recentReleases: [], relatedNews: [], nextChecks: [], limitations: [],
    } as unknown as MarketFlowBrief;
    const { stocks, sample } = withSampleFallback([demoApple]);
    const html = renderToStaticMarkup(<MarketFlowBriefing brief={brief} holdings={stocks} sample={sample} />);
    expect(html).toContain('체험용 샘플 종목 중 애플이 이 브리핑과 연결돼요');
    expect(html).not.toMatch(/\(가\)/); // 괄호 조사를 그대로 노출하지 않는다
    const none = renderToStaticMarkup(<MarketFlowBriefing brief={brief} holdings={withSampleFallback([demoSamsung]).stocks} sample />);
    expect(none).toContain('체험용 샘플 종목 중에는 이 브리핑과 직접 연결된 종목이 없어요');
  });
});
