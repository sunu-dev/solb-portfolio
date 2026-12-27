import { after, NextResponse } from 'next/server';
import { boundedFetch } from '@/lib/boundedFetch';
import { buildYahooQuote, completeYahooQuote, type YahooQuote } from '@/utils/yahooQuote';
import { defineRoute, POLICIES } from '@/lib/apiRoute';
import { logServerApi } from '@/lib/serverLogger';
import { createCoalescedRead } from '@/lib/coalescedRead';
import type { WatchEvent } from '@/lib/marketWatch';
import { watchDay } from '@/lib/marketWatchAnalysis';
import { recordedPreviousClose } from '@/lib/recordedClose';
import { requireServiceClient } from '@/lib/supabaseServer';
import {
  getYahooSymbolCandidates,
  isKoreanStockSymbol,
} from '@/utils/stockCurrency';

const FINNHUB_BASE = 'https://finnhub.io/api/v1';
const YAHOO_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

// 우리 이름과 Yahoo 이름이 다른 것만 적는다. 주소용 변환(%5E)은 요청 직전에 한 번만 한다 — 여기에 변환된 이름을
// 적어 두면 전일 종가를 다시 찾을 때 두 번 변환돼 코스피·VIX가 '전일 대비 미확인'으로 나왔다(2026-12-23).
const YAHOO_INDEX_MAP: Record<string, string> = { 'USOIL': 'CL=F' };

interface QuoteResult {
  provider?: 'Finnhub';
  c: number;
  d: number;
  dp: number;
  h: number;
  l: number;
  o: number;
  pc: number;
  t: number;
}

/** 시장 소식이 10분마다 적어 두는 네 지수의 마지막 값(marketWatchCollector.ts). */
const RECORDED_INDEXES = new Map([['^KS11', 'kr'], ['^KQ11', 'kr'], ['^GSPC', 'us'], ['^IXIC', 'us']] as const);
const recordedRead = createCoalescedRead<Map<string, WatchEvent>>(60_000);
const readRecorded = () => recordedRead.read(0, async () => {
  const { data, error } = await requireServiceClient().from('market_watch_events').select('payload')
    .in('id', [...RECORDED_INDEXES.keys()].map(symbol => `quote:${symbol}`)).abortSignal(AbortSignal.timeout(1_500));
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map(row => row.payload as WatchEvent).flatMap(event => event.measure ? [[event.measure.symbol, event]] : []));
});

