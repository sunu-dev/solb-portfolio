import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { openPortfolio, openPortfolioRows, portfolioFromRow, portfolioSealConfigured, publicStocks, sealPortfolio, sealedWithPreviousKey } from '@/lib/portfolioSeal';

// 2026-12-14 A안: DB에는 수량·평단가·메모·이력·일별 합계가 평문으로 없고, 열쇠는 DB 밖(서버 환경변수)에 있다.
const keyA = randomBytes(32).toString('base64');
const keyB = randomBytes(32).toString('base64');
const data = {
  stocks: { investing: [{ symbol: 'AAPL', name: '애플', currency: 'USD', shares: 3, avgCost: 182.5, targetReturn: 20, notes: [{ text: '실적 보고 산 이유' }], broker: 'toss' }], watching: [{ symbol: '005930.KS', shares: 0, avgCost: 0, targetReturn: 0 }], sold: [] },
  daily_snapshots: [{ date: '2026-12-13', totalValue: 1_234_567 }],
  portfolio_history: [{ at: '2026-12-13', note: '추가' }],
};

beforeEach(() => { vi.stubEnv('PORTFOLIO_DATA_KEY_CURRENT', ''); vi.stubEnv('PORTFOLIO_DATA_KEY', keyA); vi.stubEnv('PORTFOLIO_DATA_KEY_PREVIOUS', ''); });
afterEach(() => vi.unstubAllEnvs());

describe('투자 기록 서버 쪽 암호화', () => {
  it('암호문에는 금액·메모가 평문으로 없고, 같은 사용자로만 다시 열린다', () => {
    const sealed = sealPortfolio('user-1', data);
    expect(sealed.startsWith('pd1.')).toBe(true);
    for (const plain of ['182.5', '1234567', '실적 보고', 'AAPL', 'toss']) expect(sealed).not.toContain(plain);
    expect(openPortfolio('user-1', sealed)).toEqual(data);
    expect(() => openPortfolio('user-2', sealed)).toThrow(); // 다른 계정 행으로 옮겨 붙이면 열리지 않는다
  });

  it('한 글자만 바뀌어도 열지 않는다', () => {
    const sealed = sealPortfolio('user-1', data);
    const parts = sealed.split('.');
    parts[4] = parts[4].slice(0, -2) + (parts[4].endsWith('AA') ? 'BB' : 'AA');
    expect(() => openPortfolio('user-1', parts.join('.'))).toThrow();
  });

  it('열쇠를 바꿔도 이전 열쇠로 잠긴 기록을 열 수 있다', () => {
    const old = sealPortfolio('user-1', data);
    vi.stubEnv('PORTFOLIO_DATA_KEY', keyB); vi.stubEnv('PORTFOLIO_DATA_KEY_PREVIOUS', keyA);
    expect(openPortfolio('user-1', old)).toEqual(data);
    expect(sealedWithPreviousKey(old)).toBe(true);
    expect(sealedWithPreviousKey(sealPortfolio('user-1', data))).toBe(false);
  });

  it('새 열쇠 칸(CURRENT)이 있으면 그 열쇠로 잠그고, 처음 열쇠로 잠긴 기록도 계속 연다', () => {
    const old = sealPortfolio('user-1', data);
    vi.stubEnv('PORTFOLIO_DATA_KEY_CURRENT', keyB);
    expect(openPortfolio('user-1', old)).toEqual(data);
    expect(sealedWithPreviousKey(old)).toBe(true);
    const fresh = sealPortfolio('user-1', data);
    expect(sealedWithPreviousKey(fresh)).toBe(false);
    // 예전 열쇠가 사라져도 새 열쇠만으로 열린다(따로 보관한 열쇠로 되살릴 수 있어야 한다)
    vi.stubEnv('PORTFOLIO_DATA_KEY', '');
    expect(portfolioSealConfigured()).toBe(true);
    expect(openPortfolio('user-1', fresh)).toEqual(data);
    expect(() => openPortfolio('user-1', old)).toThrow('portfolio_seal_key_unknown');
  });

  it('열쇠가 없으면 저장하지 않는다(평문으로 되돌아가지 않는다)', () => {
    vi.stubEnv('PORTFOLIO_DATA_KEY', '');
    expect(portfolioSealConfigured()).toBe(false);
    expect(() => sealPortfolio('user-1', data)).toThrow('portfolio_seal_key_missing');
  });

  it('DB의 종목 목록에는 종목 코드·이름·통화만 남는다', () => {
    const projected = publicStocks(data.stocks);
    expect(projected.investing).toEqual([{ symbol: 'AAPL', name: '애플', currency: 'USD' }]);
    expect(projected.watching).toEqual([{ symbol: '005930.KS' }]);
    expect(JSON.stringify(projected)).not.toMatch(/shares|avgCost|targetReturn|notes|broker|182/);
  });

  it('아직 옮기지 않은 행은 기존 칸을 그대로 읽고, 열지 못한 행은 알림 대상에서 뺀다', () => {
    expect(portfolioFromRow({ user_id: 'u', stocks: data.stocks, daily_snapshots: [], portfolio_history: [], sealed_data: null }).stocks).toEqual(data.stocks);
    const sealed = sealPortfolio('user-1', data);
    const { rows, failed } = openPortfolioRows([
      { user_id: 'user-1', stocks: publicStocks(data.stocks), sealed_data: sealed },
      { user_id: 'user-2', stocks: {}, sealed_data: sealed }, // 다른 사람 암호문 — 열리면 안 된다
    ]);
    expect(rows.map(row => row.user_id)).toEqual(['user-1']);
    expect((rows[0].stocks as typeof data.stocks).investing[0].avgCost).toBe(182.5);
    expect(failed).toEqual(['user-2']);
  });
});

