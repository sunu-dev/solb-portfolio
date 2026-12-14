/**
 * 사용자 별 로컬 데이터 정리 헬퍼.
 *
 * 정합성 결함 C2-data 대응:
 * 계정 전환(A 로그인 → B 로그인) 시 A의 localStorage 데이터가 잔존해
 * usePortfolioSync 디바운스 effect가 빈 데이터로 B의 DB를 덮어쓰는 위험.
 *
 * 모든 SOLB 사용자별 키를 한 곳에서 관리. 신규 키 추가 시 USER_STORAGE_KEYS에 등록.
 */

/** 사용자별 데이터를 담는 모든 localStorage 키 (계정 전환/로그아웃 시 정리 대상) */
export const USER_STORAGE_KEYS = [
  'solb-portfolio-storage', // Zustand persist (stocks, dailySnapshots, investorType, customEvents)
  'solb_quote_cache',
  // solb_macro_cache(지수·환율 같은 시장 숫자)는 사용자 데이터가 아니라 여기서 뺐다. 비로그인 방문자는 화면을 열 때마다
  // 저장소를 정리하는데, 이 캐시까지 지워져 재방문해도 지수 숫자가 서버 응답(0.4~1초)을 기다렸다(2026-12-14 측정).
  'joobi_home_snapshot_v1', // 비로그인 재방문 홈 사본(homeSnapshot.ts) — 계정 전환·로그아웃 시 함께 지운다
  'solb_streak',
  'solb_onboarded',
  'solb_ai_usage',
  'solb_briefing_seen',
  'solb_briefing_login_v1',
  'solb_recent_searches',
  // 알림 학습/스누즈 (사용자별)
  'solb_alert_snoozes',
  'solb_alert_prefs',
  'solb_alert_dismissals',
  // 챕터/투어 (사용자별 진행 상태)
  'solb_chapter_archive',
  'solb_chapter_keyword_prompted',
  'solb_tour_done',
  'solb_tour_pending',
  'solb_tour_chapters_done',
  'solb_feat_used',
  'solb_market_guide_v1', // 이해 확인과 내 말 정리 — 이 브라우저에만 저장
  'solb_checklist_dismissed',
  'solb_checklist_done_logged',
  // PRO 수요 검증 활동/숨김 — 계정 간 섞이면 적격·전환 지표가 오염됨
  'solb_pro_demand_activity_v1',
  'solb_pro_demand_dismissed_v1',
  // 초대 캐시 (사용자별)
  'solb_invite_cache',
] as const;

/**
 * 사용자별 동적 키 prefix (런타임 생성, 사용자/챕터/날짜별로 키 이름이 달라짐)
 * 예: `solb_chapter_keyword_2026-W20` 같은 주차/사용자별 키
 */
export const USER_STORAGE_KEY_PREFIXES = [
  'solb_chapter_keyword_',
  'joobi_discovery_v1:',
  'joobi_dictionary_v1:',
  'solb_portfolio_sync_outbox_v1:',
] as const;

/** 모든 사용자 데이터 키 정리 */
export function clearUserStorage(options: { preservePendingConsent?: boolean; preserveGuestDiscovery?: boolean } = {}): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('solb-user-storage-clearing'));
  }
  // 1. 고정 키 정리
  for (const key of USER_STORAGE_KEYS) {
    if (options.preserveGuestDiscovery && key === 'solb_recent_searches') continue;
    // A visitor's own "화면 둘러보기 다시 시작" request survives the routine anonymous startup reset, which
    // runs on every load and on in-app navigation back home; it used to be wiped before the tour could read
    // it (2026-12-08). Sign-out and account switching still clear it.
    if (options.preserveGuestDiscovery && key === 'solb_tour_pending') continue;
    try { localStorage.removeItem(key); } catch { /* quota / privacy mode 등 */ }
  }
  // 2. prefix 매칭 동적 키 정리
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      // A routine anonymous startup retains guest reading history and the guest dictionary.
      // Sign-out/account switching never passes this option and still clears every identity.
      if (options.preserveGuestDiscovery && (key === 'joobi_discovery_v1:guest' || key === 'joobi_dictionary_v1:guest')) continue;
      if (USER_STORAGE_KEY_PREFIXES.some(p => key.startsWith(p))) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
  } catch { /* localStorage 자체가 차단된 환경 등 */ }
  // 3. sessionStorage의 사용자별 키 (consent 흐름 중간 상태)
  try {
    if (!options.preservePendingConsent) sessionStorage.removeItem('solb_consent_pending');
    const sessionKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('solb_pro_demand_exposed_v1')) sessionKeys.push(key);
    }
    for (const key of sessionKeys) sessionStorage.removeItem(key);
  } catch { /* ignore */ }

  // 4. 사용자별 candle 캐시 — 동적 키 (candle_AAPL, candle_TSLA 등)
  try {
    const candleKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('candle_')) candleKeys.push(key);
    }
    for (const key of candleKeys) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}
