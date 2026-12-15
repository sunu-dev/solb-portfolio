import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

// 2026-12-15: 관리자 통계가 운영 DB에 없는 gemini_key_usage를 읽다가 화면 전체가 500으로 실패했다.
vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
const mocks = vi.hoisted(() => ({ tables: [] as string[], getUser: vi.fn(), budget: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => {
  const builder = (): Record<string, unknown> => {
    const self: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'neq', 'not', 'order', 'limit', 'throwOnError']) self[method] = () => self;
    self.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], count: 0, error: null });
    return self;
  };
  return {
    getServiceClient: () => ({ auth: { getUser: mocks.getUser } }),
    requireServiceClient: () => ({ from: (table: string) => { mocks.tables.push(table); return builder(); } }),
  };
});
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {}, rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
}));
vi.mock('@/lib/aiBudgetGuard', () => ({ getAiMonthlyBudgetStatus: mocks.budget }));
import { GET as overview } from '@/app/api/admin/overview/route';

const request = () => new NextRequest('https://example.test/api/admin/overview', {
  headers: { authorization: `Bearer e30.${Buffer.from(JSON.stringify({ sub: 'mfa-admin', aal: 'aal2' })).toString('base64url')}.sig` },
});
beforeEach(() => {
  vi.stubEnv('ADMIN_IDS', 'mfa-admin'); vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
  mocks.tables.length = 0;
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'mfa-admin', email: 'admin@example.test' } }, error: null });
  mocks.budget.mockResolvedValue({ enabled: true, allowed: true, budgetUsd: 10, stopAtUsd: 9.5, spentUsd: 0.57, remainingUsd: 9.43, usagePercent: 5.7 });
});

describe('관리자 통계', () => {
  it('없는 Gemini 표를 읽지 않고, 이번 달 AI 비용과 멈춤 기준을 돌려준다', async () => {
    const response = await overview(request());
    expect(response.status).toBe(200);
    expect(mocks.tables).not.toContain('gemini_key_usage');
    const body = await response.json();
    expect(body).not.toHaveProperty('geminiUsage');
    expect(body.aiBudget).toEqual({ enabled: true, allowed: true, budgetUsd: 10, stopAtUsd: 9.5, spentUsd: 0.57, reason: null });
  });
});
