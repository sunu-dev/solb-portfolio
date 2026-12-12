import { NextRequest, NextResponse } from 'next/server';
import { readLatestIntraday } from '@/lib/intradaySource';
import { logServerApi } from '@/lib/serverLogger';
import { getYahooSymbolCandidates } from '@/utils/stockCurrency';
import { parseCandleSymbol } from '@/utils/quoteSymbol';

const NO_STORE = { 'Cache-Control': 'no-store' };
/** 1년 일봉은 하루에 한 번 바뀐다. 값이 있을 때만 CDN에 5분 두고 10분까지 지난 값을 주며 뒤에서 새로 받는다. */
const DAILY_CACHE = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };

// 레이트리밋 래퍼(defineRoute)는 쓰지 않는다: 요청마다 api_calls 읽기·쓰기가 붙는다. 형식 검사와 CDN 캐시로 막는다.
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('symbol');
  if (!raw) {
    return NextResponse.json({ error: 'symbol required' }, { status: 400, headers: NO_STORE });
  }
  const symbol = parseCandleSymbol(raw);
  if (!symbol) {
    return NextResponse.json({ error: 'invalid symbol' }, { status: 400, headers: NO_STORE });
  }

  const intraday = req.nextUrl.searchParams.get('range') === '1d';
  if (intraday) {
    const result = await readLatestIntraday(symbol);
    if (result.status === 'ok') {
      logServerApi('api_candle', { symbol, resolved_symbol: result.resolvedSymbol, points: result.data.t.length, interval: '5m' });
      return NextResponse.json(result.data, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30' } });
    }
    return result.status === 'none' ? NextResponse.json({ s: 'no_data' }, { headers: NO_STORE }) : NextResponse.json({ s: 'error' }, { status: 500, headers: NO_STORE });
  }
  let fetchFailed = false;

  for (const yahooSymbol of getYahooSymbolCandidates(symbol)) {
    try {
      // Yahoo Finance chart API — works for US and KR stocks.
      // 접미사 없는 6자리 한국 코드는 .KS → .KQ 순으로 조회한다.
      const period = 'range=1y&interval=1d';
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?${period}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) { fetchFailed = true; continue; }
      const data = await resp.json();
      const result = data?.chart?.result?.[0];

      if (!result?.timestamp || !result?.indicators?.quote?.[0]) continue;

      const quote = result.indicators.quote[0];
      const timestamps = result.timestamp;

      // Filter out null values
      const t: number[] = [];
      const o: number[] = [];
      const h: number[] = [];
      const l: number[] = [];
      const c: number[] = [];
      const v: number[] = [];

      for (let i = 0; i < timestamps.length; i++) {
        if ([timestamps[i], quote.close[i], quote.open[i], quote.high[i], quote.low[i]].every(Number.isFinite)) {
          t.push(timestamps[i]);
          o.push(quote.open[i]);
          h.push(quote.high[i]);
          l.push(quote.low[i]);
          c.push(quote.close[i]);
          v.push(quote.volume[i] || 0);
        }
      }

      logServerApi('api_candle', {
        symbol,
        resolved_symbol: yahooSymbol,
        points: t.length,
      });
      return t.length
        ? NextResponse.json({ s: 'ok', t, o, h, l, c, v }, { headers: DAILY_CACHE })
        : NextResponse.json({ s: 'no_data' }, { headers: NO_STORE });
    } catch (e) {
      fetchFailed = true;
      console.error('Candle fetch error:', e);
    }
  }

  return fetchFailed
    ? NextResponse.json({ s: 'error' }, { status: 500, headers: NO_STORE })
    : NextResponse.json({ s: 'no_data' }, { headers: NO_STORE });
}
