import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

/**
 * 이용자 창구 (2026-12-06): 공지사항, 오류·개선 요청, 관리자 '의견·신고'.
 */
const mocks = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  process.env.SLACK_WEBHOOK_URL = 'https://hooks.example.test/joobi';
  return { insert: vi.fn(), getUser: vi.fn(), adminFrom: vi.fn(), adminGetUser: vi.fn(), fetch: vi.fn() };
});

vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, from: () => ({ insert: mocks.insert }) }),
}));
vi.mock('@/lib/supabaseServer', () => {
  const client = { auth: { getUser: mocks.adminGetUser }, from: mocks.adminFrom };
  return { getServiceClient: () => client, requireServiceClient: () => client, getAuthClient: () => client };
});
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {},
  rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
}));
vi.mock('@/lib/cronAlert', () => ({ sendCronAlert: vi.fn() }));

import { POST as report } from '@/app/api/feedback/report/route';
import { GET as listReports, PATCH as patchReport } from '@/app/api/admin/reports/route';
import { NOTICES } from '@/config/notices';

const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const adminToken = jwt({ sub: 'mfa-admin', aal: 'aal2' });
const memberToken = jwt({ sub: 'member' });
const reportId = `00000000-0000-4000-8000-${'0'.repeat(10)}42`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_IDS', 'mfa-admin');
  vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
  mocks.insert.mockResolvedValue({ error: null });
  mocks.getUser.mockResolvedValue({ data: { user: null } });
  mocks.adminGetUser.mockImplementation(async (token: string) => token === adminToken
    ? { data: { user: { id: 'mfa-admin', email: 'admin@example.test' } }, error: null }
    : { data: { user: { id: 'member', email: null } }, error: null });
  mocks.fetch.mockResolvedValue(new Response('ok'));
  vi.stubGlobal('fetch', mocks.fetch);
});

const post = (body: unknown) => report(new NextRequest('https://joobi.test/api/feedback/report', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));

describe('오류·개선 요청 보내기', () => {
  it('이메일은 받아도 저장하지 않고, 화면에 없는 분류는 개선 요청으로 둔다', async () => {
    const response = await post({ category: 'payment', message: '알림 기록을 날짜별로 보고 싶어요', page: '/help', email: 'someone@example.test' });
    expect(response.status).toBe(200);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ category: 'feedback', user_email: null, message: '알림 기록을 날짜별로 보고 싶어요' }));
  });

  it('Slack에는 내용·이메일·브라우저 정보를 보내지 않고 새 글이 있다는 것만 알린다', async () => {
    await post({ category: 'bug', message: '소식 화면에서 빈 화면이 나와요', email: 'someone@example.test' });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const sent = String((mocks.fetch.mock.calls[0][1] as RequestInit).body);
    expect(sent).toContain('오류 제보');
    expect(sent).not.toContain('빈 화면');
    expect(sent).not.toContain('someone@example.test');
    expect(sent).not.toMatch(/UA:|user_id/);
  });

  it('5자 미만은 저장하지 않는다', async () => {
    expect((await post({ message: '네' })).status).toBe(400);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});

describe('관리자 의견·신고', () => {
  const request = (method: string, token: string, body?: unknown) => new NextRequest('https://joobi.test/api/admin/reports', {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  it('관리자 2단계 인증이 없으면 막는다', async () => {
    expect((await listReports(request('GET', memberToken))).status).toBe(403);
    expect((await patchReport(request('PATCH', memberToken, { id: reportId, status: 'resolved' }))).status).toBe(403);
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });

  it('목록은 계정 앞 8자리만, 예전 이메일·브라우저 정보 없이 보낸다', async () => {
    const select = vi.fn(() => ({ order: () => ({ limit: async () => ({ data: [
      { id: reportId, created_at: '2026-12-06T01:00:00Z', user_id: `12345678-${'a'.repeat(4)}-4bbb-8ccc-${'d'.repeat(12)}`, category: 'payment', page: '/help', message: '좋아요', status: 'wontfix' },
    ], error: null }) }) }));
    mocks.adminFrom.mockReturnValue({ select });
    const body = await (await listReports(request('GET', adminToken))).json();
    expect(select).toHaveBeenCalledWith('id, created_at, user_id, category, page, message, status');
    expect(body.reports).toEqual([{ id: reportId, createdAt: '2026-12-06T01:00:00Z', account: '12345678', category: 'feedback', page: '/help', message: '좋아요', status: 'resolved' }]);
  });

  it('상태는 처리 전·처리함만, 없는 글은 404', async () => {
    expect((await patchReport(request('PATCH', adminToken, { id: reportId, status: 'deleted' }))).status).toBe(400);
    const update = vi.fn(() => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }));
    mocks.adminFrom.mockReturnValue({ update });
    expect((await patchReport(request('PATCH', adminToken, { id: reportId, status: 'resolved' }))).status).toBe(404);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: 'resolved', resolved_at: expect.any(String) }));
  });
});

describe('공지사항 목록', () => {
  it('최신 글이 위에 있고, 날짜·아이디가 올바르며, 링크는 주비 안쪽이다', () => {
    expect(NOTICES.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    NOTICES.forEach((notice, index) => {
      expect(notice.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isFinite(Date.parse(`${notice.date}T00:00:00+09:00`))).toBe(true);
      if (index > 0) expect(notice.date <= NOTICES[index - 1].date).toBe(true);
      expect(ids.has(notice.id)).toBe(false);
      ids.add(notice.id);
      expect(notice.body.length).toBeGreaterThan(0);
      for (const link of notice.links ?? []) expect(link.href.startsWith('/')).toBe(true);
    });
  });
});
