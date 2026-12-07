import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ adminFrom: vi.fn(), adminGetUser: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => {
  const client = { auth: { getUser: mocks.adminGetUser }, from: mocks.adminFrom };
  return { getServiceClient: () => client, requireServiceClient: () => client, getAuthClient: () => client };
});

import { readMonthAiCosts } from '@/lib/aiBudgetGuard';
import { buildAiBudgetReport, type AiLedgerRow } from '@/lib/aiBudgetReport';
import { GET } from '@/app/api/admin/ai-budget/route';

/** 2026-12-07: the monthly AI budget must see every row, and the admin can read where it stands. */
const row = (created_at: string, usd: number, feature = 'ai-analysis', provider = 'claude', success = true): AiLedgerRow =>
  ({ created_at, feature, provider, estimated_cost_usd: usd, success });

function pagedLedger(total: number, failAt?: number) {
  const ranges: [number, number][] = [];
  const query = {
    select: () => query, gte: () => query, order: () => query,
    range: (from: number, to: number) => { ranges.push([from, to]); return query; },
    abortSignal: () => {
      const [from, to] = ranges.at(-1)!;
      if (failAt !== undefined && from >= failAt) return Promise.resolve({ data: null, error: { message: 'down' } });
      const count = Math.max(0, Math.min(to, total - 1) - from + 1);
      return Promise.resolve({ data: Array.from({ length: count }, () => ({ estimated_cost_usd: 0.01 })), error: null });
    },
  };
  return { client: { from: () => query }, ranges };
}

describe('monthly AI ledger reads', () => {
  it('reads past the 1,000-row page limit so the budget sees the whole month', async () => {
    const { client, ranges } = pagedLedger(2_350);
    const rows = await readMonthAiCosts<{ estimated_cost_usd: number }>(client as never, '2026-11-30T15:00:00Z', 'estimated_cost_usd');
    expect(rows).toHaveLength(2_350);
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('fails closed (null) when any page cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = pagedLedger(2_350, 1000);
    expect(await readMonthAiCosts(client as never, '2026-11-30T15:00:00Z', 'estimated_cost_usd')).toBeNull();
  });
});

describe('AI budget report', () => {
  it('totals the month, groups by feature and provider, and shows the last seven Korean days', () => {
    const report = buildAiBudgetReport([
      row('2026-12-01T00:00:00Z', 0.5), row('2026-12-07T01:00:00Z', 0.25, 'assistant-public-sources'),
      row('2026-12-07T02:00:00Z', 0.25, 'ai-analysis', 'claude', false), row('2026-12-07T03:00:00Z', 0.1, 'company-business', 'gemini'),
    ], { budgetUsd: 10, stopRatio: 0.95, monthStart: '2026-11-30T15:00:00.000Z', now: new Date('2026-12-07T08:00:00Z') });
    expect(report.budget).toMatchObject({ enabled: true, allowed: true, budgetUsd: 10, stopAtUsd: 9.5, spentUsd: 1.1 });
    expect(report.month).toMatchObject({ calls: 4, failedCalls: 1, usd: 1.1 });
    expect(report.month.byFeature[0]).toEqual({ feature: 'ai-analysis', calls: 2, usd: 0.75 });
    expect(report.month.byProvider.map(item => item.provider)).toEqual(['claude', 'gemini']);
    expect(report.last7Days.map(item => item.day)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(report.last7Days.at(-1)).toEqual({ day: '2026-12-07', calls: 3, usd: 0.6 });
    expect(report.notes[0]).toContain('$9.50');
  });

  it('says plainly when no budget is set, and stops at 95% when one is', () => {
    const off = buildAiBudgetReport([], { budgetUsd: 0, stopRatio: 0.95, monthStart: 'x', now: new Date('2026-12-07T08:00:00Z') });
    expect(off.budget.enabled).toBe(false); expect(off.notes[0]).toContain('꺼져 있어요');
    const reached = buildAiBudgetReport([row('2026-12-07T01:00:00Z', 9.6)], { budgetUsd: 10, stopRatio: 0.95, monthStart: 'x', now: new Date('2026-12-07T08:00:00Z') });
    expect(reached.budget).toMatchObject({ allowed: false, reason: 'budget_reached' });
  });
});

describe('GET /api/admin/ai-budget', () => {
  const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
  const adminToken = jwt({ sub: 'mfa-admin', aal: 'aal2' });
  const call = (token: string) => GET(new NextRequest('https://joobi.test/api/admin/ai-budget', { headers: { authorization: `Bearer ${token}` } }));
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('ADMIN_IDS', 'mfa-admin'); vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
    vi.stubEnv('AI_MONTHLY_BUDGET_USD', '10');
    mocks.adminGetUser.mockImplementation(async (token: string) => token === adminToken
      ? { data: { user: { id: 'mfa-admin', email: 'admin@example.test' } }, error: null }
      : { data: { user: { id: 'member', email: null } }, error: null });
  });

  it('is closed to anyone without admin two-step sign-in', async () => {
    expect((await call(jwt({ sub: 'member' }))).status).toBe(403);
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });

  it('reports the budget for an admin and fails visibly when the ledger is unreadable', async () => {
    mocks.adminFrom.mockReturnValue(pagedLedger(3).client.from());
    const body = await (await call(adminToken)).json();
    expect(body.budget).toMatchObject({ enabled: true, budgetUsd: 10 });
    expect(body.month.calls).toBe(3);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.adminFrom.mockReturnValue(pagedLedger(3, 0).client.from());
    expect((await call(adminToken)).status).toBe(503);
  });
});
