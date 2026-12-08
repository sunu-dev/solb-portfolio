import { NextResponse } from 'next/server';
import { requireServiceClient } from '@/lib/supabaseServer';
import { defineRoute } from '@/lib/apiRoute';
import { getStockCatalog } from '@/lib/stockCatalog';
import { isSingleStockLeverage } from '@/utils/leverageGuard';
import {
  countUnsupportedFinnhubSecurityTypes,
  isSupportedFinnhubSecurityType,
} from '@/utils/securityTypePolicy';

/**
 * 신규 상장 종목 감지 cron — 매일 KST 09:00 (UTC 00:00)
 *
 * 동작:
 * 1. 전체 상장 목록 받기
 *    - 미국: Finnhub /stock/symbol?exchange=US
 *    - 국내(KS·KQ): 한국투자증권 종목 원장(getStockCatalog — 검색과 같은 출처).
 *      Finnhub 요금제는 KS·KQ 목록을 주지 않는다(401 "You don't have access", 2026-12-08 확인).
 *      원장을 못 받아 예비 목록(public/stock-catalog.json)으로 대신한 시장은 이번 실행에서 건너뛴다.
 * 2. 기존 stock_listings 와 diff
 *    - 신규 (목록에 있고 DB에 없음) → insert status='watch'
 *    - 상폐 후보 (DB에 있고 목록에 없음) → status='delisted' (universe인 종목은 알림만)
 *    - 복구 (delisted인데 완전한 목록에 다시 있음) → status='watch'
 *    - 기존 (둘 다 있음) → 쓰기 생략 (상폐 판정은 목록 차이로 수행)
 *    - 기준선: DB에 그 시장 행이 목록의 절반도 없으면(처음 연결) 넣기만 하고 신규 상장으로 알리지 않음
 * 3. Slack 알림 (총 X개 신규, Y개 상폐 후보)
 *
 * 등록: vercel.json crons "schedule": "0 0 * * *" (UTC 00:00 = KST 09:00)
 *
 * 인프라:
 * - FINNHUB_API_KEY: 서버용 Finnhub 키
 * - SUPABASE_SERVICE_KEY: Service role
 * - SLACK_WEBHOOK_URL: 알림 (선택)
 * - CRON_SECRET: Vercel Cron 인증
 */

export const runtime = 'nodejs';
export const maxDuration = 60;

const FINNHUB_BASE = 'https://finnhub.io/api/v1';
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL || '';

// 키 해석은 `@/lib/supabaseServer` 한 곳이 SSOT다.
// 예전엔 여기서 `SUPABASE_SERVICE_KEY` **단독**으로 읽었다 — 비-cron 라우트는 전부
// `SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_KEY` 폴백을 갖고 있었기 때문에,
// 새 이름만 설정한 환경에서 **웹은 멀쩡하고 cron만 죽는** 부분 장애가 났다
// (알림·이메일 미발송은 사용자가 신고하기 전엔 드러나지 않는다).
function getAdmin() {
  return requireServiceClient();
}

interface FinnhubSymbol {
  symbol: string;
  description: string;
  type?: string;
  mic?: string;
}

interface ExchangeSymbolResult {
  symbols: FinnhubSymbol[];
  excludedTypes: Record<string, number>;
  complete: boolean;
}

async function fetchExchangeSymbols(exchange: 'US', apiKey: string): Promise<ExchangeSymbolResult> {
  try {
    const r = await fetch(
      `${FINNHUB_BASE}/stock/symbol?exchange=${exchange}&token=${apiKey}`,
      { signal: AbortSignal.timeout(20000) }
    );
    if (!r.ok) {
      console.error(`[sync-listings] ${exchange} fetch failed:`, r.status);
      return { symbols: [], excludedTypes: {}, complete: false };
    }
    const data = (await r.json()) as FinnhubSymbol[];
    // Empty/malformed snapshots cannot establish that an entire market delisted.
    if (!Array.isArray(data) || data.length === 0 || data.some(row =>
      !row || typeof row.symbol !== 'string' || !row.symbol.trim()
    )) return { symbols: [], excludedTypes: {}, complete: false };
    const rows = data;
    return {
      symbols: rows.filter(s => isSupportedFinnhubSecurityType(s.type)),
      excludedTypes: countUnsupportedFinnhubSecurityTypes(rows),
      complete: rows.some(s => isSupportedFinnhubSecurityType(s.type)),
    };
  } catch (e) {
    console.error(`[sync-listings] ${exchange} fetch error:`, e);
    return { symbols: [], excludedTypes: {}, complete: false };
  }
}

