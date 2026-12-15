/**
 * 계정 확인이 멈췄을 때 오류 화면 대신 페이지를 한 번만 새로 연다(2026-12-15 사용자 결정).
 * 12/15 로그인 직후 동의 확인이 18초 넘게 멈췄다가 다시 시도하자 바로 됐다. 같은 탭·같은 계정에서는 10분에 한 번만
 * 새로 열어, 진짜 장애일 때 새로고침이 반복되지 않게 한다. 저장소를 쓸 수 없으면 새로 열지 않는다(반복 방지 우선).
 */
const KEY = 'joobi_stall_reload';
export const STALL_RELOAD_WINDOW_MS = 10 * 60_000;

export function claimStallReload(userId: string, storage: Pick<Storage, 'getItem' | 'setItem'>, now = Date.now()): boolean {
  try {
    const previous = JSON.parse(storage.getItem(KEY) ?? 'null') as { userId?: unknown; at?: unknown } | null;
    if (previous && previous.userId === userId && typeof previous.at === 'number'
      && now - previous.at >= 0 && now - previous.at < STALL_RELOAD_WINDOW_MS) return false;
    storage.setItem(KEY, JSON.stringify({ userId, at: now }));
    return storage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
