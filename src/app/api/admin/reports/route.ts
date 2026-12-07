import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';

/**
 * 관리자 — 이용자가 보낸 오류·개선 요청 (2026-12-06).
 *
 * 도움말의 '오류·개선 요청 보내기'는 bug_reports에 쌓이는데 관리자 화면에서 볼 곳이 없었다
 * (Slack 알림만 있었고, 이제 Slack에는 내용을 보내지 않는다). 최근 100건과 처리 상태를 보여주고 상태만 바꾼다.
 * 계정은 ID 앞 8자리만 보낸다. 브라우저 정보·예전 이메일 칸은 보내지 않는다.
 */
const headers = { 'Cache-Control': 'private, no-store' };
const STATUSES = ['open', 'resolved'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = { id: string; created_at: string; user_id: string | null; category: string | null; page: string | null; message: string; status: string | null };

export const GET = defineRoute({
  name: '/api/admin/reports',
  auth: 'admin',
  handler: async () => {
    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: '의견·신고를 불러오지 못했어요.' }, { status: 503, headers });
    const { data, error } = await db.from('bug_reports')
      .select('id, created_at, user_id, category, page, message, status')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) return NextResponse.json({ error: '의견·신고를 불러오지 못했어요.' }, { status: 503, headers });
    return NextResponse.json({
      reports: (data as Row[]).map(row => ({
        id: row.id,
        createdAt: row.created_at,
        account: row.user_id ? row.user_id.slice(0, 8) : null,
        category: row.category === 'bug' || row.category === 'praise' ? row.category : 'feedback',
        page: row.page,
        message: row.message,
        status: row.status === 'resolved' || row.status === 'wontfix' ? 'resolved' : 'open',
      })),
    }, { headers });
  },
});

export const PATCH = defineRoute({
  name: '/api/admin/reports',
  auth: 'admin',
  handler: async ({ req }) => {
    const body = await req.json().catch(() => null) as { id?: unknown; status?: unknown } | null;
    const id = body?.id;
    const status = body?.status;
    if (typeof id !== 'string' || !UUID.test(id) || !STATUSES.includes(status as typeof STATUSES[number])) {
      return NextResponse.json({ error: '바꿀 신고와 상태를 확인해주세요.' }, { status: 400, headers });
    }
    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: '상태를 바꾸지 못했어요.' }, { status: 503, headers });
    const { data, error } = await db.from('bug_reports')
      .update({ status, resolved_at: status === 'resolved' ? new Date().toISOString() : null })
      .eq('id', id)
      .select('id');
    if (error) return NextResponse.json({ error: '상태를 바꾸지 못했어요.' }, { status: 503, headers });
    if (!Array.isArray(data) || data.length !== 1) return NextResponse.json({ error: '신고를 찾지 못했어요.' }, { status: 404, headers });
    return NextResponse.json({ ok: true }, { headers });
  },
});
