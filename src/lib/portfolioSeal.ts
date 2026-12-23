/**
 * 투자 기록 서버 쪽 암호화 (2026-12-14, 사용자 결정: A안 — 서비스는 그대로, DB에는 금액이 평문으로 없게).
 *
 * - 수량·평단가·목표·메모 등 보유 종목 전체, 변경 이력, 일별 합계를 AES-256-GCM 암호문 한 칸(sealed_data)에 담는다.
 * - stocks 칸에는 종목 기준 기능(가격 알림·종목 소식)에 필요한 종목 코드·이름·통화만 남긴다(publicStocks).
 * - 열쇠는 DB와 다른 곳(Vercel 환경변수 PORTFOLIO_DATA_KEY)에 둔다. DB나 백업만 유출되면 금액을 읽을 수 없다.
 *   DB와 서버 설정을 함께 빼앗기면 막지 못한다(서버가 알림을 계산하려면 열 수 있어야 한다).
 * - 암호문은 사용자 id를 추가 인증 데이터로 묶어, 다른 계정의 행으로 옮겨 붙이면 열리지 않는다.
 * - 열쇠 교체(2026-12-23): PORTFOLIO_DATA_KEY_CURRENT가 있으면 그 열쇠로 저장하고, PORTFOLIO_DATA_KEY·_PREVIOUS는 예전 기록과
 *   백업을 여는 데만 쓴다. 처음 열쇠(PORTFOLIO_DATA_KEY)는 Vercel에서 다시 꺼내 볼 수 없는 값이라 다른 칸으로 옮길 수 없어서,
 *   새 열쇠를 따로 두는 방식으로 바꾼다. 예전 열쇠로 잠긴 행은 cleanup-pii가 새 열쇠로 다시 잠근다.
 *   예전 열쇠 칸은 그 열쇠로 만든 백업이 모두 지워진 뒤(교체 후 약 197일)에만 지운다.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { PortfolioStocks, StockItem } from '@/config/constants';

const FORMAT = 'pd1';

function assertServer() {
  if (typeof window !== 'undefined') throw new Error('portfolioSeal is server-only');
}

type DataKey = { id: string; key: Buffer };
function readKey(value: string | undefined): DataKey | null {
  if (!value) return null;
  const key = Buffer.from(value.trim(), 'base64');
  if (key.length !== 32) throw new Error('PORTFOLIO_DATA_KEY must be 32 bytes in base64');
  return { id: createHash('sha256').update(key).digest('hex').slice(0, 8), key };
}
/** 첫 번째가 저장에 쓰는 열쇠, 나머지는 열기만 하는 열쇠. */
function dataKeys(): DataKey[] {
  const keys = [process.env.PORTFOLIO_DATA_KEY_CURRENT, process.env.PORTFOLIO_DATA_KEY, process.env.PORTFOLIO_DATA_KEY_PREVIOUS]
    .map(readKey).filter((key): key is DataKey => !!key);
  return keys.filter((key, index) => keys.findIndex(other => other.id === key.id) === index);
}

/** 저장에 쓸 열쇠가 설정돼 있는지. 없으면 저장하지 않는다(평문으로 되돌아가지 않는다). */
export function portfolioSealConfigured(): boolean {
  assertServer();
  try { return dataKeys().length > 0; } catch { return false; }
}

export interface SealedPortfolio {
  stocks: unknown;
  daily_snapshots: unknown;
  portfolio_history: unknown;
}

const b64 = (buffer: Buffer) => buffer.toString('base64url');

export function sealPortfolio(userId: string, data: SealedPortfolio): string {
  assertServer();
  const [current] = dataKeys();
  if (!current) throw new Error('portfolio_seal_key_missing');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', current.key, iv);
  cipher.setAAD(Buffer.from(`user_portfolios:${userId}`));
  const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return [FORMAT, current.id, b64(iv), b64(cipher.getAuthTag()), b64(body)].join('.');
}

export function openPortfolio(userId: string, sealed: string): SealedPortfolio {
  assertServer();
  const [format, keyId, iv, tag, body] = sealed.split('.');
  if (format !== FORMAT || !keyId || !iv || !tag || body === undefined) throw new Error('portfolio_seal_format');
  const match = dataKeys().find(key => key.id === keyId);
  if (!match) throw new Error('portfolio_seal_key_unknown');
  const decipher = createDecipheriv('aes-256-gcm', match.key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(`user_portfolios:${userId}`));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const text = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  return JSON.parse(text) as SealedPortfolio;
}

/** 지금 열쇠가 아닌 열쇠로 잠긴 기록(교체 대상)인지. */
export function sealedWithPreviousKey(sealed: string): boolean {
  const [, keyId] = sealed.split('.');
  const [current] = dataKeys();
  return !!current && keyId !== current.id;
}

/** DB의 stocks 칸에 남길 종목 목록: 종목 코드·이름·통화만. 수량·평단가·목표·메모·증권사는 암호문에만 있다. */
export function publicStocks(stocks: unknown): PortfolioStocks {
  const source = (stocks && typeof stocks === 'object' ? stocks : {}) as Record<string, unknown>;
  const pick = (items: unknown): StockItem[] => (Array.isArray(items) ? items : [])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && typeof (item as { symbol?: unknown }).symbol === 'string')
    .map(item => ({
      symbol: item.symbol as string,
      ...(typeof item.name === 'string' ? { name: item.name } : {}),
      ...(item.currency === 'KRW' || item.currency === 'USD' ? { currency: item.currency } : {}),
    }) as StockItem);
  return { investing: pick(source.investing), watching: pick(source.watching), sold: pick(source.sold) };
}

