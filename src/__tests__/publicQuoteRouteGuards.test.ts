import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('@/lib/serverLogger', () => ({ logServerApi: vi.fn() }));
import { GET as krQuote } from '@/app/api/kr-quote/route';
import { GET as candle } from '@/app/api/candle/route';
import { parseCandleSymbol, parseKrQuoteSymbol } from '@/utils/quoteSymbol';

afterEach(() => vi.unstubAllGlobals());
const day = Math.floor(Date.now() / 1000) - 86400;
const chart = { meta: { regularMarketPrice: 70000, previousClose: 69000, currency: 'KRW', exchangeName: 'KSC' }, timestamp: [day - 86400, day],
  indicators: { quote: [{ open: [69000, 69500], high: [70500, 70500], low: [68800, 69000], close: [69000, 70000], volume: [10, 20] }] } };
const yahoo = (result: unknown, status = 200) => Response.json({ chart: { result: result ? [result] : null } }, { status });

describe('symbol formats accepted by the public quote routes', () => {
  it.each(['005930', '005930.ks', '0193W0.KS', '247540.KQ', '^KS11', '^KQ11', 'USDKRW=X', 'CL=F'])('kr-quote accepts %s', s => expect(parseKrQuoteSymbol(s)).toBe(s.toUpperCase()));
  it.each(['AAPL', '../v7/finance', '005930.KS?x=1', '005930/../../a', 'USDKRW=X&range=max', '', ' ', 'A'.repeat(17), '12345'])('kr-quote rejects %s', s => expect(parseKrQuoteSymbol(s)).toBeNull());
  it.each(['MU', 'BRK.B', 'BRK-B', '005930', '0193W0.KS', '^GSPC', 'SHOP.TO'])('candle accepts %s', s => expect(parseCandleSymbol(s)).toBe(s.toUpperCase()));
  it.each(['../x', 'AAPL?range=max', 'A B', 'AAPL/1', '%2E%2E', ''])('candle rejects %s', s => expect(parseCandleSymbol(s)).toBeNull());
});

describe('/api/kr-quote', () => {
  it('rejects a malformed symbol without calling Yahoo', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const response = await krQuote(new NextRequest('http://localhost/api/kr-quote?symbol=' + encodeURIComponent('../v7/finance/quote?symbols=AAPL')));
    expect(response.status).toBe(400); expect(response.headers.get('Cache-Control')).toBe('no-store'); expect(fetcher).not.toHaveBeenCalled();
  });
  it('caches a quote with data briefly at the CDN and encodes the Yahoo path', async () => {
    const fetcher = vi.fn().mockResolvedValue(yahoo(chart)); vi.stubGlobal('fetch', fetcher);
    const response = await krQuote(new NextRequest('http://localhost/api/kr-quote?symbol=' + encodeURIComponent('USDKRW=X')));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, s-maxage=20, stale-while-revalidate=40');
    expect(fetcher.mock.calls[0][0]).toContain('/v8/finance/chart/USDKRW%3DX?range=5d&interval=1d');
  });
  it('never caches a failure or a missing quote', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => yahoo(null, 502)));
    const failed = await krQuote(new NextRequest('http://localhost/api/kr-quote?symbol=005930'));
    expect(failed.status).toBe(500); expect(failed.headers.get('Cache-Control')).toBe('no-store');
    vi.stubGlobal('fetch', vi.fn(async () => yahoo(null)));
    const missing = await krQuote(new NextRequest('http://localhost/api/kr-quote?symbol=005930'));
    expect(missing.status).toBe(404); expect(missing.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('/api/candle (1-year daily)', () => {
  it('rejects a malformed symbol without calling Yahoo', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const response = await candle(new NextRequest('http://localhost/api/candle?symbol=' + encodeURIComponent('AAPL?range=max')));
    expect(response.status).toBe(400); expect(fetcher).not.toHaveBeenCalled();
  });
  it('caches daily bars with data for 5 minutes and leaves empty answers uncached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(yahoo(chart)));
    const ok = await candle(new NextRequest('http://localhost/api/candle?symbol=005930.KS'));
    expect((await ok.json()).s).toBe('ok');
    expect(ok.headers.get('Cache-Control')).toBe('public, s-maxage=300, stale-while-revalidate=600');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(yahoo({ ...chart, timestamp: [day], indicators: { quote: [{ open: [null], high: [null], low: [null], close: [null], volume: [null] }] } })));
    const empty = await candle(new NextRequest('http://localhost/api/candle?symbol=MU'));
    expect(await empty.json()).toEqual({ s: 'no_data' }); expect(empty.headers.get('Cache-Control')).toBe('no-store');
  });
});
