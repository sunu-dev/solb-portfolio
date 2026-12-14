/**
 * 재방문 첫 그림에 지난 홈 화면 사본을 바로 그린다 (2026-12-14, 사용자 결정: 재방문 0.1초).
 * 중급 휴대폰 재방문에서 실제 홈은 스크립트 실행·배치 계산 때문에 0.24~0.26초에 떴다. 사본은 layout의 첫 스크립트가
 * 첫 그림 전에 그리고, 실제 홈이 그려지면 HomeContent가 지운다. 사본이 보이는 동안은 누를 수 없다(inert).
 *
 * 비로그인 방문자만 쓴다. 로그인 이용자의 홈에는 보유 종목·평가 금액이 있어 브라우저에 평문 사본을 하나 더 남기지 않는다.
 * 사본은 같은 배포(build)에서만 쓴다. 배포가 바뀌면 화면 스타일 이름이 달라져 깨진 화면이 보일 수 있다.
 */
export const HOME_SNAPSHOT_KEY = 'joobi_home_snapshot_v1';
export const HOME_SNAPSHOT_ID = 'joobi-home-snapshot';
export const HOME_SNAPSHOT_MAX_AGE = 3 * 24 * 3600 * 1000;
export const HOME_SNAPSHOT_MAX_CHARS = 400_000;
export type HomeSnapshot = { html: string; build: string; ts: number };

export const currentBuild = () => typeof document === 'undefined' ? '' : document.querySelector('meta[name="joobi-build"]')?.getAttribute('content') ?? '';

/** 첫 스크립트와 같은 규칙: 같은 배포·3일 안·비로그인일 때만 쓴다. */
export function usableSnapshot(raw: string | null, build: string, member: boolean, now: number): HomeSnapshot | null {
  if (!raw || !build || member) return null;
  try {
    const snapshot = JSON.parse(raw) as HomeSnapshot;
    if (snapshot.build !== build || !(now - snapshot.ts < HOME_SNAPSHOT_MAX_AGE) || typeof snapshot.html !== 'string' || snapshot.html.length > HOME_SNAPSHOT_MAX_CHARS) return null;
    return snapshot;
  } catch { return null; }
}

/** 지금 보이는 홈을 저장한다. 다른 탭·종목 상세·대화창이 열려 있으면 저장하지 않는다. */
export function saveHomeSnapshot(root: HTMLElement | null, storage: Storage, now = Date.now()) {
  const build = currentBuild();
  if (!root || !build || document.querySelector('[role="dialog"]')) return;
  const html = root.outerHTML;
  if (html.length > HOME_SNAPSHOT_MAX_CHARS) return;
  try { storage.setItem(HOME_SNAPSHOT_KEY, JSON.stringify({ html, build, ts: now } satisfies HomeSnapshot)); } catch { /* 저장 공간 부족·사생활 모드 */ }
}

/** 자리(layout이 그린 빈 div)는 React가 관리하므로 지우지 않고 비우고 숨긴다. */
export function removeHomeSnapshot() {
  if (typeof document === 'undefined') return;
  const layer = document.getElementById(HOME_SNAPSHOT_ID);
  if (!layer || layer.hidden) return;
  layer.innerHTML = ''; layer.removeAttribute('style'); layer.hidden = true;
}

/**
 * layout의 첫 스크립트(첫 그림 전). usableSnapshot과 같은 규칙을 ES5로 다시 쓴다. 4초가 지나면 스스로 지운다.
 * 로그인 기록은 theme-init이 붙인 data-auth-hint로 판단한다(이 스크립트는 그 뒤에 실행된다).
 */
export const HOME_SNAPSHOT_SCRIPT = `
try {
  var build = (document.querySelector('meta[name="joobi-build"]') || {}).content;
  var raw = location.pathname === '/' && !location.search && document.documentElement.getAttribute('data-auth-hint') !== 'member' ? localStorage.getItem('${HOME_SNAPSHOT_KEY}') : null;
  var snap = raw && JSON.parse(raw);
  if (snap && build && snap.build === build && Date.now() - snap.ts < ${HOME_SNAPSHOT_MAX_AGE} && typeof snap.html === 'string' && snap.html.length <= ${HOME_SNAPSHOT_MAX_CHARS}) {
    // layout이 미리 그려 둔 빈 자리(React가 내용을 비교하지 않는 div)에 채운다. 새 요소를 끼우면 화면 맞추기(수화)가 어긋난다.
    var layer = document.getElementById('${HOME_SNAPSHOT_ID}');
    if (layer) {
      layer.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;pointer-events:none;background:var(--bg,#fff)';
      layer.innerHTML = snap.html;
      layer.hidden = false;
      setTimeout(function () { if (!layer.hidden) { layer.innerHTML = ''; layer.removeAttribute('style'); layer.hidden = true; } }, 4000);
    }
  }
} catch (e) {}
`;
