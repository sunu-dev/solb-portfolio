import { expect, it } from 'vitest';
import { yahooPreviousClose } from '@/utils/yahooPreviousClose';
import { GET } from '@/app/api/ws-token/route';

it('전일 종가 우선, 5일 조회 기준가는 사용하지 않는다', () => {
  const result = { meta: { previousClose: 110, chartPreviousClose: 90 }, indicators: { quote: [{ close: [95, 100, 105, 110, 120] }] } };
  expect(yahooPreviousClose(result)).toBe(110);
  expect(yahooPreviousClose({ ...result, meta: {} })).toBe(110);
});
it('직전 일봉이 누락되면 며칠 전 종가나 현재가로 0%를 만들어내지 않는다', () => {
  expect(yahooPreviousClose({ indicators: { quote: [{ close: [90, 100, null, 120] }] } })).toBeNull();
  expect(yahooPreviousClose({ meta: {} })).toBeNull();
});
it('폐쇄된 실시간 경로는 API 키를 전달하지 않는다', async () => {
  const response = await GET();
  expect(response.status).toBe(410);
  expect(await response.json()).not.toHaveProperty('token');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});
it('일봉의 전일 종가가 비면 같은 지수의 장중 차트가 밝힌 전일 종가만 쓴다 (코스닥 2026-12-08)', async () => {
  const { buildYahooQuote, withIntradayPreviousClose } = await import('@/utils/yahooQuote');
  const daily = { meta: { regularMarketPrice: 725.13 }, indicators: { quote: [{ close: [707.27, null, 725.13] }] } };
  const missing = buildYahooQuote(daily, true);
  expect(missing?.pc).toBeNull();
  const urls: string[] = [];
  const read = async (url: string) => { urls.push(url); return { chart: { result: [{ meta: { symbol: '^KQ11', previousClose: 729.53 } }] } }; };
  const fixed = await withIntradayPreviousClose('^KQ11', daily, missing, read);
  expect(fixed).toMatchObject({ c: 725.13, pc: 729.53, dp: -0.6 });
  expect(urls).toEqual(['https://query1.finance.yahoo.com/v8/finance/chart/%5EKQ11?range=1d&interval=5m']);
  // Another symbol's close, a missing close, or a failed request keeps the comparison unknown.
  const other = async () => ({ chart: { result: [{ meta: { symbol: '^KS11', previousClose: 5328.41 } }] } });
  expect((await withIntradayPreviousClose('^KQ11', daily, missing, other))?.pc).toBeNull();
  expect((await withIntradayPreviousClose('^KQ11', daily, missing, async () => ({ chart: { result: [{ meta: { symbol: '^KQ11' } }] } })))?.pc).toBeNull();
  expect((await withIntradayPreviousClose('^KQ11', daily, missing, async () => { throw new Error('down'); }))?.pc).toBeNull();
  // A quote that already has its close makes no extra request.
  const complete = buildYahooQuote({ ...daily, meta: { ...daily.meta, previousClose: 729.53 } }, true);
  urls.length = 0;
  expect(await withIntradayPreviousClose('^KQ11', daily, complete, read)).toBe(complete);
  expect(urls).toHaveLength(0);
});
