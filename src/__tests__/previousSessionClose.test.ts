import { describe, expect, it } from 'vitest';
import { yahooPreviousClose, type YahooDailyBars } from '@/utils/yahooPreviousClose';
import { buildYahooQuote, completeYahooQuote, yahooIntradayPreviousClose } from '@/utils/yahooQuote';
import { parseDailyQuote } from '@/lib/stockDailyBriefCollector';

/* 2026-12-23 밤에 실제로 받은 자료 모양. 값은 그날의 종가다. */
type Bar = [day: number, close: number | null];
const NY = { gmtoffset: -18000, exchangeTimezoneName: 'America/New_York' }, SEOUL = { gmtoffset: 32400, exchangeTimezoneName: 'Asia/Seoul' };
const us = (day: number, hour = 14, minute = 30) => Date.UTC(2026, 11, day, hour, minute) / 1000;
const kr = (day: number, hour = 0, minute = 0) => Date.UTC(2026, 11, day, hour, minute) / 1000;
const chart = (symbol: string, zone: typeof NY, open: (day: number) => number, bars: Bar[], time: number, price: number) => ({
  meta: { symbol, ...zone, regularMarketTime: time, regularMarketPrice: price },
  timestamp: bars.map(([day]) => open(day)), indicators: { quote: [{ close: bars.map(([, close]) => close) }] },
});
const intraday = (symbol: string, previousClose: number, ended: number, stamp: number) => ({ chart: { result: [{ meta: { symbol, previousClose }, timestamp: [stamp], indicators: { quote: [{ close: [ended] }] } }] } });
const SP: Bar[] = [[17, 7196.6], [18, 7301.33], [21, 7349.16]];

describe('바로 앞 거래일의 종가', () => {
  it('전날 봉이 통째로 빠져도 이틀 전 종가와 비교하지 않는다 (S&P 500 +0.23% → -0.42%)', () => {
    const quote = (bars: Bar[], time = us(22, 21, 0), price = 7318.07) => buildYahooQuote(chart('^GSPC', NY, us, bars, time, price), true)?.dp;
    expect(quote([...SP, [22, 7318.07]])).toBe(-0.42);
    expect(quote(SP)).toBe(-0.42);
    expect(quote([...SP, [22, null]])).toBe(-0.42);
    // 다음 날 봉이 먼저 생겨도 시세가 찍힌 날을 기준으로 앞날을 찾는다.
    expect(quote([...SP, [22, 7318.07], [23, null]])).toBe(-0.42);
    // 12/23 장중인데 12/22 봉이 비었거나 빠졌으면 모른다고 한다.
    expect(quote([...SP, [22, null], [23, 7345.3]], us(23, 15), 7345.3)).toBeNull();
    expect(quote([...SP, [23, 7345.3]], us(23, 15), 7345.3)).toBeNull();
  });
  it('휴장일과 주말은 빠진 봉으로 보지 않는다', () => {
    const close = (zone: typeof NY, open: typeof us, bars: Bar[], time: number) => yahooPreviousClose(chart('X', zone, open, bars, time, 1) as YahooDailyBars);
    expect(close(NY, us, [[24, 100], [28, 101]], us(28, 15))).toBe(100);
    expect(close(SEOUL, kr, [[24, 200], [28, 201]], kr(28, 5))).toBe(200);
    expect(close(NY, us, [[18, 100], [21, 101]], us(21, 15))).toBe(100);
    // 12/31은 국장만 쉰다.
    const jan4 = Date.UTC(2027, 0, 4) / 1000;
    const newYear = (zone: typeof NY, open: number) => yahooPreviousClose({ meta: { ...zone, regularMarketTime: jan4 + (zone === NY ? 55000 : 21600) }, timestamp: [open, jan4 + (zone === NY ? 52200 : 0)], indicators: { quote: [{ close: [300, 301] }] } });
    expect(newYear(SEOUL, kr(30))).toBe(300);
    expect(newYear(NY, us(30))).toBeNull();
  });
  it('환율 일봉은 하루 밀려 있어 쓰지 않는다', () => {
    const daily = chart('USDKRW=X', { gmtoffset: 0, exchangeTimezoneName: 'Europe/London' }, kr, [[21, 1342.4], [22, 1331.51], [23, 1339.48]], kr(23, 15), 1339.48);
    expect(yahooPreviousClose(daily)).toBeNull();
    expect(yahooIntradayPreviousClose('USDKRW=X', intraday('USDKRW=X', 1336.6, 1336.97, kr(22, 23, 55)), daily)).toBe(1336.6);
  });
  it('야후가 줄임 이름 KRW=X로 답해도 같은 환율로 받는다 (2026-12-24 홈에서 미확인으로 보이던 것)', async () => {
    const daily = chart('KRW=X', { gmtoffset: 0, exchangeTimezoneName: 'Europe/London' }, kr, [[22, 1331.51], [23, 1336.33], [24, 1335.68]], kr(24, 1, 47), 1335.68);
    const quote = (name: string) => completeYahooQuote('USDKRW=X', daily, async () => intraday(name, 1336.89, 1337.12, kr(23, 23, 55)));
    expect(await quote('KRW=X')).toMatchObject({ pc: 1336.89, d: -1.21, dp: -0.09 });
    expect(await quote('USDKRW=X')).toMatchObject({ pc: 1336.89, dp: -0.09 });
    expect(await quote('JPY=X')).toMatchObject({ c: 1335.68, pc: null, dp: null });
    expect(await quote('EURKRW=X')).toMatchObject({ pc: null, dp: null });
  });
});