/**
 * DB 행에서 실제 투자 기록을 꺼낸다. 암호문이 있으면 열고, 아직 옮기지 않은 행은 기존 평문 칸을 쓴다.
 * 알림·브리핑 같은 서버 작업과 /api/portfolio가 함께 쓴다.
 */
export function portfolioFromRow(row: { user_id?: string; stocks?: unknown; daily_snapshots?: unknown; portfolio_history?: unknown; sealed_data?: string | null }, userId = row.user_id): SealedPortfolio {
  if (row.sealed_data) {
    if (!userId) throw new Error('portfolio_seal_user_missing');
    return openPortfolio(userId, row.sealed_data);
  }
  return { stocks: row.stocks ?? {}, daily_snapshots: row.daily_snapshots ?? [], portfolio_history: row.portfolio_history ?? [] };
}

/**
 * 알림·브리핑 서버 작업용: 여러 행을 한꺼번에 연다. 열지 못한 행은 빼고 사용자 id를 따로 돌려준다
 * (그 사람에게 잘못된 숫자를 보내지 않고, 작업 결과에 실패로 남긴다).
 */
export function openPortfolioRows<T extends { user_id: string; stocks?: unknown; daily_snapshots?: unknown; portfolio_history?: unknown; sealed_data?: string | null }>(rows: T[]) {
  const opened: (T & SealedPortfolio)[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    try { opened.push({ ...row, ...portfolioFromRow(row) }); } catch { failed.push(row.user_id); }
  }
  return { rows: opened, failed };
}

type SealDb = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any -- Supabase 체인 타입을 최소로만 쓴다
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
/**
 * 아직 평문으로 남은 행을 암호문으로 옮긴다(매주 일요일 04시 KST에 cleanup-pii가 부른다). updated_at이 그대로일 때만 바꿔
 * 같은 시각에 사용자가 저장한 내용을 덮어쓰지 않는다. 열쇠가 없으면 아무것도 하지 않는다.
 */
export async function sealPendingPortfolios(db: SealDb, limit = 200): Promise<{ sealed: number; resealed: number; skipped: number; errors: string[] }> {
  const result = { sealed: 0, resealed: 0, skipped: 0, errors: [] as string[] };
  if (!portfolioSealConfigured()) { result.errors.push('PORTFOLIO_DATA_KEY missing'); return result; }
  const { data, error } = await db.from('user_portfolios')
    .select('user_id, stocks, daily_snapshots, portfolio_history, updated_at')
    .is('sealed_data', null).limit(limit);
  if (error) { result.errors.push(error.message); return result; }
  for (const row of (data ?? []) as { user_id: string; stocks: unknown; daily_snapshots: unknown; portfolio_history: unknown; updated_at: string }[]) {
    const sealed = sealPortfolio(row.user_id, { stocks: row.stocks ?? {}, daily_snapshots: row.daily_snapshots ?? [], portfolio_history: row.portfolio_history ?? [] });
    const saved = await db.rpc('save_user_portfolio_sealed', { p_user_id: row.user_id, p_stocks: publicStocks(row.stocks), p_sealed_data: sealed, p_expected_updated_at: row.updated_at });
    const status = (Array.isArray(saved.data) ? saved.data[0] : saved.data) as { save_status?: string } | null;
    if (saved.error) result.errors.push(saved.error.message);
    else if (status?.save_status === 'ok') result.sealed += 1;
    else result.skipped += 1; // 그 사이 사용자가 저장함 — 그 저장이 이미 암호문으로 들어갔다
  }
  // 열쇠를 바꾼 뒤: 예전 열쇠로 잠긴 행을 지금 열쇠로 다시 잠근다. 열지 못한 행은 건드리지 않고 오류로 남긴다.
  const [current] = dataKeys();
  const old = await db.from('user_portfolios')
    .select('user_id, sealed_data, updated_at')
    .not('sealed_data', 'is', null).not('sealed_data', 'like', `${FORMAT}.${current.id}.%`).limit(limit);
  if (old.error) { result.errors.push(old.error.message); return result; }
  for (const row of (old.data ?? []) as { user_id: string; sealed_data: string; updated_at: string }[]) {
    try {
      const data = openPortfolio(row.user_id, row.sealed_data);
      const saved = await db.rpc('save_user_portfolio_sealed', { p_user_id: row.user_id, p_stocks: publicStocks(data.stocks), p_sealed_data: sealPortfolio(row.user_id, data), p_expected_updated_at: row.updated_at });
      const status = (Array.isArray(saved.data) ? saved.data[0] : saved.data) as { save_status?: string } | null;
      if (saved.error) result.errors.push(saved.error.message);
      else if (status?.save_status === 'ok') result.resealed += 1;
      else result.skipped += 1;
    } catch (error) {
      result.errors.push(error instanceof Error ? error.message : 'portfolio_reseal_failed');
    }
  }
  return result;
}
