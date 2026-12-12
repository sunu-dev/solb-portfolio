import { NextRequest, NextResponse } from 'next/server';
import { normalizeSearchText } from '@/config/stockSearchAliases';
import { getStockCatalog } from '@/lib/stockCatalog';
import { createStockSearchIndex, searchStockIndex } from '@/lib/stockSearchIndex';
import { buildYahooQuote, isMacroQuoteSymbol, withIntradayPreviousClose } from '@/utils/yahooQuote';
import { KOREAN_UNIVERSE_DEDUPED } from '@/config/koreanUniverse';
import { getYahooSymbolCandidates } from '@/utils/stockCurrency';
import { parseKrQuoteSymbol } from '@/utils/quoteSymbol';

// ==========================================
// 검색 카탈로그 — 9인 패널 P0 (2026-05-29): 검색 커버리지 30 → 110+종
// ==========================================
//
// 기반: KOREAN_UNIVERSE(KOSPI 70 + KOSDAQ 30, 시총 객관 기준 SSOT)를 재활용.
// 기존 30종 손맵(KR_STOCKS)을 제거하고 분산을 줄임.
//
// 보강(KR_SEARCH_EXTRA): 토스 검색 격차로 드러난 우선주·인기 ETF.
//   - KOREAN_UNIVERSE는 '오늘 주목 종목' feature 전용(보통주만)이므로
//     우선주/ETF를 거기 넣으면 그 feature가 오염된다 → 검색 전용으로 분리.
//   - 우선주 코드: 구형우선주(보통주코드+5) 규칙으로 검증 가능한 것만.
//   - ETF: 코드 확정된 플래그십만. 나머지는 KRX 마스터 CSV(V1.2)로 확장.

const KR_SEARCH_EXTRA: { symbol: string; name: string }[] = [
  // 우선주 (구형우선주 = 보통주코드 + 5)
  { symbol: '005935.KS', name: '삼성전자우' },
  { symbol: '005385.KS', name: '현대차우' },
  { symbol: '006405.KS', name: '삼성SDI우' },
  { symbol: '009155.KS', name: '삼성전기우' },
  { symbol: '051915.KS', name: 'LG화학우' },
  { symbol: '051905.KS', name: 'LG생활건강우' },
  { symbol: '090435.KS', name: '아모레퍼시픽우' },
  { symbol: '000815.KS', name: '삼성화재우' },
  // 인기 ETF (코드 확정 플래그십)
  { symbol: '069500.KS', name: 'KODEX 200' },
  { symbol: '102110.KS', name: 'TIGER 200' },
  { symbol: '133690.KS', name: 'TIGER 미국나스닥100' },
  { symbol: '360750.KS', name: 'TIGER 미국S&P500' },
  { symbol: '379800.KS', name: 'KODEX 미국S&P500' },
];

// 단일종목 레버리지 — 검색 노출 전용 ('중간 옵션' 2026-05-29).
//   보유 입력을 위해 검색에서 찾을 수 있어야 한다. 단 SearchBar가 '고위험' 라벨 +
//   위험 동의 게이트를 강제하고, universe·AI 촉에는 절대 진입하지 않는다
//   (KOREAN_UNIVERSE·CHOK_UNIVERSE에 미포함, asset_class 'rejected').
//   현재 코드 확정분(ETN 2종)만. ETF 16종은 KRX 마스터 CSV(V1.2)로 보강.
const KR_LEVERAGE_SEARCHABLE: { symbol: string; name: string }[] = [
  // ETN 2종 (미래에셋)
  { symbol: '520100.KS', name: '미래에셋 레버리지 삼성전자 단일종목 ETN' },
  { symbol: '520101.KS', name: '미래에셋 레버리지 SK하이닉스 단일종목 ETN' },
  // ETF 16종 (2026-05-27 KRX, 코드 K-ETF ISIN 검증). 검색 '표시'는 합법 레이어(§6/§101 회피) —
  // SearchBar가 '고위험' 라벨 + 위험 동의 게이트 강제, deny-list가 분석·촉·universe 차단.
  { symbol: '0193W0.KS', name: 'KODEX 삼성전자 단일종목 레버리지' },
  { symbol: '0193T0.KS', name: 'KODEX SK하이닉스 단일종목 레버리지' },
  { symbol: '0195R0.KS', name: 'TIGER 삼성전자 단일종목 레버리지' },
  { symbol: '0195S0.KS', name: 'TIGER SK하이닉스 단일종목 레버리지' },
  { symbol: '0194M0.KS', name: 'ACE 삼성전자 단일종목 레버리지' },
  { symbol: '0194T0.KS', name: 'ACE SK하이닉스 단일종목 레버리지' },
  { symbol: '0192M0.KS', name: 'RISE 삼성전자 단일종목 레버리지' },
  { symbol: '0192L0.KS', name: 'RISE SK하이닉스 단일종목 레버리지' },
  { symbol: '0193K0.KS', name: 'PLUS 삼성전자 단일종목 레버리지' },
  { symbol: '0193L0.KS', name: 'PLUS 삼성전자선물 단일종목 인버스2X' },
  { symbol: '0197W0.KS', name: 'SOL SK하이닉스 단일종목 레버리지' },
  { symbol: '0197X0.KS', name: 'SOL SK하이닉스선물 단일종목 인버스2X' },
  { symbol: '0194N0.KS', name: 'KIWOOM 삼성전자선물 단일종목 레버리지' },
  { symbol: '0194R0.KS', name: 'KIWOOM SK하이닉스선물 단일종목 레버리지' },
  { symbol: '0198B0.KS', name: '1Q 삼성전자선물 단일종목 레버리지' },
  { symbol: '0198D0.KS', name: '1Q SK하이닉스선물 단일종목 레버리지' },
];

