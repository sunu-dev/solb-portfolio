vi.mock('next/server', async importOriginal => ({ ...await importOriginal<typeof import('next/server')>(), after: vi.fn() }));
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const rows = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => ({ requireServiceClient: () => ({ from: () => ({ select: () => ({ in: () => ({ abortSignal: rows.read }) }) }) }) }));
vi.mock('@/lib/apiRoute', () => ({ defineRoute: ({ handler }: { handler: (context: unknown) => Promise<Response> }) => (req: NextRequest) => handler({ req }), POLICIES: { general: {} } }));
vi.mock('@/lib/serverLogger', () => ({ logServerApi: vi.fn() }));
vi.mock('@/lib/economicFeed', () => ({ getEconomicFeed: async () => ({ events: [], checkedAt: new Date().toISOString(), warnings: [] }) }));
import { WATCH_TARGETS } from '@/config/marketWatch';
import { mergeWatchEvent, type WatchEvent } from '@/lib/marketWatch';
import { quoteWatchEvent } from '@/lib/marketWatchAnalysis';
import { collectMarketWatch } from '@/lib/marketWatchCollector';
import { afterClose, recordedPreviousClose } from '@/lib/recordedClose';

const at = (time: string) => Date.parse(time) / 1000;
/** 12월 24일 오전의 야후 응답: 코스닥의 12/23 일봉이 비어 있고, 장중 차트의 전일 종가는 더 오래된 12/22 종가였다. */
const kosdaq = (interval: '1d' | '5m') => ({ chart: { result: [{
  meta: { symbol: '^KQ11', regularMarketPrice: 739.1, regularMarketTime: at('2026-12-24T11:00:00+09:00'), gmtoffset: 32400, exchangeTimezoneName: 'Asia/Seoul', ...(interval === '5m' ? { previousClose: 744.27 } : {}) },
  ...(interval === '1d'
    ? { timestamp: [at('2026-12-21T09:00:00+09:00'), at('2026-12-22T09:00:00+09:00'), at('2026-12-23T09:00:00+09:00'), at('2026-12-24T11:00:00+09:00')], indicators: { quote: [{ close: [746.92, 744.27, null, 739.1] }] } }
    : { timestamp: [at('2026-12-23T14:55:00+09:00'), at('2026-12-24T11:00:00+09:00')], indicators: { quote: [{ close: [742.38, 739.1] }] } }),
}] } });
const target = WATCH_TARGETS.find(item => item.symbol === '^KQ11')!;
/** 12월 23일 저녁에 저장된 줄. 그날의 마지막 값 740.53이 공식 종가다. */
const row = (over: Partial<WatchEvent> = {}, measure: Partial<NonNullable<WatchEvent['measure']>> = {}): WatchEvent => ({
  ...mergeWatchEvent(quoteWatchEvent(target, { meta: { regularMarketPrice: 740.53, previousClose: 744.27, regularMarketTime: at('2026-12-23T20:05:40+09:00') } }, Date.parse('2026-12-23T21:00:00+09:00'))!, undefined, '2026-12-23T12:00:00.000Z'), ...over,
  ...(Object.keys(measure).length ? { measure: { symbol: '^KQ11', change: -0.5, unit: '%' as const, date: '2026-12-23', price: 740.53, previousClose: 744.27, ...measure } } : {}) });

describe('the close we wrote down ourselves', () => {
  it('stores the last level and the close it was compared with, for the indexes', () => {
    expect(row().measure).toEqual({ symbol: '^KQ11', change: -0.5, unit: '%', date: '2026-12-23', price: 740.53, previousClose: 744.27 });
    const company = WATCH_TARGETS.find(item => item.symbol === 'NVDA')!;
    expect(quoteWatchEvent(company, { meta: { regularMarketPrice: 10, previousClose: 9, regularMarketTime: 1000 } }, 1_000_000)?.measure).not.toHaveProperty('price');
  });
  it('is used only for the very next session, and only when it was seen after the close', () => {
    expect(recordedPreviousClose(row(), '2026-12-24')).toBe(740.53);
    expect(recordedPreviousClose(row(), '2026-12-28')).toBeNull(); // 12/24가 빠진 채 이틀 전 값과 비교하지 않는다
    expect(recordedPreviousClose(row({ asOf: '2026-12-23T06:20:00.000Z' }), '2026-12-24')).toBeNull(); // 15:20, 종가가 정해지기 전
    expect(recordedPreviousClose(row({}, { price: undefined }), '2026-12-24')).toBeNull(); // 값을 적기 전에 저장된 줄
    expect(recordedPreviousClose(undefined, '2026-12-24')).toBeNull();
  });
  it('steps over the holiday and the weekend', () => {
    expect(recordedPreviousClose(row({ asOf: '2026-12-24T11:05:40.000Z' }, { date: '2026-12-24', price: 737.23 }), '2026-12-28')).toBe(737.23);
    const us = row({ market: 'us', asOf: '2026-12-24T18:41:06.000Z' }, { symbol: '^GSPC', date: '2026-12-24', price: 7430.93 });
    expect(recordedPreviousClose(us, '2026-12-28')).toBe(7430.93); // 13시에 끝난 날의 13:41
    expect(recordedPreviousClose({ ...us, asOf: '2026-12-24T17:41:06.000Z' }, '2026-12-28')).toBeNull(); // 12:41, 끝나기 전
  });
  it('keeps the same comparison for the rest of that day', () => {
    expect(recordedPreviousClose(row({}, { date: '2026-12-24', price: 739.1, previousClose: 740.53 }), '2026-12-24')).toBe(740.53);
  });
  it('knows when each session ended', () => {
    expect(afterClose('2026-12-24T18:00:00Z', 'us', '2026-12-24')).toBe(true);
    expect(afterClose('2026-12-23T18:00:00Z', 'us', '2026-12-23')).toBe(false);
    expect(afterClose('2026-12-23T06:30:00Z', 'kr', '2026-12-23')).toBe(true);
    expect(afterClose('2026-12-23T06:29:00Z', 'kr', '2026-12-23')).toBe(false);
  });
});

