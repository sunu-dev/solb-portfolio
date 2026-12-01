import { describe, expect, it, vi } from 'vitest';
import { readLatestIntraday } from '@/lib/intradaySource';
import { latestIntradaySession, tradingDate } from '@/lib/intradayCandles';
const ts = (value: string) => Date.parse(value) / 1000;
const now = Date.parse('2026-10-10T12:00:00Z');
const fixture = (times: number[], timeZone = 'America/New_York') => ({ meta: { exchangeTimezoneName: timeZone }, timestamp: times,
  indicators: { quote: [{ open: times.map(() => 100), high: times.map(() => 103), low: times.map(() => 99), close: times.map(() => 102), volume: times.map(() => 10) }] } });
describe('latest intraday trading session', () => {
  it('uses an announced session close only on the actual bar date without manufacturing any future prices', () => {
    const start = ts('2026-10-09T13:30:00Z');
    const end = start + 3.5 * 3600;
    const item = fixture([start, start + 300]);
    const withEnd = (end: number) => latestIntradaySession({ ...item, meta: { ...item.meta, currentTradingPeriod: { regular: { start, end } } } }, now);
    expect(withEnd(end)).toMatchObject({ sessionEnd: end, t: [start, start + 300], c: [102, 102] });
    expect(withEnd(end + 86400)?.sessionEnd).toBeUndefined();
    expect(withEnd(start)?.sessionEnd).toBeUndefined();
  });
  it('shows Friday on a weekend and never combines multiple trading days', () => {
    const t = ['2026-10-08T19:55:00Z', '2026-10-09T13:30:00Z', '2026-10-09T19:55:00Z'].map(ts);
    const result = latestIntradaySession(fixture(t), now)!;
    expect(result.sessionDate).toBe('2026-10-09');
    expect(result.t).toEqual(t.slice(1));
    expect(result.asOf).toBe(t[2]);
  });
  it('uses exchange dates, including US sessions that extend past midnight in Korea', () => {
    expect(tradingDate(ts('2026-10-09T19:55:00Z'), 'America/New_York')).toBe('2026-10-09');
    expect(tradingDate(ts('2026-10-09T19:55:00Z'), 'Asia/Seoul')).toBe('2026-10-10');
    const result = latestIntradaySession(fixture([ts('2026-10-08T00:00:00Z'), ts('2026-10-09T00:00:00Z')], 'Asia/Seoul'), now)!;
    expect(result.sessionDate).toBe('2026-10-09');
    expect(result.t).toHaveLength(1);
  });
  it('sorts and deduplicates timestamps to keep the chart valid', () => {
    const a = ts('2026-10-09T13:30:00Z'), b = a + 300;
    expect(latestIntradaySession(fixture([b, a, a]), now)?.t).toEqual([a, b]);
  });
  it('drops invalid and future candles without inventing missing prices', () => {
    const a = ts('2026-10-09T13:30:00Z');
    const input = fixture([a, a + 300, now / 1000 + 3600]);
    input.indicators.quote[0].high[1] = NaN;
    const result = latestIntradaySession(input, now)!;
    expect(result.t).toEqual([a]);
    expect(result.c).toEqual([102]);
  });
  it('attaches the provider-confirmed symbol and currency using only the original chart request', async () => {
    const input = fixture([ts('2026-10-09T13:30:00Z')]);
    const fetchChart = vi.spyOn(globalThis, 'fetch');
    try {
      for (const [symbol, currency, verified] of [['MSFT', 'USD', true], ['WRONG', 'USD', false], ['MSFT', 'KRW', false], ['MSFT', undefined, false]] as const) {
        fetchChart.mockResolvedValueOnce(Response.json({ chart: { result: [{ ...input, meta: { ...input.meta, symbol, currency } }] } }));
        const result = await readLatestIntraday('MSFT');
        expect(result.status).toBe('ok');
        if (result.status === 'ok') {
          expect(result.data.symbol).toBe(verified ? 'MSFT' : undefined);
          expect(result.data.currency).toBe(verified ? 'USD' : undefined);
        }
      }
      expect(fetchChart).toHaveBeenCalledTimes(4);
    } finally { fetchChart.mockRestore(); }
  });
  it('does not guess an exchange timezone or fabricate a session', () => {
    expect(latestIntradaySession(fixture([], 'Asia/Seoul'), now)).toBeNull();
    expect(latestIntradaySession(fixture([now / 1000], 'Invalid/Zone'), now)).toBeNull();
    expect(latestIntradaySession({ timestamp: [now / 1000] }, now)).toBeNull();
  });
});
