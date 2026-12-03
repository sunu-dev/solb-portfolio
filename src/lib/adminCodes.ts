/**
 * 관리자 코드 관리 — 지금 나눠줘도 되는 코드인지 (2026-12-03, 재확인 O-12).
 *
 * '미사용 전체 복사'·묶음 복사가 사용 횟수와 활성 여부만 보고 만료된 코드까지 복사했다.
 * 받은 사람이 입력하면 apply_signup_code가 '사용할 수 없거나 만료된 코드예요.'로 거절한다.
 * 서버 판정(expires_at <= now()면 거절)과 같은 기준으로 고른다.
 */
export interface CodeAvailability {
  is_active: boolean;
  use_count: number;
  max_uses: number | null;
  expires_at?: string | null;
}

export function isCodeExpired(code: Pick<CodeAvailability, 'expires_at'>, now = Date.now()): boolean {
  if (!code.expires_at) return false;
  const at = Date.parse(code.expires_at);
  return Number.isFinite(at) && at <= now;
}

export function isCodeUsable(code: CodeAvailability, now = Date.now()): boolean {
  return code.is_active
    && (code.max_uses === null || code.use_count < code.max_uses)
    && !isCodeExpired(code, now);
}
