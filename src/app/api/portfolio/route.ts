import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';
import { portfolioFromRow, portfolioSealConfigured, publicStocks, sealPortfolio } from '@/lib/portfolioSeal';

/**
 * 로그인 사용자의 투자 기록 읽기·저장 (2026-12-14, A안).
 * 예전에는 브라우저가 user_portfolios를 직접 읽고 썼다. 이제 서버가 저장할 때 암호화하고 읽을 때 풀어 본인에게만 돌려준다.
 * 응답 모양은 예전 DB 응답과 같다(row: stocks·daily_snapshots·portfolio_history·updated_at, 저장: save_status·saved_updated_at).
 */
const noStore = { 'Cache-Control': 'private, no-store' };
const MAX_BODY_BYTES = 2_000_000;

export const GET = defineRoute({
  name: '/api/portfolio',
  auth: 'user',
  handler: async ({ userId }) => {
    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: 'storage unavailable', code: 'storage_unavailable' }, { status: 503, headers: noStore });
    const { data, error } = await db.from('user_portfolios')
      .select('user_id, stocks, daily_snapshots, portfolio_history, sealed_data, updated_at')
      .eq('user_id', userId!).maybeSingle();
    if (error) return NextResponse.json({ error: error.message, code: 'read_failed' }, { status: 500, headers: noStore });
    if (!data) return NextResponse.json({ row: null }, { headers: noStore });
    try {
      const portfolio = portfolioFromRow(data, userId!);
      return NextResponse.json({ row: { ...portfolio, updated_at: data.updated_at } }, { headers: noStore });
    } catch {
      // 열쇠가 없거나 맞지 않으면 빈 기록으로 착각하지 않게 오류로 돌려준다(빈 기록으로 보이면 다음 저장이 덮어쓴다).
      return NextResponse.json({ error: 'portfolio unavailable', code: 'portfolio_seal_unavailable' }, { status: 503, headers: noStore });
    }
  },
});

export const PUT = defineRoute({
  name: '/api/portfolio',
  auth: 'user',
  handler: async ({ req, userId }) => {
    if (!portfolioSealConfigured()) {
      // 열쇠가 없으면 저장하지 않는다. 평문으로 되돌아가 저장하지 않는다.
      return NextResponse.json({ error: 'portfolio storage unavailable', code: 'portfolio_seal_unavailable' }, { status: 503, headers: noStore });
    }
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'too large', code: 'payload_too_large' }, { status: 413, headers: noStore });
    let body: { stocks?: unknown; dailySnapshots?: unknown; portfolioHistory?: unknown; expectedUpdatedAt?: unknown };
    try { body = JSON.parse(text); } catch { return NextResponse.json({ error: 'invalid json', code: 'invalid_body' }, { status: 400, headers: noStore }); }
    if (!body || typeof body.stocks !== 'object' || body.stocks === null) return NextResponse.json({ error: 'stocks required', code: 'invalid_body' }, { status: 400, headers: noStore });
    const expected = typeof body.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : null;

    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: 'storage unavailable', code: 'storage_unavailable' }, { status: 503, headers: noStore });
    const sealed = sealPortfolio(userId!, {
      stocks: body.stocks,
      daily_snapshots: Array.isArray(body.dailySnapshots) ? body.dailySnapshots : [],
      portfolio_history: Array.isArray(body.portfolioHistory) ? body.portfolioHistory : [],
    });
    const { data, error } = await db.rpc('save_user_portfolio_sealed', {
      p_user_id: userId!,
      p_stocks: publicStocks(body.stocks),
      p_sealed_data: sealed,
      p_expected_updated_at: expected,
    });
    if (error) return NextResponse.json({ error: error.message, code: 'save_failed' }, { status: 500, headers: noStore });
    const row = Array.isArray(data) ? data[0] : data;
    return NextResponse.json({ result: row ?? null }, { headers: noStore });
  },
});
