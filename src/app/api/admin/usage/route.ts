import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { requireServiceClient } from '@/lib/supabaseServer';
import { aggregateFunnel, aggregateUsage, countedRows, kstDay, shiftDay, type UsageRow } from '@/lib/usageMetrics';
import { readAllRows } from '@/lib/readAllRows';

export const GET = defineRoute({ name: '/api/admin/usage', auth: 'admin', handler: async ({ req }) => {
  const days = Number(req.nextUrl.searchParams.get('days') ?? 14);
  if (![7,14,30].includes(days)) return NextResponse.json({ error: '기간을 확인해주세요.' }, { status: 400 });
  const db = requireServiceClient();
  const today = kstDay(Date.now());
  const until = new Date().toISOString();
  const start = `${shiftDay(today, -29)}T00:00:00+09:00`;
  try {
    const kept = await readAllRows<UsageRow>(after => {
      let q = db.from('usage_samples').select('id,session_id,user_id,visitor_id,started_at,ended_at,active_ms,feature,event')
        .gte('started_at', start).lte('created_at', until).order('id').limit(1000);
      if (after) q = q.gt('id', after);
      return q;
    }, row => row.id);
    const rows = countedRows(kept);
    // 같은 기간 새 계정 수(가입하면 user_portfolios 행이 생긴다). 비회원 기록과 계정은 잇지 않는다.
    const accounts = await db.from('user_portfolios').select('user_id', { count: 'exact', head: true })
      .gte('created_at', `${shiftDay(today, 1 - days)}T00:00:00+09:00`).lte('created_at', until);
    return NextResponse.json({ funnel: aggregateFunnel(rows, today, days, accounts.error ? null : accounts.count ?? 0), available: true, firstSampleAt: kept.reduce<string | null>((min,r) => !min || r.started_at < min ? r.started_at : min, null),
      retainedDays: 30, measuredAt: until, days, ...aggregateUsage(rows, today, days) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ available: false, error: '이용 기록을 읽지 못했어요. 저장소 연결과 마이그레이션을 확인해주세요.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
} });
