import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StockItem } from '@/config/constants';
import MarketFlowBriefing from '@/components/market/MarketFlowBriefing';
import type { MarketFlowBrief } from '@/lib/marketFlowEngine';

const brief = {
  id: 'reading-brief', market: 'kr', sessionDate: '2026-12-08', asOf: '2026-12-08T11:05:00Z', checkedAt: null,
  freshness: 'current', severity: 'ordinary', pattern: 'broad-up', headline: '한국 주요 지수가 함께 올랐어요', summary: '코스피 +2.00%예요.',
  benchmarks: [], breadth: null, sectorExplanation: null, sectors: [], companies: [], explanationState: 'awaiting-evidence',
  evidence: [], recentReleases: [], relatedNews: [{ title: '기사', url: 'https://example.com/a', at: '2026-12-08T11:49:00Z' }],
  nextChecks: [], limitations: [],
} as unknown as MarketFlowBrief;
const owned = { symbol: '005930.KS', name: '삼성전자', shares: 1, avgCost: 100 } as StockItem;

describe('report briefing reads short first (2026-12-08 review)', () => {
  it.each([false, true])('starts folded (compact=%s)', compact => {
    const html = renderToStaticMarkup(<MarketFlowBriefing brief={brief} holdings={[]} compact={compact} />);
    expect(html).toMatch(/<details class="[^"]*"><summary[^>]*>왜 움직였고/);
    expect(html).not.toMatch(/<details[^>]*open=""[^>]*><summary[^>]*>왜 움직였고/);
  });

  it('leaves out the holdings section for a visitor with no stocks', () => {
    const html = renderToStaticMarkup(<MarketFlowBriefing brief={brief} holdings={[]} />);
    expect(html).not.toContain('내 투자와 연결해서 보면');
    expect(html).not.toContain('해석하지 마세요');
  });

  it('keeps the holdings section, without a lecture, when stocks are not connected', () => {
    const html = renderToStaticMarkup(<MarketFlowBriefing brief={{ ...brief, market: 'us' } as MarketFlowBrief} holdings={[owned]} />);
    expect(html).toContain('내 투자와 연결해서 보면');
    expect(html).toContain('보유 종목 중 이 브리핑과 직접 연결된 종목은 없어요');
  });

  it('writes dates one way: "12월 8일"', () => {
    const html = renderToStaticMarkup(<MarketFlowBriefing brief={brief} holdings={[]} />);
    expect(html).toContain('한국 12월 8일 거래일');
    expect(html).toContain('12월 8일 20:49');
    expect(html).not.toContain('2026-12-08');
  });
});
