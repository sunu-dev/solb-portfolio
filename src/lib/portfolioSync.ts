import { supabase } from './supabase';
import type { PortfolioStocks } from '@/config/constants';
import {
  normalizePortfolioVersions,
  type PortfolioVersionEntry,
} from '@/lib/portfolioReconciliation';
import { normalizePortfolioSyncPayload } from '@/lib/portfolioSyncOutbox';
import { stripLocalOnlyStocks } from '@/lib/guestWatchlist';
import type { DailySnapshot } from '@/utils/dailySnapshot';
import { allowLegacyPortfolioWrite, isProtectedPortfolioOwner } from '@/lib/portfolioVaultPolicy';

export type LoadResult =
  | {
      status: 'ok';
      stocks: PortfolioStocks;
      dailySnapshots: DailySnapshot[];
      updatedAt: string;
      /** undefined면 운영 DB에 컬럼이 아직 없어 로컬 기록을 유지해야 한다. */
      portfolioHistory?: PortfolioVersionEntry[];
    }
  | { status: 'empty' }       // 정상 응답 + DB row 없음 (첫 로그인)
  | { status: 'error'; error: string }; // 네트워크/RLS/일시적 오류 — save 금지

export type SaveResult =
  | {
      status: 'ok';
      dailySnapshotsSaved: boolean;
      portfolioHistorySaved: boolean;
      updatedAt: string;
    }
  | { status: 'conflict'; remoteUpdatedAt?: string }
  | { status: 'error'; error: string };

function toLoadResult(
  data: Record<string, unknown> | null,
  options: { historyAvailable: boolean },
): LoadResult {
  if (!data?.stocks) return { status: 'empty' };
  const normalized = normalizePortfolioSyncPayload({
    stocks: data.stocks,
    snapshots: Array.isArray(data.daily_snapshots)
      ? data.daily_snapshots
      : [],
    history: options.historyAvailable
      ? data.portfolio_history
      : [],
  });
  if (!normalized) {
    return {
      status: 'error',
      error: '클라우드 포트폴리오 데이터 형식을 확인하지 못했습니다.',
    };
  }
  return {
    status: 'ok',
    stocks: normalized.stocks,
    updatedAt: typeof data.updated_at === 'string'
      ? data.updated_at
      : new Date(0).toISOString(),
    dailySnapshots: normalized.snapshots,
    portfolioHistory: options.historyAvailable
      ? normalized.history
      : undefined,
  };
}

/**
 * 포트폴리오 DB 로드 — 결과 명확히 구분 (정합성 결함 C1 수정)
 *
 * 신규 컬럼이 아직 없는 운영 환경에서도 stocks를 읽되, 없는 history는 undefined로
 * 반환해 기기 안의 복구 기록을 실수로 빈 배열로 덮지 않는다.
 */
export async function loadPortfolio(userId: string): Promise<LoadResult> {
  try {
    if (isProtectedPortfolioOwner(userId)) return { status: 'error', error: '투자 기록의 잠금을 해제한 뒤 다시 확인해주세요.' };
  } catch { return { status: 'error', error: '기록 보호 상태를 확인하지 못했어요.' }; }
  // 투자 기록은 서버(/api/portfolio)가 암호문을 풀어 본인에게만 돌려준다(2026-12-14 A안). 브라우저는 DB를 직접 읽지 않는다.
  const response = await portfolioRequest(userId, 'GET');
  if (!response.ok) return { status: 'error', error: response.error };
  const row = (response.body as { row?: Record<string, unknown> | null } | null)?.row ?? null;
  return toLoadResult(row, { historyAvailable: true });
}

/** 로그인 세션의 토큰으로 /api/portfolio를 부른다. 다른 계정의 세션이면 부르지 않는다. */
async function portfolioRequest(userId: string, method: 'GET' | 'PUT', payload?: unknown): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session || session.user.id !== userId) return { ok: false, error: '로그인 정보를 확인하지 못했어요.' };
    const response = await fetch('/api/portfolio', {
      method, cache: 'no-store',
      headers: { Authorization: `Bearer ${session.access_token}`, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const body = await response.json().catch(() => null) as { error?: string } | null;
    if (!response.ok) return { ok: false, error: body?.error ?? `portfolio_${response.status}` };
    return { ok: true, body };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

/** @deprecated use loadPortfolio for explicit error vs empty distinction */
export async function loadPortfolioFromDB(userId: string): Promise<PortfolioStocks | null> {
  const result = await loadPortfolio(userId);
  return result.status === 'ok' ? result.stocks : null;
}

// Save portfolio to Supabase (upsert)
// dailySnapshots도 함께 저장 — 신규 컬럼 미존재 시 컬럼 제외 retry
/**
 * 데모(둘러보기) 종목은 서버에 저장하지 않는다.
 * 온보딩/비로그인 샘플(demo:true)이 실제 계좌 포트폴리오로 동기화되는 오염을 차단.
 * 로컬(Zustand persist) 표시는 그대로 두고, DB upsert 직전에만 걸러낸다.
 */
// 비로그인 관심 종목(guestWatch:true)도 같은 자리에서 뺀다 — 이 브라우저에만 저장하는 항목이다.
function stripDemoStocks(stocks: PortfolioStocks): PortfolioStocks {
  return stripLocalOnlyStocks(stocks);
}

export async function savePortfolioToDB(
  userId: string,
  stocks: PortfolioStocks,
  dailySnapshots?: DailySnapshot[],
  portfolioHistory?: PortfolioVersionEntry[],
  expectedUpdatedAt?: string | null,
): Promise<SaveResult> {
  if (!allowLegacyPortfolioWrite(userId)) {
    return { status: 'error', error: '보호된 투자 기록은 암호화 저장 경로에서만 변경할 수 있어요.' };
  }
  const cleanStocks = stripDemoStocks(stocks);
  const normalizedHistory = portfolioHistory !== undefined
    ? normalizePortfolioVersions(portfolioHistory)
    : [];

  // 서버(/api/portfolio)가 암호화해 저장하고, DB 함수가 updated_at을 비교해 다중 탭·기기 덮어쓰기를 원자적으로 막는다.
  // expectedUpdatedAt이 null이면 아직 서버 기록이 없을 때만 새로 만든다(예전 upsert 경로는 더 쓰지 않는다).
  const response = await portfolioRequest(userId, 'PUT', {
    stocks: cleanStocks,
    dailySnapshots: dailySnapshots ?? [],
    portfolioHistory: normalizedHistory,
    expectedUpdatedAt: expectedUpdatedAt ?? null,
  });
  if (!response.ok) return { status: 'error', error: response.error };
  const result = (response.body as { result?: Record<string, unknown> | null } | null)?.result;
  if (!result || typeof result !== 'object') {
    return { status: 'error', error: '포트폴리오 저장 결과를 확인하지 못했습니다.' };
  }
  const savedAt = typeof result.saved_updated_at === 'string' ? result.saved_updated_at : undefined;
  if (result.save_status === 'conflict') {
    return { status: 'conflict', remoteUpdatedAt: savedAt };
  }
  if (result.save_status !== 'ok' || !savedAt) {
    return { status: 'error', error: '포트폴리오 저장 상태가 올바르지 않습니다.' };
  }
  return {
    status: 'ok',
    dailySnapshotsSaved: true,
    portfolioHistorySaved: true,
    updatedAt: savedAt,
  };
}