const KOREAN_MASTER_FILES = { KS: 'kospi_code.mst', KQ: 'kosdaq_code.mst' } as const;

/**
 * Korean listings from the KIS master files. A market counts as complete only when its file was
 * downloaded today (not the bundled fallback snapshot), so a download failure never delists it.
 * Single-stock leveraged products are left out, as in search (they never enter the universe).
 */
async function fetchKoreanSymbols(): Promise<Record<'KS' | 'KQ', ExchangeSymbolResult>> {
  const empty = (): ExchangeSymbolResult => ({ symbols: [], excludedTypes: {}, complete: false });
  try {
    const catalog = await getStockCatalog();
    const result = (market: 'KS' | 'KQ'): ExchangeSymbolResult => {
      const file = KOREAN_MASTER_FILES[market];
      const source = catalog.sources.find(item => item.file === file);
      const stocks = catalog.stocks.filter(stock => stock.sourceFile === file && stock.symbol.endsWith(`.${market}`));
      if (!source || source.fallback || stocks.length === 0) return empty();
      const leveraged = stocks.filter(stock => isSingleStockLeverage(stock.symbol, stock.description)).length;
      return {
        symbols: stocks.filter(stock => !isSingleStockLeverage(stock.symbol, stock.description))
          .map(stock => ({ symbol: stock.symbol, description: stock.description })),
        excludedTypes: leveraged > 0 ? { 'single-stock leverage': leveraged } : {},
        complete: true,
      };
    };
    return { KS: result('KS'), KQ: result('KQ') };
  } catch (e) {
    console.error('[sync-listings] Korean master load failed:', e);
    return { KS: empty(), KQ: empty() };
  }
}

async function sendSlackAlert(title: string, body: string) {
  if (!SLACK_WEBHOOK_URL) return;
  try {
    await fetch(SLACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `*${title}*\n${body}` }),
    });
  } catch { /* silent */ }
}

