import { NextResponse, type NextRequest } from 'next/server';
import { getServiceClient } from '@/lib/supabaseServer';
import { withAbortDeadline } from '@/lib/withAbortDeadline';
import { getClientIp, recordApiCall } from '@/lib/rateLimiter';

/**
 * 관리자 신원 SSOT — **서버 전용**.
 *
 * 왜 필요한가: 2026-08-18 감사에서 `ADMIN_EMAILS`/`ADMIN_IDS`가 **15개 파일에 리터럴로 복제**돼 있었다.
 *  1. 관리자를 추가·회수하려면 15곳을 고쳐야 하고, 한 곳만 놓치면 권한이 남거나 빠진다.
 *     실제로 `src/app/page.tsx`는 이메일을 안 보고 ID만 검사하는 변종이었다.
 *  2. 그중 3곳이 클라이언트 컴포넌트(`page.tsx`·`admin/page.tsx`·`admin/chok-debug/page.tsx`)라
 *     **파운더 이메일 2개와 UUID가 빌드 산출물 청크에 그대로 실려** 모든 방문자에게 노출됐다.
 *
 * 그래서 목록은 이 파일에만 두고, 클라이언트는 값을 알 필요 없이 `/api/me/admin`으로 **결과(boolean)만** 받는다.
 *
 * 운영 팁: 값은 환경변수로 덮어쓸 수 있다(`ADMIN_EMAILS`·`ADMIN_IDS`, 쉼표 구분).
 * 관리자 교체 시 재배포 없이 Vercel 환경변수만 바꾸면 된다. 미설정이면 아래 기본값을 쓴다.
 */

const DEFAULT_ADMIN_EMAILS = ['soonooya@gmail.com', 'sunu.develop@gmail.com'];
const DEFAULT_ADMIN_IDS = ['8d5fc5d7-978c-4365-a647-af90c237222b'];

/**
 * 파운더 — 관리자와 **다른 개념**이다. 초대코드 사용 횟수 무제한 같은 특례에만 쓴다.
 * 목록이 흩어지는 걸 막기 위해 같은 파일에 두되, 판정 함수는 분리한다.
 */
const DEFAULT_FOUNDER_EMAILS = ['sunu.develop@gmail.com'];

function parseList(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  const parsed = raw.split(',').map(v => v.trim()).filter(Boolean);
  return parsed.length > 0 ? parsed : fallback;
}

function adminEmails(): string[] {
  return parseList(process.env.ADMIN_EMAILS, DEFAULT_ADMIN_EMAILS).map(e => e.toLowerCase());
}

function adminIds(): string[] {
  return parseList(process.env.ADMIN_IDS, DEFAULT_ADMIN_IDS);
}

export interface AdminIdentity {
  id: string;
  email?: string | null;
}

/** 신원이 관리자 허용목록에 있는지. 이메일 비교는 대소문자 무시. */
export function isAdminIdentity(user: AdminIdentity | null | undefined): boolean {
  if (!user) return false;
  const email = (user.email || '').toLowerCase();
  return adminEmails().includes(email) || adminIds().includes(user.id);
}

export interface ResolvedUser {
  aal?: 'aal1' | 'aal2';
  id: string;
  email: string | null;
}

/**
 * 신원 확인 결과 — **세 상태를 구분**한다.
 *
 * 예전에는 `ResolvedUser | null` 하나로 뭉갰다. 그래서 서비스키가 없을 때
 * '토큰 무효'와 구분되지 않아 **정상 로그인한 관리자에게 401 '로그인이 필요해요'** 가 나갔다.
 * 운영자가 보는 증상은 "전부 로그아웃된 것 같다"인데 실제 원인은 env 미설정 —
 * 가장 오래 헤매는 오진 조합이라 상태를 분리한다.
 */
export type ResolveOutcome =
  /** 토큰이 유효하고 사용자를 특정했다 */
  | { status: 'ok'; user: ResolvedUser }
  /** 토큰이 없거나 무효하다 — 정상적인 비로그인 */
  | { status: 'anonymous' }
  /** 설정 누락·공급자 오류·시간 초과 — 로그아웃이나 잘못된 토큰과 구분한다. */
  | { status: 'unavailable' };

/**
 * Bearer 토큰으로 요청자 신원을 확인한다.
 *
 * 검증이 지연되면 5초 안에 요청을 취소한다. 인증 실패만 anonymous로 처리하고,
 * 공급자 오류·네트워크 실패는 unavailable로 반환해 로그인 해제로 오인하지 않는다.
 */
