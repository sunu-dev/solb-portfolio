/** 관리자 화면 진입 확인(/api/me/admin). layout.tsx에서 쓴다. */
// 2026-12-17: Supabase가 막 살아난 직후 관리자 확인이 8초 안에 끝나지 않아 '인증 상태를 확인하지 못했어요'만 떴다
// (같은 시각 /api/me/access 5.7초). 한 번의 확인에 15초를 주고, 실패하면 화면을 바꾸기 전에 두 번 더 자동으로 다시 묻는다.
const CHECK_TIMEOUT_MS = 15_000;
const RETRY_DELAYS_MS = [1_500, 4_000];

export type AdminCheckState = 'ready' | 'mfa' | 'denied' | 'error';

export async function readAdminState(token: string, signal: AbortSignal): Promise<AdminCheckState> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch('/api/me/admin', {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]),
      });
      // 401·403은 다시 물어도 같은 답이다. 서버 오류(5xx)와 시간 초과만 다시 묻는다.
      if (response.status === 401 || response.status === 403) return 'denied';
      if (!response.ok) throw new Error(`status_${response.status}`);
      const data = await response.json() as { isAdmin?: boolean; mfaRequired?: boolean };
      return !data.isAdmin ? 'denied' : data.mfaRequired === false ? 'ready' : 'mfa';
    } catch {
      if (signal.aborted || attempt >= RETRY_DELAYS_MS.length) return 'error';
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      if (signal.aborted) return 'error';
    }
  }
}