export const GET = defineRoute({
  name: '/api/cron/sync-listings',
  auth: 'cron',
  rateLimit: false,
  handler: async () => {
  const startedAt = Date.now();

  const apiKey = process.env.FINNHUB_API_KEY || '';
  if (!apiKey) {
    return NextResponse.json({ error: 'FINNHUB_API_KEY not configured' }, { status: 500 });
  }

  const supabase = getAdmin();

  // 1. 현재 상장 목록 받기 (병렬) — 미국은 Finnhub, 국내는 한국투자증권 원장
  const [usResult, { KS: ksResult, KQ: kqResult }] = await Promise.all([
    fetchExchangeSymbols('US', apiKey),
    fetchKoreanSymbols(),
  ]);
  const us = usResult.symbols;
  const ks = ksResult.symbols;
  const kq = kqResult.symbols;
  const exchangeResults: [string, ExchangeSymbolResult][] = [['US', usResult], ['KS', ksResult], ['KQ', kqResult]];
  const completeExchanges = new Set(exchangeResults.filter(([, result]) => result.complete).map(([exchange]) => exchange));
  const skippedExchanges = ['US', 'KS', 'KQ'].filter(exchange => !completeExchanges.has(exchange));
  const excludedTypes = {
    US: usResult.excludedTypes,
    KS: ksResult.excludedTypes,
    KQ: kqResult.excludedTypes,
  };

  if (Object.values(excludedTypes).some(counts => Object.keys(counts).length > 0)) {
    console.info('[sync-listings] excluded security types:', excludedTypes);
  }

  const incoming: Array<{ symbol: string; exchange: string; description: string }> = [
    ...us.map(s => ({ symbol: s.symbol, exchange: 'US', description: s.description || '' })),
    ...ks.map(s => ({ symbol: s.symbol, exchange: 'KS', description: s.description || '' })),
    ...kq.map(s => ({ symbol: s.symbol, exchange: 'KQ', description: s.description || '' })),
  ];

  if (incoming.length === 0) {
    return NextResponse.json({ error: 'no data from Finnhub' }, { status: 503 });
  }

  // 2. 기존 stock_listings 전체 조회
  // Supabase JS 기본 limit이 1000건이라 페이지네이션 필수.
  // 24,400+ 종목을 한 번에 못 가져오면 매 cron마다 23,000건이 '신규'로 오탐 (2026-05-15 발견).
  const PAGE = 1000;
  const allExisting: { symbol: string; status: string; exchange: string }[] = [];
  let cursor: string | undefined;
  let readBatches = 0;
  for (;;) {
    // Primary-key cursor avoids repeatedly walking OFFSET rows as the catalog grows.
    let query = supabase
      .from('stock_listings')
      .select('symbol, status, exchange')
      .order('symbol', { ascending: true })
      .limit(PAGE);
    if (cursor !== undefined) query = query.gt('symbol', cursor);
    const { data: page, error: selErr } = await query;
    readBatches++;
    if (selErr) {
      console.error('[sync-listings] select error:', selErr);
      return NextResponse.json({ error: 'db select failed' }, { status: 500 });
    }
    if (!page || page.length === 0) break;
    allExisting.push(...page);
    if (page.length < PAGE) break; // 마지막 페이지
    cursor = page[page.length - 1].symbol;
  }
  const existing = allExisting;

  const existingMap = new Map<string, string>(
    (existing || []).map(r => [r.symbol as string, r.status as string])
  );
  const incomingSet = new Set(incoming.map(s => s.symbol));

  // 3. Diff 계산
  const newRows = incoming.filter(s => !existingMap.has(s.symbol));
  // First connection of a market (e.g. Korea, 2026-12-08: 21 rows vs ~3,950 listed): its rows are
  // a baseline, not thousands of new listings, so they are stored but not announced.
  const baselineExchanges = [...completeExchanges].filter(exchange => {
    const listed = incoming.filter(row => row.exchange === exchange).length;
    const known = existing.filter(row => row.exchange === exchange).length;
    return listed > 0 && known < listed * 0.5;
  });
  const announcedNewRows = newRows.filter(row => !baselineExchanges.includes(row.exchange));
  const baselineCount = newRows.length - announcedNewRows.length;
  // A complete list that contains a 'delisted' row proves it is listed. Korean rows were marked
  // delisted on days the old Finnhub request failed (삼성전자·SK하이닉스 등 20건).
  const revivedSymbols = existing
    .filter(r => r.status === 'delisted' && completeExchanges.has(r.exchange) && incomingSet.has(r.symbol))
    .map(r => r.symbol);
  const delistedSymbols = (existing || [])
    .filter(r => completeExchanges.has(r.exchange))
    .filter(r => !incomingSet.has(r.symbol as string))
    .filter(r => r.status !== 'delisted')   // 이미 상폐는 스킵
    .map(r => r.symbol as string);
  const unchangedCount = existing.filter(r => incomingSet.has(r.symbol)).length;
  let writeBatches = 0;

  // 4. DB 반영 — 배치 처리
  const now = new Date().toISOString();

  // 4-1. 신규 종목 insert (1000개씩 청크)
  if (newRows.length > 0) {
    const CHUNK = 1000;
    for (let i = 0; i < newRows.length; i += CHUNK) {
      const chunk = newRows.slice(i, i + CHUNK).map(r => ({
        symbol: r.symbol,
        exchange: r.exchange,
        description: r.description,
        status: 'watch',
        first_seen: now,
        last_seen: now,
      }));
      const { error } = await supabase.from('stock_listings').insert(chunk);
      if (error) return NextResponse.json({ error: 'db insert failed' }, { status: 500 });
      writeBatches++;
    }
  }

  // 4-2. 잘못 표시된 상폐 복구
  for (let i = 0; i < revivedSymbols.length; i += 500) {
    const { error } = await supabase
      .from('stock_listings')
      .update({ status: 'watch' })
      .in('symbol', revivedSymbols.slice(i, i + 500))
      .eq('status', 'delisted');
    if (error) return NextResponse.json({ error: 'db revive update failed' }, { status: 500 });
    writeBatches++;
  }

  // last_seen is retained for legacy compatibility; it is not a scan heartbeat.
  // Unchanged rows require no UPDATE, WAL, or later dead-tuple cleanup.

  // 4-3. 상폐 후보 마킹 (universe인 경우는 별도 알림만, 상태 변경 X)
  let universeDelisted: string[] = [];
  if (delistedSymbols.length > 0) {
    universeDelisted = delistedSymbols.filter(symbol => existingMap.get(symbol) === 'universe');

    // universe 외 종목만 'delisted' 로 마킹
    const toMarkDelisted = delistedSymbols.filter(s => existingMap.get(s) !== 'universe');
    if (toMarkDelisted.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < toMarkDelisted.length; i += CHUNK) {
        const chunk = toMarkDelisted.slice(i, i + CHUNK);
        const { error } = await supabase
          .from('stock_listings')
          .update({ status: 'delisted' })
          .in('symbol', chunk)
          .neq('status', 'universe')
          .neq('status', 'delisted');
        if (error) return NextResponse.json({ error: 'db delist update failed' }, { status: 500 });
        writeBatches++;
      }
    }
  }

  // 5. Slack 알림
  const newCount = announcedNewRows.length;
  const sampleNew = announcedNewRows.slice(0, 5).map(r => `${r.symbol} (${r.exchange})`).join(', ');
  const delistedCount = delistedSymbols.length;
  const alertLines: string[] = [];
  if (newCount > 0) {
    alertLines.push(`📈 신규 상장 ${newCount}건${newCount > 5 ? ` (예: ${sampleNew} 외)` : ` (${sampleNew})`}`);
  }
  if (baselineCount > 0) {
    alertLines.push(`🗂️ ${baselineExchanges.join('·')} 상장 목록 기준선 ${baselineCount}건 저장 (처음 연결 — 신규 상장 아님)`);
  }
  if (revivedSymbols.length > 0) {
    alertLines.push(`♻️ 상폐로 잘못 표시됐던 ${revivedSymbols.length}건을 다시 상장 중으로 복구`);
  }
  if (delistedCount > 0) {
    alertLines.push(`📉 상폐/제거 감지 ${delistedCount}건`);
  }
  if (universeDelisted.length > 0) {
    alertLines.push(`🚨 *universe 종목 상폐 후보*: ${universeDelisted.join(', ')} — 즉시 검토 필요`);
  }
  if (alertLines.length > 0) {
    await sendSlackAlert('주비 종목 동기화', alertLines.join('\n'));
  }

  const diagnostics = {
    excludedTypes, skippedExchanges, baselineExchanges, readBatches, writeBatches, unchangedCount,
    durationMs: Date.now() - startedAt,
  };
  console.info('[sync-listings] completed', { ...diagnostics, newCount, delistedCount, baselineCount, revivedCount: revivedSymbols.length });
  return NextResponse.json({
    ok: true,
    fetched: { us: us.length, ks: ks.length, kq: kq.length, total: incoming.length },
    diagnostics,
    diff: { newCount, delistedCount, universeDelisted, baselineCount, revivedCount: revivedSymbols.length },
  });
},
});
