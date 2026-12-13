import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import StockDailyBrief, { StockDailyBriefContent } from '@/components/analysis/StockDailyBrief';
import StockDetailIntroduction from '@/components/analysis/StockDetailIntroduction';
import type { DailyBrief } from '@/lib/stockDailyBrief';

const quote = { symbol: 'MU', label: '마이크론', day: '2026-11-27', at: '2026-11-27T18:00:00Z', change: -1.3, unusual: false };
const brief: DailyBrief = {
  symbol: 'MU', quote, checkedAt: quote.at,
  comparisons: [
    { ...quote, symbol: 'SOXX', label: '미국 반도체 ETF', change: -0.5 },
    { ...quote, symbol: '^GSPC', label: '다른 거래일 가격', day: '2026-11-25' },
  ],
  sources: [{ searched: true, title: '참고 기사', url: 'https://example.com/report', publisher: 'example.com', at: quote.at }],
  summary: '이전 문장', background: '검증되지 않은 원인', watch: null, warnings: [],
};

describe('종목 상세의 첫 소개와 가격 비교', () => {
  it('skips the US-only briefing when a Korean company or a fund opens', () => {
    for (const symbol of ['005930.KS', 'SOXL', 'SPY']) {
      expect(renderToStaticMarkup(<StockDailyBrief symbol={symbol} />)).toBe('');
    }
    expect(renderToStaticMarkup(<StockDailyBrief symbol="mu" />)).toContain('브리핑을 확인하고 있어요');
  });
  it('dates the comparison and preserves the distinction between reported and searched dates', () => {
    const html = renderToStaticMarkup(<StockDailyBriefContent brief={brief} />);
    expect(html).toContain('2026-11-27'); expect(html).toContain('전 거래일 종가 대비');
    expect(html).toContain('미국 반도체 ETF'); expect(html).not.toContain('다른 거래일 가격');
    expect(html).toContain('검색일'); expect(html).not.toContain('발행일');
    expect(html).not.toContain('검증되지 않은 원인'); expect(html).not.toContain('이전 문장');
  });
  // 2026-12-11: NVDA showed today's −4.88% next to the previous day's +2.28% under an ISO date.
  it('labels the brief as the previous trading day while a newer session is on screen', () => {
    const text = (quoteAt?: Date) => renderToStaticMarkup(<StockDailyBriefContent brief={brief} quoteAt={quoteAt} />).replace(/<[^>]+>/g, '');
    expect(text(new Date('2026-11-30T15:00:00Z'))).toContain('11월 27일 미국 거래일 마감 · 지난 거래일');
    expect(text(new Date('2026-11-30T15:00:00Z'))).toContain('지난 거래일, 업종과 비교한 등락률');
    expect(text(new Date('2026-11-27T21:30:00Z'))).not.toContain('지난 거래일');
    expect(text()).toContain('11월 27일 미국 거래일 마감');
  });
  it('makes daily direction explicit even in the leveraged ETF introduction', () => {
    const intro = (symbol: string) => renderToStaticMarkup(<StockDetailIntroduction symbol={symbol} isFund />).replace(/<[^>]+>/g, '');
    // 첫 문장이 'N배로 따라가는 ETF'라고 말하므로 둘째 줄은 같은 말 대신 하루 1% 예시로 방향을 보여준다.
    expect(intro('SOXS')).toContain('반대 방향으로 3배'); expect(intro('SOXS')).toContain('1% 오르면 약 3% 내리고');
    expect(intro('SOXL')).toContain('1% 오르면 약 3% 오르고');
    expect(intro('QQQ')).not.toContain('3배');
    expect(intro('MSFT')).not.toContain('클라우드');
  });
});