async function fetchFromYahoo(symbol: string): Promise<YahooQuote | null> {
  const yahooSymbol = YAHOO_INDEX_MAP[symbol] || symbol;
  try {
    const data = await boundedFetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=5d&interval=1d`,
      2500, response => response.json(), { headers: { 'User-Agent': YAHOO_UA } }
    );
    const result = data?.chart?.result?.[0];
    if (!result) return null;

    const quote = await completeYahooQuote(yahooSymbol, result,
      url => boundedFetch(url, 2500, response => response.json(), { headers: { 'User-Agent': YAHOO_UA } }));
    const market = RECORDED_INDEXES.get(yahooSymbol as '^KS11');
    if (!quote || quote.pc !== null || !quote.t || !market) return quote;
    // 야후가 전날 종가를 빠뜨렸다. 우리가 전날 마감 뒤에 적어 둔 값이 있으면 쓰고, 없으면 '전일 대비 미확인'으로 둔다.
    const previousClose = await readRecorded().then(rows => recordedPreviousClose(rows.get(yahooSymbol), watchDay(quote.t * 1000, market)), () => null);
    return previousClose === null ? quote : buildYahooQuote({ ...result, meta: { ...result.meta, previousClose } }, true);
  } catch { return null; }
}

async function fetchFromFinnhub(symbol: string, apiKey: string): Promise<QuoteResult | null> {
  if (!apiKey) return null;
  try {
    const d: QuoteResult = await boundedFetch(
      `${FINNHUB_BASE}/quote?symbol=${encodeURIComponent(symbol)}&token=${apiKey}`,
      1500, response => response.json()
    );
    return Number.isFinite(d?.c) && d.c > 0 ? { ...d, provider: 'Finnhub' } : null;
  } catch { return null; }
}

async function fetchBareKoreanCode(symbol: string): Promise<YahooQuote | null> {
  const quotes = await Promise.all(getYahooSymbolCandidates(symbol).map(fetchFromYahoo));
  return quotes.find(Boolean) ?? null;
}

// 미인증 공개 라우트 — 요청당 최대 50종목 Finnhub 호출.
export const POST = defineRoute({
  name: '/api/quotes',
  auth: 'public',
  rateLimit: POLICIES.general,
  deferLog: true,
  handler: async ({ req }) => {
  try {
    let body;
    try { body = await req.json(); } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    const { symbols, macro } = (body ?? {}) as {
      symbols: string[];
      macro?: boolean;
    };

    // 서버 전용 키만 읽는다. NEXT_PUBLIC_ 이름은 브라우저 번들에 들어갈 수 있어 쓰지 않는다 (2026-12-07).
    const apiKey = process.env.FINNHUB_API_KEY || '';

    if (!Array.isArray(symbols) || symbols.length === 0 || symbols.length > 50
      || symbols.some(s => typeof s !== 'string' || !/^[A-Za-z0-9^=.\-]{1,32}$/.test(s))) {
      return NextResponse.json({ error: 'symbols required' }, { status: 400 });
    }

    const syms = [...new Set(symbols)];
    const results: Record<string, QuoteResult | YahooQuote | null> = {};

    // Split: index/한국(.KS/.KQ) → Yahoo Finance, 미국 stocks → Finnhub.
    // 한국 종목을 Yahoo로 보내는 이유: Finnhub 무료 티어는 .KS/.KQ 미지원이라 배치에서 null이
    // 되고, 배치가 (미국 종목으로) 성공 처리되면 useStockData의 KR fallback이 스킵돼
    // 한국 종목 시세가 영영 안 채워진다(무한 스켈레톤). Yahoo는 .KS를 정상 처리(kr-quote와 동일).
    const isYahooSym = (s: string) =>
      s.startsWith('^') || !!YAHOO_INDEX_MAP[s] || isKoreanStockSymbol(s);
    const indexSymbols = syms.filter(isYahooSym);
    const stockSymbols = syms.filter(s => !isYahooSym(s));

    let usdKrw: { c: number; d: number | null; dp: number | null } | null = null;

    await Promise.all([
      // Index quotes via Yahoo Finance (Finnhub free tier doesn't support indices)
      ...indexSymbols.map(async (symbol) => {
        results[symbol] = /^\d{6}$/.test(symbol)
          ? await fetchBareKoreanCode(symbol)
          : await fetchFromYahoo(symbol);
      }),
      // Stock quotes via Finnhub
      ...stockSymbols.map(async (symbol) => {
        results[symbol] = await fetchFromFinnhub(symbol, apiKey) ?? await fetchFromYahoo(symbol);
      }),
      // USD/KRW 병렬 처리 (기존 순차 제거)
      ...(macro ? [fetchFromYahoo('USDKRW=X').then(q => {
        if (q) usdKrw = { c: q.c, d: q.d, dp: q.dp };
      })] : []),
    ]);

    // API 호출 로깅 (비동기, 응답 차단하지 않음)
    after(() => logServerApi('api_quotes', {
      finnhub_count: stockSymbols.length,
      yahoo_count: indexSymbols.length + (macro ? 1 : 0),
      total: syms.length,
    }));

    return NextResponse.json(
      { quotes: results, usdKrw },
      {
        headers: {
          // POST responses are not CDN-cached. Do not imply that errors are reusable.
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (e) {
    console.error('Batch quotes error:', e);
    return NextResponse.json({ error: 'internal error' }, { status: 500 });
  }
},
});
