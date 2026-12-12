import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import StockDetailQuote, { StockSessionMetrics } from '@/components/analysis/StockDetailQuote';
import { chartDetailPrice, detailSessionPrices, selectDetailPrice, withChartPrice } from '@/lib/stockDetailQuote';
import { buildYahooQuote } from '@/utils/yahooQuote';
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
  it('only prints source-backed OHLC from the same session and keeps genuine flat prices', () => {
    const t = monday / 1000;
    const source = buildYahooQuote({ meta: { regularMarketTime: t, regularMarketPrice: 10, previousClose: 9, regularMarketDayHigh: 11 } })!;
    const quote = { ...source, pc: source.pc!, d: source.d!, dp: source.dp! };
    const price = selectDetailPrice(quote, undefined, 'USD');
    const daily = { s: 'ok', t: [t], c: [10], o: [9.5], h: [11], l: [9], v: [10] };
    const prior = { ...daily, t: [friday / 1000] };
    expect(detailSessionPrices(price, quote, prior, 'USD')).toMatchObject({ previous: 9, open: undefined, high: 11, low: undefined });
    const prices = detailSessionPrices(price, quote, daily, 'USD');
    expect(prices).toMatchObject({ previous: 9, open: 9.5, high: 11, low: 9 });
    expect(renderToStaticMarkup(<StockSessionMetrics prices={prices} currency="USD" />)).toContain('$9.50');
    expect(detailSessionPrices(price, { ...quote, t: friday / 1000 }, prior, 'USD')).toBeNull();
    expect(detailSessionPrices(price, undefined, { ...daily, h: [8] }, 'USD')).toBeNull();
    expect(detailSessionPrices(price, { c: 10, pc: 10, o: 10, h: 10, l: 10, t, provider: 'Finnhub' }, undefined, 'USD'))
      .toMatchObject({ previous: 10, open: 10, high: 10, low: 10 });
    expect(detailSessionPrices(price, { c: 10, pc: 10, o: 10, h: 10, l: 10, t }, undefined, 'USD'))
      .toMatchObject({ previous: 10, open: undefined, high: undefined, low: undefined });
  });
  it('fills the session open, high and low from the same-day Yahoo bar when the meta omits them, never from another day', () => {
    // 005930.KS 2026-12-11: meta has high/low but no open; the 5d/1d response's last bar is that session.
    const kst = 32400, closeTime = Date.parse('2026-12-11T06:30:12Z') / 1000;
    const stamps = ['2026-12-10', '2026-12-11'].map(day => Date.parse(day + 'T00:00:00Z') / 1000);
    const chart = (meta: Record<string, number>, bars = { open: [190000, 178300], high: [191700, 179300], low: [184100, 175900], close: [186900, 175900] }) => ({
      meta: { regularMarketTime: closeTime, regularMarketPrice: 175900, previousClose: 186900, gmtoffset: kst, ...meta },
      timestamp: stamps, indicators: { quote: [bars] },
    });
    const kr = buildYahooQuote(chart({ regularMarketDayHigh: 179300, regularMarketDayLow: 175900 }))!;
    expect(kr).toMatchObject({ o: 178300, h: 179300, l: 175900, reportedSessionFields: ['o', 'h', 'l'] });
    const quote = { ...kr, pc: kr.pc!, d: kr.d!, dp: kr.dp! };
    const price = selectDetailPrice(quote, undefined, 'KRW');
    expect(detailSessionPrices(price, quote, undefined, 'KRW')).toMatchObject({ previous: 186900, open: 178300, high: 179300, low: 175900 });
    // Meta without high/low: the single daily bar supplies them.
    expect(buildYahooQuote(chart({}))).toMatchObject({ o: 178300, h: 179300, l: 175900 });
    // The last bar belongs to an earlier day: nothing is borrowed.
    const stale = buildYahooQuote({ ...chart({}), timestamp: [stamps[0] - 86400, stamps[0]] })!;
    expect(stale.reportedSessionFields).toEqual([]);
    // Without the exchange offset the bar's day cannot be proven.
    const noOffset = chart({ regularMarketDayHigh: 179300 }); delete (noOffset.meta as { gmtoffset?: number }).gmtoffset;
    expect(buildYahooQuote(noOffset)!.reportedSessionFields).toEqual(['h']);
    // A bar open outside the reported range is dropped.
    expect(buildYahooQuote(chart({ regularMarketDayHigh: 177000, regularMarketDayLow: 175900 }))!.reportedSessionFields).toEqual(['h', 'l']);
  });

  it('lays out fewer than four session prices on one line without empty columns', () => {
    const four = renderToStaticMarkup(<StockSessionMetrics prices={{ date: '2026-12-10', previous: 182400, open: 190000, high: 191700, low: 184100 }} currency="KRW" />);
    expect(four).toContain('data-layout="columns"');
    expect(four).toContain('aria-label="12월 10일 거래일 가격"');
    const one = renderToStaticMarkup(<StockSessionMetrics prices={{ date: '2026-12-10', previous: 182400, open: undefined, high: undefined, low: undefined }} currency="KRW" />);
    expect(one).toContain('data-layout="inline"');
    expect(one.match(/<dt>/g)).toHaveLength(1);
    expect(one).not.toContain('시가');
  });

  it('puts one time caption under the price and keeps the source and conversion in one collapsed disclosure', () => {
    const stamp = Date.parse('2026-12-10T20:04:00Z') / 1000;
    const html = quoteHtml({ c: 342.68, pc: 352.27, t: stamp });
    expect(html).toContain('12월 10일 15:04</time> 기준 · 미국 동부시간');
    expect(html).not.toContain('2026년');
    expect(html.match(/<details/g)).toHaveLength(1);
    expect(html).toMatch(/<details[^>]*><summary[^>]*>시세 정보<\/summary>/);
    expect(html).toContain('<dt>시세 출처</dt>');
    expect(html).toContain('<dt>원화로 보기</dt>');
    const kr = quoteHtml({ c: 186900, pc: 182400, t: Date.parse('2026-12-10T06:30:00Z') / 1000 }, 'KRW');
    expect(kr).toContain('12월 10일 15:30</time> 기준 · 한국시간');
    expect(kr).toContain('<dt>달러로 보기</dt>');
  });

  it('uses the quoted currency, previous close, and exchange-local time', () => {
    const stamp = Date.parse('2026-11-27T01:00:00Z') / 1000;
    const us = quoteHtml({ c: 112.5, pc: 100, t: stamp });
    expect(us).toContain('$112.50');
    expect(us).toContain('+$12.50');
    expect(us).toContain('1,330.125원');
    expect(us).toContain('+12.50%');
    expect(us).toMatch(/11월 26일 20:00/);
    expect(us).toContain('미국 동부시간');
    const kr = quoteHtml({ c: 92500, pc: 95500, t: stamp * 1000 }, 'KRW');
    expect(kr).toContain('92,500원');
    expect(kr).toContain('−3,000원');
    expect(kr).toMatch(/11월 27일 10:00/);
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
    expect(html).toContain('일별 차트 가격'); expect(html).toContain('11월 30일');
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
