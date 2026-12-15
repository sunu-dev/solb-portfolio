/**
 * 시작 단계가 느리거나 실패한 위치를 남긴다(2026-12-15: 로그인 직후 '이용 동의를 확인하지 못했어요'가 18초 뒤 떴는데,
 * 그 사이 서버 기록이 없어 브라우저의 어느 단계에서 멈췄는지 알 수 없었다).
 * 계정 정보와 전체 주소는 보내지 않는다. 로그인 직후 주소에는 일회용 로그인 코드가 붙을 수 있어 경로만 남긴다.
 */
export function reportStartupStall(step: string, metadata: Record<string, string | number | boolean | null>) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key || typeof window === 'undefined') return;
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
    void fetch(`${url}/rest/v1/error_logs`, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=minimal' },
      body: JSON.stringify({
        source: 'startup-stall', message: step,
        metadata: { ...metadata, online: navigator.onLine, visibility: document.visibilityState, network: connection?.effectiveType ?? null },
        user_agent: navigator.userAgent.slice(0, 300), url: window.location.pathname,
      }),
    }).catch(() => {});
  } catch { /* 진단 기록은 접속을 막지 않는다 */ }
}