describe('Yahoo left out yesterday\'s KOSDAQ close (2026-12-24)', () => {
  const now = Date.parse('2026-12-24T11:20:00+09:00');
  const request = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('%5EKQ11')) return Response.json(kosdaq(url.includes('interval=5m') ? '5m' : '1d'));
    if (url.includes('finance.yahoo')) return Response.json({ chart: { result: [{ meta: { regularMarketPrice: 100, previousClose: 101, regularMarketTime: now / 1000 - 60 } }] } });
    return new Response(`<rss><channel><lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate></channel></rss>`);
  });
  const collected = async (previous?: Map<string, WatchEvent>) => (await collectMarketWatch('market', now, request, previous)).candidates.find(item => item.measure?.symbol === '^KQ11');
  it('leaves the change unknown when we have nothing either', async () => {
    expect(await collected()).toBeUndefined();
    expect(await collected(new Map([['quote:^KQ11', row({ asOf: '2026-12-23T05:00:00.000Z' })]]))).toBeUndefined();
  });
  it('compares with our own record and keeps it for the next run', async () => {
    const first = await collected(new Map([['quote:^KQ11', row()]]));
    expect(first).toMatchObject({ title: '코스닥 -0.19%', measure: { date: '2026-12-24', change: -0.19, price: 739.1, previousClose: 740.53 } });
    const stored = mergeWatchEvent(first!, row(), new Date(now).toISOString());
    expect((await collected(new Map([['quote:^KQ11', stored]])))?.measure?.change).toBe(-0.19);
  });

  describe('the index strip', () => {
    beforeEach(() => { vi.resetModules(); vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(kosdaq(String(url).includes('interval=5m') ? '5m' : '1d')))); });
    afterEach(() => { vi.unstubAllGlobals(); rows.read.mockReset(); });
    const strip = async (symbol = '^KQ11') => {
      const { POST } = await import('@/app/api/quotes/route');
      const response = await POST(new NextRequest('http://localhost/api/quotes', { method: 'POST', body: JSON.stringify({ symbols: [symbol] }) }), undefined as never);
      return (await response.json()).quotes[symbol];
    };
    it('shows the change against the recorded close', async () => {
      rows.read.mockResolvedValue({ data: [{ payload: row() }], error: null });
      expect(await strip()).toMatchObject({ c: 739.1, pc: 740.53, d: -1.43, dp: -0.19 });
    });
    it('still says unknown when the record is missing, late or unreadable', async () => {
      rows.read.mockResolvedValue({ data: [], error: null });
      expect(await strip()).toMatchObject({ c: 739.1, pc: null, dp: null });
      vi.resetModules(); rows.read.mockResolvedValue({ data: null, error: { message: 'timeout' } });
      expect(await strip()).toMatchObject({ c: 739.1, pc: null, dp: null });
      vi.resetModules(); rows.read.mockRejectedValue(new Error('aborted'));
      expect(await strip()).toMatchObject({ c: 739.1, pc: null, dp: null });
    });
    it('does not touch the database when Yahoo states the close, or for other symbols', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({ chart: { result: [{ meta: { symbol: '^KQ11', regularMarketPrice: 739.1, previousClose: 740.53, regularMarketTime: 1 } }] } })));
      expect(await strip()).toMatchObject({ pc: 740.53 });
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({ chart: { result: [{ meta: { symbol: '^VIX', regularMarketPrice: 15, regularMarketTime: 1 } }] } })));
      expect(await strip('^VIX')).toMatchObject({ c: 15, pc: null });
      expect(rows.read).not.toHaveBeenCalled();
    });
  });
});
