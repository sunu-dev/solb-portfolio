import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import StockDetailQuote from '@/components/analysis/StockDetailQuote';
import { chartDetailPrice, selectDetailPrice, withChartPrice } from '@/lib/stockDetailQuote';
import type { IntradayCandles } from '@/lib/intradayCandles';
import type { StockCurrency } from '@/utils/stockCurrency';

const friday = Date.parse('2026-11-27T18:00:00Z');
const monday = Date.parse('2026-11-30T14:30:00Z');
const fx = { rate: 1330.125, stale: false };

function quoteHtml(data: Parameters<typeof selectDetailPrice>[0], currency: StockCurrency = 'USD') {
  const quote = selectDetailPrice(data, undefined, currency);
  return renderToStaticMarkup(<StockDetailQuote quote={quote} currency={currency} fx={fx} loading={false} onRetry={() => {}} />);
}

describe('종목 상세 가격과 기준', () => {
  it('uses the quoted currency, previous close, and exchange-local time', () => {
    const stamp = Date.parse('2026-11-27T01:00:00Z') / 1000;
    const us = quoteHtml({ c: 112.5, pc: 100, t: stamp });
    expect(us).toContain('$112.50');
    expect(us).toContain('+$12.50');
    expect(us).toContain('1,330.125원');
    expect(us).toContain('+12.50%');
    expect(us).toMatch(/11\. 26\. 20:00/);
    expect(us).toContain('미국 동부시간');
    const kr = quoteHtml({ c: 92500, pc: 95500, t: stamp * 1000 }, 'KRW');
    expect(kr).toContain('92,500원');
    expect(kr).toContain('−3,000원');
    expect(kr).toMatch(/11\. 27\. 10:00/);
    expect(kr).toContain('한국시간');
  });

  it('shows only a supported change, independently from whether the quote time is known', () => {
    const missing = quoteHtml({ c: 10, d: 0, dp: 0 });
    expect(missing).not.toContain('종가와 같');
    expect(missing).toContain('시세 기준 시각 미확인');
    expect(quoteHtml({ c: 10, pc: 10 })).toContain('종가와 같');
    const partial = quoteHtml({ c: 0.005, dp: 4 });
    expect(partial).toContain('$0.005');
    expect(partial).toContain('+4.00%');
    expect(partial).not.toContain('+$0.00');
    expect(quoteHtml({ c: 10, d: 2, dp: -3 })).not.toContain('종가 대비');
  });

  it('labels the daily fallback by its trading date and never uses its bar timestamp as a live trade', () => {
    const daily = { c: [94, 97], t: [friday / 1000, monday / 1000] };
    const fromDaily = selectDetailPrice({ c: 100, pc: 80, t: friday }, daily, 'USD');
    expect(fromDaily).toMatchObject({ source: 'daily', price: 97, change: undefined });
    const html = renderToStaticMarkup(<StockDetailQuote quote={fromDaily} currency="USD" fx={{ rate: 1400, stale: true }} loading={false} onRetry={() => {}} />);
    expect(html).toContain('일별 차트 가격'); expect(html).toContain('11. 30.');
    expect(html).not.toContain('09:30'); expect(html).not.toContain('종가 대비');
    expect(html).not.toContain('135,800원'); expect(html).toContain('환율을 확인하지 못했어요');
    expect(selectDetailPrice({ c: -20 }, daily, 'USD')?.price).toBe(97);
    expect(selectDetailPrice({ c: 99, t: monday }, daily, 'USD')?.source).toBe('quote');
  });

  it('keeps the latest verified session when the stock quote or daily chart is older, without copying its change', () => {
    const snapshot: IntradayCandles = {
      s: 'ok', symbol: 'AAPL', currency: 'USD', timeZone: 'America/New_York', interval: '5m', sessionDate: '2026-11-30',
      t: [monday / 1000], asOf: monday / 1000, c: [102.2], o: [100], h: [103], l: [100], v: [12],
    };
    const point = chartDetailPrice(snapshot, 'AAPL', 'USD');
    const old = selectDetailPrice({ c: 100, t: friday, pc: 90 }, undefined, 'USD');
    expect(withChartPrice(old, point, 'AAPL', 'USD')).toMatchObject({ source: 'intraday', price: 102.2, change: undefined });
    const oldDaily = selectDetailPrice(undefined, { c: [95], t: [friday / 1000] }, 'USD');
    expect(withChartPrice(oldDaily, point, 'AAPL', 'USD')).toBe(point);
    expect(withChartPrice(null, point, 'AAPL', 'USD')).toBe(point);
    const newQuote = selectDetailPrice({ c: 103, t: monday / 1000 + 300, pc: 100 }, undefined, 'USD');
    expect(withChartPrice(newQuote, point, 'AAPL', 'USD')).toBe(newQuote);
    expect(withChartPrice(null, point, 'MSFT', 'USD')).toBeNull();
    expect(withChartPrice(null, point, 'AAPL', 'KRW')).toBeNull();
    for (const patch of [
      { currency: 'KRW' as const }, { currency: undefined }, { symbol: 'MSFT' }, { timeZone: 'Asia/Seoul' },
      { sessionDate: '2026-11-27' }, { asOf: friday / 1000 }, { c: [0] }, { c: [101, 102] },
    ]) expect(chartDetailPrice({ ...snapshot, ...patch }, 'AAPL', 'USD')).toBeNull();
  });

  it('separates pending from settled missing prices', () => {
    for (const c of [NaN, Infinity, -1, 0]) {
      expect(selectDetailPrice({ c }, undefined, 'KRW')).toBeNull();
      expect(quoteHtml({ c })).not.toContain('$0.00');
    }
    expect(quoteHtml({ c: 0 })).toContain('표시할 가격 자료가 없어요');
    expect(quoteHtml({ c: 0 })).toContain('가격 다시 확인');
    expect(renderToStaticMarkup(<StockDetailQuote quote={null} currency="KRW" fx={fx} loading onRetry={() => {}} />)).toContain('시세와 차트를 확인하고 있어요');
  });
});
