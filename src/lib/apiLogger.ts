import { supabase } from './supabase';

/** 브라우저에서는 VERCEL_ENV를 읽을 수 없어 주소로 가른다. 로컬에서 연 화면의 기록은 운영 api_logs에 쓰지 않는다
 * (서버 쪽 기준은 telemetryWrites.ts). */
export function isLocalBrowserHost(hostname: string | undefined = typeof window === 'undefined' ? undefined : window.location.hostname): boolean {
  if (!hostname) return false;
  return hostname === 'localhost' || hostname === '0.0.0.0' || hostname === '[::1]' || hostname === '::1'
    || /^127\./.test(hostname) || /^(?:10|192\.168)\./.test(hostname) || hostname.endsWith('.local');
}

// knownUserId: 호출부가 이미 세션을 확인했으면 전달 → getSession 재조회 생략(만료 경계 레이스 제거, logTourEvent 등).
export async function logApiCall(action: string, symbol?: string, metadata?: Record<string, unknown>, knownUserId?: string) {
  if (isLocalBrowserHost()) return;
  try {
    let userId = knownUserId;
    if (!userId) {
      const { data: { session } } = await supabase.auth.getSession();
      userId = session?.user?.id;
    }
    if (!userId) return; // only log for logged-in users

    await supabase.from('api_logs').insert({
      user_id: userId,
      action,
      symbol: symbol || null,
      metadata: metadata || {},
    });
  } catch { /* silent */ }
}