export async function resolveUserOutcome(req: NextRequest): Promise<ResolveOutcome> {
  const supabase = getServiceClient();
  if (!supabase) {
    console.error('[adminAuth] Supabase service client 사용 불가 — SUPABASE_SERVICE_ROLE_KEY 확인 필요');
    return { status: 'unavailable' };
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ') || !authHeader.slice(7).trim()) return { status: 'anonymous' };

  try {
    return await withAbortDeadline<ResolveOutcome>(async signal => {
      const client = getServiceClient(signal);
      if (!client) return { status: 'unavailable' };
      const { data: { user }, error } = await client.auth.getUser(authHeader.slice(7));
      if (error) return classifyAuthFailure(error);
      // Only read claims AFTER Auth has validated this exact bearer token.
      let aal: ResolvedUser['aal'];
      if (user) {
        try {
          const payload = JSON.parse(Buffer.from(authHeader.slice(7).split('.')[1], 'base64url').toString());
          if (payload.sub === user.id && payload.aal === 'aal2') aal = 'aal2';
        } catch { /* Missing/malformed assurance fails closed. */ }
      }
      return user ? { status: 'ok', user: { id: user.id, email: user.email ?? null, ...(aal ? { aal } : {}) } }
        : { status: 'anonymous' };
    }, 5000, req.signal);
  } catch (error) {
    return classifyAuthFailure(error);
  }
}

function classifyAuthFailure(error: unknown): ResolveOutcome {
  const value = error && typeof error === 'object'
    ? error as { status?: number; code?: string; name?: string } : {};
  if (value.status === 401 || value.status === 403 || value.name === 'AuthSessionMissingError'
    || ['bad_jwt', 'session_not_found', 'session_expired', 'user_not_found'].includes(value.code ?? '')) {
    return { status: 'anonymous' };
  }
  return { status: 'unavailable' };
}

/**
 * 신원만 필요할 때 쓰는 축약형 — 설정 오류와 비로그인을 구분하지 않는다.
 * **설정 오류를 사용자 오류로 오분류하면 안 되는 게이트에서는 `resolveUserOutcome`을 쓸 것.**
 */
export async function resolveUser(req: NextRequest): Promise<ResolvedUser | null> {
  const outcome = await resolveUserOutcome(req);
  return outcome.status === 'ok' ? outcome.user : null;
}

/**
 * 핸들러가 여러 개라 `defineRoute`로 감싸기 부담스러운 라우트용 가드.
 *
 * `defineRoute({ auth: 'admin' })`와 **같은 판정**을 쓰되, early-return 스타일을 유지한다:
 *
 * ```ts
 * const auth = await requireAdmin(req);
 * if (!auth.ok) return auth.res;
 * // auth.userId 사용 가능
 * ```
 *
 * 새 라우트는 `defineRoute`를 우선 쓰고, 이 헬퍼는 기존 다중 핸들러 라우트 이관용으로 둔다.
 */
export async function requireAdmin(
  req: NextRequest,
): Promise<{ ok: true; userId: string; email: string | null } | { ok: false; res: NextResponse }> {
  const outcome = await resolveUserOutcome(req);
  if (outcome.status === 'unavailable') {
    // 설정 오류를 401로 내보내면 "로그인이 안 된다"는 오진을 유발한다.
    return { ok: false, res: NextResponse.json(
      { error: 'storage unavailable', code: 'storage_unavailable' }, { status: 503 }) };
  }
  const user = outcome.status === 'ok' ? outcome.user : null;
  if (!user) {
    return { ok: false, res: NextResponse.json({ error: 'unauthorized', code: 'unauthorized' }, { status: 401 }) };
  }
  if (!isAdminIdentity(user)) {
    return { ok: false, res: NextResponse.json({ error: 'forbidden', code: 'forbidden' }, { status: 403 }) };
  }
  if (user.aal !== 'aal2') {
    return { ok: false, res: NextResponse.json({ error: '관리자 2단계 인증이 필요해요.', code: 'mfa_required' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } }) };
  }
  // 개인정보 안전성 확보조치(관리자 접속 기록): defineRoute 관리자 경로처럼 누가·언제·어느 기능에 접근했는지 api_calls에 남긴다.
  // 예전에는 이 헬퍼를 쓰는 관리자 경로(ai-audit·listings)만 기록이 빠졌다(2026-12-14).
  await recordApiCall({ endpoint: req.nextUrl.pathname, userKey: user.id, userId: user.id, ip: getClientIp(req), status: 200, latencyMs: 0, errorCode: 'admin_access' });
  return { ok: true, userId: user.id, email: user.email };
}

/** 파운더 특례 판정 (초대코드 무제한 등). 관리자 권한과 혼동하지 말 것. */
export function isFounderEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = parseList(process.env.FOUNDER_EMAILS, DEFAULT_FOUNDER_EMAILS).map(e => e.toLowerCase());
  return list.includes(email.toLowerCase());
}
