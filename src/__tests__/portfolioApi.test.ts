import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';

// 2026-12-14 A안: /api/portfolio — 저장할 때 서버가 암호화하고, DB에는 종목 목록(코드·이름·통화)과 암호문만 보낸다.
vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => ({
  getServiceClient: () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.maybeSingle }) }) }),
  }),
}));
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {}, rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
}));
import { GET, PUT } from '@/app/api/portfolio/route';
import { openPortfolio, sealPortfolio } from '@/lib/portfolioSeal';

const key = randomBytes(32).toString('base64');
const request = (method: string, body?: unknown, token = 'e30.' + Buffer.from(JSON.stringify({ sub: 'user-1' })).toString('base64url') + '.sig') =>
  new NextRequest('https://example.test/api/portfolio', { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const STOCKS = { investing: [{ symbol: 'AAPL', name: '애플', shares: 3, avgCost: 182.5, targetReturn: 20 }], watching: [], sold: [] };

beforeEach(() => {
  vi.stubEnv('PORTFOLIO_DATA_KEY', key);
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1', email: null } }, error: null });
  mocks.rpc.mockReset(); mocks.maybeSingle.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/portfolio', () => {
  it('로그인하지 않으면 읽거나 쓸 수 없다', async () => {
    const anonymous = (method: string, body?: unknown) => new NextRequest('https://example.test/api/portfolio', { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect((await GET(anonymous('GET'))).status).toBe(401);
    expect((await PUT(anonymous('PUT', { stocks: STOCKS }))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('저장: DB에는 종목 목록과 암호문만 가고, 암호문은 이 사용자로만 열린다', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ save_status: 'ok', saved_updated_at: '2026-12-14T00:00:00Z' }], error: null });
    const response = await PUT(request('PUT', { stocks: STOCKS, dailySnapshots: [{ date: '2026-12-13', totalValue: 999999 }], portfolioHistory: [], expectedUpdatedAt: '2026-12-13T00:00:00Z' }));
    expect(response.status).toBe(200);
    expect((await response.json()).result.save_status).toBe('ok');
    const [fn, args] = mocks.rpc.mock.calls[0];
    expect(fn).toBe('save_user_portfolio_sealed');
    expect(args.p_user_id).toBe('user-1');
    expect(args.p_expected_updated_at).toBe('2026-12-13T00:00:00Z');
    expect(args.p_stocks.investing).toEqual([{ symbol: 'AAPL', name: '애플' }]);
    expect(JSON.stringify(args)).not.toMatch(/182\.5|999999|avgCost|shares/);
    expect(openPortfolio('user-1', args.p_sealed_data).stocks).toEqual(STOCKS);
  });

  it('열쇠가 없으면 저장하지 않는다', async () => {
    vi.stubEnv('PORTFOLIO_DATA_KEY', '');
    const response = await PUT(request('PUT', { stocks: STOCKS }));
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe('portfolio_seal_unavailable');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('읽기: 암호문을 풀어 본인에게 돌려주고, 아직 옮기지 않은 행은 그대로 돌려준다', async () => {
    const sealed = sealPortfolio('user-1', { stocks: STOCKS, daily_snapshots: [], portfolio_history: [] });
    mocks.maybeSingle.mockResolvedValueOnce({ data: { user_id: 'user-1', stocks: { investing: [{ symbol: 'AAPL' }] }, sealed_data: sealed, updated_at: 't1' }, error: null });
    expect((await (await GET(request('GET'))).json()).row).toEqual({ stocks: STOCKS, daily_snapshots: [], portfolio_history: [], updated_at: 't1' });
    mocks.maybeSingle.mockResolvedValueOnce({ data: { user_id: 'user-1', stocks: STOCKS, daily_snapshots: [], portfolio_history: [], sealed_data: null, updated_at: 't0' }, error: null });
    expect((await (await GET(request('GET'))).json()).row.stocks).toEqual(STOCKS);
  });

  it('읽기: 열지 못하면 빈 기록이 아니라 오류로 돌려준다(빈 기록으로 보이면 다음 저장이 덮어쓴다)', async () => {
    const sealedForOther = sealPortfolio('user-2', { stocks: STOCKS, daily_snapshots: [], portfolio_history: [] });
    mocks.maybeSingle.mockResolvedValueOnce({ data: { user_id: 'user-1', stocks: {}, sealed_data: sealedForOther, updated_at: 't1' }, error: null });
    const response = await GET(request('GET'));
    expect(response.status).toBe(503);
  });
});
