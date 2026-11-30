import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CandleRaw } from '@/config/constants';
import ShortPriceHistory from '@/components/analysis/ShortPriceHistory';
import { buildChartNarrative, dailyAverageReading } from '@/utils/chartNarrative';
import { calcBollingerBands, calcRSI, calcSMA, getBollingerStatus } from '@/utils/technical';
import { buildTimeSeriesContext, extract52wPosition, extractMaPosition, extractRsiTrend } from '@/utils/timeSeries';

vi.mock('@/components/analysis/StockChart', () => ({
  default: ({visibleBars}: { visibleBars: number }) => <div data-visible-bars={visibleBars} />,
}));

function candles(closes: number[]): CandleRaw {
  return {
    s: 'ok', t: closes.map((_, index) => 1700000000 + index * 86400),
    o: closes, c: closes, l: closes.map(price => price - 1), h: closes.map(price => price + 1),
    v: closes.map(() => 100),
  };
}

describe('stock detail evidence and daily chart agree on what was measured', () => {
  it('measures distances from each reference close and reports only the available period', () => {
    const data = candles([60, 120, ...Array(28).fill(90)]);
    const context = buildTimeSeriesContext(data, 'KRW');
    expect(context).toContain('최근 30거래일의 종가 중 최고 120원, 최저 60원');
    expect(context).toContain('최고 종가 대비 -25.0%, 최저 종가 대비 +50.0%');
    expect(context).not.toContain('52주');
    expect(extract52wPosition(candles([0, 90]))).toBeNull();
    expect(extract52wPosition(candles([60, ...Array(252).fill(100)]))).toContain('252거래일의 종가는 변동 없음 (모두 $100)');
  });

  it('pairs each close with the moving average ending that day, including a new crossing', () => {
    const rising = Array.from({ length: 30 }, (_, index) => 101 + index);
    expect(extractMaPosition(candles(rising))).toContain('20일선 위 11거래일째');
    expect(extractMaPosition(candles([...rising].reverse()))).toContain('20일선 아래 11거래일째');
    expect(extractMaPosition(candles([...rising, 80]))).toContain('20일선 아래 1거래일째');
    expect(extractMaPosition(candles(Array(20).fill(0.1)))).toContain('20일 평균과 같음');
    expect(extractMaPosition(candles(rising.slice(0, 19)))).toBeNull();
  });

  it('does not infer a direction before the first change or before enough observations exist', () => {
    const flat = Array(21).fill(100);
    expect(calcRSI(flat)).toEqual([]);
    expect(extractRsiTrend(candles(flat))).toBeNull();
    expect(calcRSI([...flat, 101])).toEqual([100]);
    expect(calcRSI([...flat, 99])).toEqual([0]);
    expect(dailyAverageReading(100, calcSMA(flat, 60).at(-1), 60)).toBe('60거래일의 가격이 필요해요.');
    const narrative = buildChartNarrative({rsiVal: null, bollingerPos: null, price: 100,
      recentHigh: 100, recentLow: 100, sma20: 100, sma60: null, level: 'detail'});
    expect(narrative.cards.find(card => card.term === '이동평균선')?.nowMeans).toBe('마지막 일봉 가격은 20일 평균과 같아요.');
    expect(narrative.cards.find(card => card.term === 'RSI')).toBeUndefined();
  });

  it('distinguishes approaching either band from actually crossing it', () => {
    const bands = {lower: 100, middle: 110, upper: 120};
    for (const price of [100, 101]) expect(getBollingerStatus(price, bands).status).toBe('하단 근접');
    for (const price of [119, 120]) expect(getBollingerStatus(price, bands).status).toBe('상단 근접');
    expect(getBollingerStatus(99, bands).status).toBe('하단 이탈');
    expect(getBollingerStatus(121, bands).status).toBe('상단 이탈');
    const flatBand = calcBollingerBands(Array(21).fill(0.1)).at(-1)!;
    expect(getBollingerStatus(0.1, flatBand).status).toBe('변동 없음');
  });

  it.each([[5, 5], [22, 15], [0, 15]])('limits short-history charts and captions to the selected period (%i)', (range, count) => {
    const html = renderToStaticMarkup(<ShortPriceHistory raw={candles(Array(15).fill(100))}
      status="ready" currency="USD" visibleBars={range} onRetry={() => {}} />);
    expect(html).toContain(`data-visible-bars="${range}"`);
    expect(html).toContain(`${count}거래일의 가격`);
  });
});