// 검색 카탈로그 = universe(100) + 보강(우선주·ETF) + 레버리지(노출 전용). symbol 기준 중복 제거.
const KR_CATALOG: { symbol: string; name: string }[] = (() => {
  const seen = new Set<string>();
  const out: { symbol: string; name: string }[] = [];
  for (const s of [
    ...KOREAN_UNIVERSE_DEDUPED.map(u => ({ symbol: u.symbol, name: u.krName })),
    ...KR_SEARCH_EXTRA,
    ...KR_LEVERAGE_SEARCHABLE,
  ]) {
    if (seen.has(s.symbol)) continue;
    seen.add(s.symbol);
    out.push(s);
  }
  return out;
})();

// symbol(.KS/.KQ) → 한국어 종목명 (GET 시세 응답 표시명 fallback)
const KR_NAME_BY_SYMBOL: Record<string, string> = Object.fromEntries(
  KR_CATALOG.map(s => [s.symbol, s.name]),
);

const NO_STORE = { 'Cache-Control': 'no-store' };
/** 종목 상세가 정규장 중 30초마다 다시 묻는다. 같은 종목을 보는 방문자끼리 CDN에서 20초 동안 나눠 쓰고,
 * 40초까지는 지난 값을 주면서 뒤에서 새로 받는다. 값이 있을 때만 캐시하고 오류·빈 응답은 no-store. */
const QUOTE_CACHE = { 'Cache-Control': 'public, s-maxage=20, stale-while-revalidate=40' };

// 레이트리밋 래퍼(defineRoute)는 쓰지 않는다: 요청마다 api_calls 개수 읽기와 기록 쓰기가 붙어
// CDN이 막아 주는 시세 조회에 DB IO를 더한다. 대신 형식 검사와 CDN 캐시로 외부 호출을 줄인다.
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('symbol');
  if (!raw) {
    return NextResponse.json({ error: 'symbol parameter required' }, { status: 400, headers: NO_STORE });
  }
  const symbol = parseKrQuoteSymbol(raw);
  if (!symbol) {
    return NextResponse.json({ error: 'invalid symbol' }, { status: 400, headers: NO_STORE });
  }

  let fetchFailed = false;
  for (const yahooSymbol of getYahooSymbolCandidates(symbol)) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=5d&interval=1d`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) { fetchFailed = true; continue; }
      const data = await resp.json();
      const result = data?.chart?.result?.[0];
      if (!result) continue;

      const meta = result.meta;
      const quote = await withIntradayPreviousClose(yahooSymbol, result, buildYahooQuote(result, isMacroQuoteSymbol(yahooSymbol)),
        async chartUrl => (await fetch(chartUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
          signal: AbortSignal.timeout(8000),
        })).json());
      if (!quote) continue;
      const stockName = KR_NAME_BY_SYMBOL[yahooSymbol]
        || meta.longName
        || meta.shortName
        || symbol;

      return NextResponse.json({
        symbol: yahooSymbol,
        name: stockName,
        ...quote,
        currency: meta.currency,
        exchange: meta.exchangeName,
      }, { headers: QUOTE_CACHE });
    } catch {
      fetchFailed = true;
    }
  }

  return fetchFailed
    ? NextResponse.json({ error: 'Failed to fetch' }, { status: 500, headers: NO_STORE })
    : NextResponse.json({ error: 'No data found' }, { status: 404, headers: NO_STORE });
}

// Search Korean stocks
export async function POST(req: NextRequest) {
  const { query } = await req.json();

  if (typeof query !== 'string' || !normalizeSearchText(query)) {
    return NextResponse.json({ results: [] });
  }

  const catalog = await getStockCatalog();
  const index = createStockSearchIndex(catalog.stocks.filter(item => /\.K[SQ]$/.test(item.symbol)));
  const results = searchStockIndex(index, query, 50)
    .filter(item => /\.K[SQ]$/.test(item.symbol))
    .slice(0, 12)
    .map(item => ({ symbol: item.symbol, name: item.description, yahoo: item.symbol }));
  return NextResponse.json({ results });
}
