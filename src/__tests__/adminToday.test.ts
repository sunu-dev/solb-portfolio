import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

// 2026-12-17 관리자 '오늘 한눈에': 항목마다 따로 읽어 하나가 실패해도 나머지는 돌려준다.
vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), budget: vi.fn(), listUsers: vi.fn(), failTable: '' as string, rows: {} as Record<string, unknown[]>, counts: {} as Record<string, number> }));
vi.mock('@/lib/supabaseServer', () => {
  const builder = (table: string): Record<string, unknown> => {
    const self: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'neq', 'not', 'is', 'or', 'gte', 'order', 'limit', 'abortSignal']) self[method] = () => self;
    self.then = (resolve: (value: unknown) => unknown) => resolve(table === mocks.failTable
      ? { data: null, count: null, error: { message: 'boom' } }
      : { data: mocks.rows[table] ?? [], count: mocks.counts[table] ?? 0, error: null });
    return self;
  };
  return {
    getServiceClient: () => ({ auth: { getUser: mocks.getUser } }),
    requireServiceClient: () => ({ from: builder, auth: { admin: { listUsers: mocks.listUsers } } }),
  };
});
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {}, rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
}));
vi.mock('@/lib/aiBudgetGuard', () => ({ getAiMonthlyBudgetStatus: mocks.budget }));
import { GET } from '@/app/api/admin/today/route';

const request = (aal = 'aal2') => new NextRequest('https://example.test/api/admin/today', {
  headers: { authorization: `Bearer e30.${Buffer.from(JSON.stringify({ sub: 'mfa-admin', aal })).toString('base64url')}.sig` },
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-17T05:00:00Z')); // 14:00 KST
  vi.stubEnv('ADMIN_IDS', 'mfa-admin'); vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'mfa-admin', email: 'admin@example.test' } }, error: null });
  mocks.budget.mockResolvedValue({ enabled: true, allowed: true, budgetUsd: 10, stopAtUsd: 9.5, spentUsd: 0.57, remainingUsd: 9.43, usagePercent: 5.7 });
  mocks.listUsers.mockResolvedValue({ data: { users: [
    { created_at: '2026-12-17T01:00:00Z' }, { created_at: '2026-12-16T03:00:00Z' }, { created_at: '2026-04-01T00:00:00Z' },
  ] }, error: null });
  mocks.failTable = '';
  mocks.rows = { usage_samples: [{ visitor_id: 'v1', user_id: null }, { visitor_id: 'v1', user_id: null }, { visitor_id: 'v2', user_id: 'u1' }],
    ai_usage: [{ symbol: 'AAPL' }, { symbol: 'AAPL' }, { symbol: 'GENERAL' }, { symbol: 'TSLA' }], app_config: [{ key: 'service_mode', value: 'open' }] };
  mocks.counts = { ai_usage: 4, bug_reports: 2, assistant_quality_cases: 0, signup_waitlist: 1, stock_listings: 5 };
});

describe('관리자 오늘 한눈에', () => {
  it('가입·방문·AI·상태·확인할 일을 한 번에 돌려주고 계정 정보는 싣지 않는다', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.failed).toEqual([]);
    expect(body.signups).toEqual({ today: 1, yesterday: 1, total: 3 });
    expect(body.visitors).toEqual({ today: 2, members: 1 });
    expect(body.ai.topSymbols).toEqual([{ symbol: 'AAPL', count: 2 }, { symbol: 'TSLA', count: 1 }]);
    expect(body.service.mode).toBe('open');
    expect(body.todo).toEqual({ reports: 2, quality: 0, waitlist: 1, listings: 5 });
    expect(body.budget).toMatchObject({ spentUsd: 0.57, stopAtUsd: 9.5, reason: null });
    expect(JSON.stringify(body)).not.toMatch(/admin@example|mfa-admin|u1|v1/);
  });

  it('한 항목이 실패해도 나머지는 그대로 돌려주고 실패한 이름만 알린다', async () => {
    mocks.failTable = 'usage_samples';
    const body = await (await GET(request())).json();
    expect(body.failed).toEqual(['visitors']);
    expect(body.visitors).toBeNull();
    expect(body.signups.today).toBe(1);
    expect(body.todo.reports).toBe(2);
  });

  it('방문 수에서 뺀 브라우저는 오늘 방문에도 세지 않는다', async () => {
    mocks.rows.usage_samples = [{ session_id: 's1', visitor_id: 'robot', user_id: null }, { session_id: 'robot', visitor_id: 'robot', user_id: null }, { session_id: 's2', visitor_id: 'v2', user_id: null }];
    expect((await (await GET(request())).json()).visitors).toEqual({ today: 1, members: 0 });
  });

  it('2단계 인증을 마치지 않은 관리자에게는 열지 않는다', async () => {
    expect((await GET(request('aal1'))).status).toBe(403);
  });
});