describe('남은 평문 행 옮기기(매일 cleanup-pii)', () => {
  const makeDb = (rows: unknown[], statuses: string[], oldKeyRows: unknown[] = []) => {
    const rpc = vi.fn(async () => ({ data: [{ save_status: statuses.shift() ?? 'ok' }], error: null }));
    const is = vi.fn(() => ({ limit: async () => ({ data: rows, error: null }) }));
    const not = vi.fn((): unknown => ({ not, limit: async () => ({ data: oldKeyRows, error: null }) }));
    return { db: { from: () => ({ select: () => ({ is, not }) }), rpc }, rpc, is, not };
  };
  it('평문 행을 같은 updated_at 조건으로 암호문으로 옮기고, 그사이 사용자가 저장했으면 건너뛴다', async () => {
    const { sealPendingPortfolios } = await import('@/lib/portfolioSeal');
    const { db, rpc, is } = makeDb([
      { user_id: 'user-1', stocks: data.stocks, daily_snapshots: data.daily_snapshots, portfolio_history: [], updated_at: 't1' },
      { user_id: 'user-2', stocks: {}, daily_snapshots: [], portfolio_history: [], updated_at: 't2' },
    ], ['ok', 'conflict']);
    await expect(sealPendingPortfolios(db)).resolves.toEqual({ sealed: 1, resealed: 0, skipped: 1, errors: [] });
    expect(is).toHaveBeenCalledWith('sealed_data', null);
    const args = (rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(args.p_expected_updated_at).toBe('t1');
    expect(openPortfolio('user-1', args.p_sealed_data as string).daily_snapshots).toEqual(data.daily_snapshots);
    expect(JSON.stringify(args.p_stocks)).not.toMatch(/avgCost|182/);
  });
  it('열쇠가 없으면 아무것도 바꾸지 않는다', async () => {
    vi.stubEnv('PORTFOLIO_DATA_KEY', '');
    const { sealPendingPortfolios } = await import('@/lib/portfolioSeal');
    const { db, rpc } = makeDb([{ user_id: 'user-1', stocks: {}, updated_at: 't1' }], []);
    await expect(sealPendingPortfolios(db)).resolves.toEqual({ sealed: 0, resealed: 0, skipped: 0, errors: ['PORTFOLIO_DATA_KEY missing'] });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('열쇠를 바꾼 뒤 예전 열쇠로 잠긴 행을 새 열쇠로 다시 잠그고, 열 수 없는 행은 그대로 둔 채 오류로 남긴다', async () => {
    const { sealPendingPortfolios } = await import('@/lib/portfolioSeal');
    const old = sealPortfolio('user-1', data);
    vi.stubEnv('PORTFOLIO_DATA_KEY', randomBytes(32).toString('base64'));
    const lost = sealPortfolio('user-2', data);
    vi.stubEnv('PORTFOLIO_DATA_KEY', keyA); vi.stubEnv('PORTFOLIO_DATA_KEY_CURRENT', keyB);
    const { db, rpc, not } = makeDb([], ['ok'], [
      { user_id: 'user-1', sealed_data: old, updated_at: 't1' },
      { user_id: 'user-2', sealed_data: lost, updated_at: 't2' },
    ]);
    await expect(sealPendingPortfolios(db)).resolves.toEqual({ sealed: 0, resealed: 1, skipped: 0, errors: ['portfolio_seal_key_unknown'] });
    expect(rpc).toHaveBeenCalledTimes(1);
    const args = (rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(args).toMatchObject({ p_user_id: 'user-1', p_expected_updated_at: 't1' });
    const currentId = (args.p_sealed_data as string).split('.')[1];
    expect(not).toHaveBeenCalledWith('sealed_data', 'like', `pd1.${currentId}.%`);
    expect(JSON.stringify(args.p_stocks)).not.toMatch(/avgCost|182/);
    vi.stubEnv('PORTFOLIO_DATA_KEY', '');
    expect(openPortfolio('user-1', args.p_sealed_data as string)).toEqual(data);
  });
});
