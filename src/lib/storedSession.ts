import type { User } from '@supabase/supabase-js';

/**
 * 로그인 정보(접근 토큰)는 1시간이면 만료돼, 1시간 넘게 지나 다시 오면 Supabase에 새 토큰을 받아야 화면이 열렸다.
 * 2026-12-15 Supabase 무료 서버에서는 이 왕복이 수 초까지 걸렸다. 그동안 이 브라우저에 저장된 로그인 기록의
 * 계정으로 화면을 먼저 그린다(홈만, useAuth의 provisional). 토큰 갱신이 실패하면 기존 로그아웃 처리로 넘어간다.
 *
 * 저장 위치는 supabase-js 기본값(sb-<프로젝트>-auth-token)이다. 형식이 맞지 않으면 기다리는 예전 방식으로 돌아간다.
 */
export function storedSessionKey(supabaseUrl: string | undefined): string | null {
  try { return supabaseUrl ? `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token` : null; }
  catch { return null; }
}

export function readStoredSessionUser(storage: Pick<Storage, 'getItem'> | null, key: string | null): User | null {
  if (!storage || !key) return null;
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null') as { refresh_token?: unknown; user?: { id?: unknown } } | null;
    const user = value?.user;
    if (typeof value?.refresh_token !== 'string' || !value.refresh_token) return null;
    if (!user || typeof user.id !== 'string' || !user.id) return null;
    return user as User;
  } catch {
    return null;
  }
}
