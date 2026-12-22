import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { requireServiceClient } from '@/lib/supabaseServer';
import { parseUsagePayload } from '@/lib/usageMetrics';
import { getClientIp } from '@/lib/rateLimiter';

const LEGACY_FEATURES = new Set<string>(['portfolio', 'analysis', 'chart', 'news', 'fundamentals', 'assistant', 'learning', 'company', 'insights', 'other']);
const LEGACY_EVENTS = new Set<string>(['view', 'explore_step', 'related_company', 'brief_read', 'fresh_news_open', 'learning_open', 'learning_read', 'learning_continue']);

export const POST = defineRoute({
  name: '/api/usage', auth: 'optional', rateLimit: { windowSec: 60, maxAnon: 30, maxLoggedIn: 60 },
  handler: async ({ req, userId, isAdmin }) => {
    const origin = req.headers.get('origin');
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: 'origin' }, { status: 403 });
    if (req.headers.get('authorization') && !userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    if (Number(req.headers.get('content-length') || 0) > 16000) return NextResponse.json({ error: 'payload' }, { status: 413 });
    const raw = await req.text();
    if (raw.length > 16000) return NextResponse.json({ error: 'payload' }, { status: 413 });
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'payload' }, { status: 400 }); }
    const parsed = parseUsagePayload(body);
    if (!parsed) return NextResponse.json({ error: 'payload' }, { status: 400 });
    // Internal admin sessions are deliberately excluded from product usage.
    if (isAdmin) return new NextResponse(null, { status: 204 });
    const db = requireServiceClient();
    // Unlike the shared best-effort limiter, telemetry writes fail closed on storage errors.
    const limit = await db.from('api_calls').select('id', { count: 'exact', head: true })
      .eq('endpoint', '/api/usage').eq('user_key', userId || `ip:${getClientIp(req)}`)
      .gte('created_at', new Date(Date.now() - 60000).toISOString());
    if (limit.error) return NextResponse.json({ error: 'storage_unavailable' }, { status: 503 });
    if ((limit.count || 0) >= (userId ? 60 : 30)) return NextResponse.json({ error: 'rate_limit' }, { status: 429 });
    const rows = parsed.samples.map(s => ({ ...s, user_id: userId, visitor_id: userId ? null : parsed.visitorId }));
    const save = (list: typeof rows) => db.from('usage_samples').upsert(list, { onConflict: 'id', ignoreDuplicates: true });
    let { error } = await save(rows);
    // 단계 기록(2026-12-22)의 허용 목록이 아직 DB에 없으면(check 위반) 예전 종류만 저장해, 기존 이용시간 기록이 끊기지 않게 한다.
    if (error?.code === '23514') {
      const legacy = rows.filter(r => LEGACY_FEATURES.has(r.feature) && (r.event === null || LEGACY_EVENTS.has(r.event)));
      ({ error } = legacy.length ? await save(legacy) : { error: null });
    }
    if (error) return NextResponse.json({ error: 'storage_unavailable' }, { status: 503 });
    return new NextResponse(null, { status: 204 });
  },
});