describe('장중 차트가 밝힌 전일 종가', () => {
  const kosdaq = chart('^KQ11', SEOUL, kr, [[17, 743.46], [18, 746.92], [21, 759.19], [22, null], [23, null]], kr(23, 11, 5), 740.53);
  it('며칠 전 종가를 되풀이한 값은 쓰지 않는다 (코스닥 746.92는 12/18 종가, 12/22는 744.27)', async () => {
    const quote = await completeYahooQuote('^KQ11', kosdaq, async () => intraday('^KQ11', 746.92, 744.09, kr(22, 5, 55)));
    expect(quote).toMatchObject({ c: 740.53, pc: null, dp: null });
    expect((await completeYahooQuote('^KQ11', kosdaq, async () => intraday('^KQ11', 744.27, 744.09, kr(22, 5, 55))))?.dp).toBe(-0.5);
  });
  it('전날 실제로 같은 값에서 끝났으면 그대로 쓴다 (미국 10년물 5.011)', () => {
    const tnx = chart('^TNX', NY, us, [[18, 4.98], [21, 5.011], [22, null], [23, 5.024]], us(23, 15), 5.024);
    expect(yahooIntradayPreviousClose('^TNX', intraday('^TNX', 5.011, 5.011, us(22, 20)), tnx)).toBe(5.011);
  });
  it('종목은 같은 가격에서 다시 끝나는 일이 흔해 밝힌 값을 믿는다', () => {
    const stock = chart('068270.KS', SEOUL, kr, [[17, 213500], [21, 219000], [22, null], [23, 215000]], kr(23, 6, 30), 215000);
    expect(yahooIntradayPreviousClose('068270.KS', intraday('068270.KS', 213500, 213000, kr(22, 5, 55)), stock)).toBe(213500);
  });
});

describe('종목 시세', () => {
  const nvda = chart('NVDA', NY, us, [[18, 141.22], [21, 141.44], [22, null], [23, 136.38]], us(23, 15), 136.38);
  it('전날 일봉이 비면 버리기 전에 장중 차트를 먼저 확인한다', async () => {
    expect(await completeYahooQuote('NVDA', nvda, async () => intraday('NVDA', 134.93, 134.91, us(22, 20, 55)))).toMatchObject({ c: 136.38, pc: 134.93, dp: 1.07 });
  });
  it('그래도 전일 종가를 모르면 등락을 지어내지 않고 비운다', async () => {
    expect(await completeYahooQuote('NVDA', nvda, async () => { throw new Error('down'); })).toBeNull();
  });
  it('종목 상세의 하루 변화도 빈 날을 건너뛰지 않는다', () => {
    const body = { chart: { result: [nvda] } }, now = us(23, 15, 31) * 1000;
    expect(parseDailyQuote('NVDA', '엔비디아', body, now)).toBeNull();
    expect(parseDailyQuote('NVDA', '엔비디아', body, now, 134.93)?.change).toBeCloseTo(1.07, 2);
  });
});
