import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortfolioStocks } from '@/config/constants';
import { loadPortfolio, savePortfolioToDB } from '@/lib/portfolioSync';

// 2026-12-14 A안: 브라우저는 DB를 직접 읽고 쓰지 않고 /api/portfolio(서버가 암호화·복호화)를 거친다.
// 저장 계약(충돌은 덮어쓰지 않음, 데모 종목 제외, 오류를 성공으로 삼키지 않음)은 그대로다.
const mocks = vi.hoisted(() => ({ getSession: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: mocks.getSession }, from: mocks.from, rpc: mocks.rpc } }));

const STOCKS: PortfolioStocks = {
  investing: [{ symbol: 'AAPL', avgCost: 100, shares: 2, targetReturn: 10 }],
  watching: [{ symbol: 'NVDA', avgCost: 0, shares: 0, targetReturn: 0, demo: true }],
  sold: [],
};
const fetchMock = vi.fn();
const respond = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body as string);

beforeEach(() => {
  fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock);
  mocks.from.mockReset(); mocks.rpc.mockReset();
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' }, access_token: 'token-1' } }, error: null });
});
afterEach(() => vi.unstubAllGlobals());

describe('포트폴리오 클라우드 저장 계약', () => {
  it('마지막으로 읽은 서버 시각과 함께 서버에 보내고, 데모 종목은 빼며, 성공을 명확히 돌려준다', async () => {
    respond(200, { result: { save_status: 'ok', saved_updated_at: '2026-07-28T09:00:00.000Z' } });
    await expect(savePortfolioToDB('user-1', STOCKS, [], [], '2026-07-28T08:00:00.000Z')).resolves.toEqual({
      status: 'ok', dailySnapshotsSaved: true, portfolioHistorySaved: true, updatedAt: '2026-07-28T09:00:00.000Z',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/portfolio', expect.objectContaining({ method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer token-1' }) }));
    expect(sentBody()).toEqual(expect.objectContaining({ expectedUpdatedAt: '2026-07-28T08:00:00.000Z', stocks: expect.objectContaining({ watching: [] }) }));
    // 브라우저가 DB에 직접 쓰지 않는다.
    expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('다른 기기가 먼저 저장했으면 덮어쓰지 않고 충돌을 반환한다', async () => {
    respond(200, { result: { save_status: 'conflict', saved_updated_at: '2026-07-28T09:00:00.000Z' } });
    await expect(savePortfolioToDB('user-1', STOCKS, [], [], '2026-07-28T08:00:00.000Z'))
      .resolves.toEqual({ status: 'conflict', remoteUpdatedAt: '2026-07-28T09:00:00.000Z' });
  });

  it('일시적 저장 오류를 성공처럼 삼키지 않는다', async () => {
    respond(503, { error: 'portfolio storage unavailable' });
    await expect(savePortfolioToDB('user-1', STOCKS, [], [], null)).resolves.toEqual({ status: 'error', error: 'portfolio storage unavailable' });
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(savePortfolioToDB('user-1', STOCKS, [], [], null)).resolves.toEqual({ status: 'error', error: 'network_error' });
  });

  it('다른 계정의 세션이면 보내지 않는다', async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'someone-else' }, access_token: 't' } }, error: null });
    await expect(savePortfolioToDB('user-1', STOCKS, [], [], null)).resolves.toEqual(expect.objectContaining({ status: 'error' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('읽기도 서버를 거치고, 서버가 못 열면 빈 기록이 아니라 오류로 돌려준다', async () => {
    respond(200, { row: { stocks: { investing: [{ symbol: 'AAPL', avgCost: 100, shares: 2, targetReturn: 10 }], watching: [], sold: [] }, daily_snapshots: [], portfolio_history: [], updated_at: '2026-07-28T09:00:00.000Z' } });
    const loaded = await loadPortfolio('user-1');
    expect(loaded.status).toBe('ok');
    respond(503, { error: 'portfolio unavailable' });
    await expect(loadPortfolio('user-1')).resolves.toEqual({ status: 'error', error: 'portfolio unavailable' });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
