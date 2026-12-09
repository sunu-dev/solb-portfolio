'use client';

const KAKAO_SDK_URL = 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js';
let loading: Promise<KakaoSdk | null> | null = null;

/**
 * Loads the Kakao JS SDK on first need and initialises it with the public JS key. It only powers the
 * "카카오톡" share buttons (share card, alert card, invite section); login uses the Supabase redirect.
 * It used to load on every page (~27KB) from the root layout (2026-12-09). Resolves null when it cannot load.
 */
export function loadKakaoSdk(): Promise<KakaoSdk | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const ready = () => {
    const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!window.Kakao || !key) return null;
    if (!window.Kakao.isInitialized()) window.Kakao.init(key);
    return window.Kakao.isInitialized() ? window.Kakao : null;
  };
  if (window.Kakao) return Promise.resolve(ready());
  loading ??= new Promise(resolve => {
    const script = document.createElement('script');
    script.src = KAKAO_SDK_URL;
    script.async = true;
    script.onload = () => resolve(ready());
    script.onerror = () => { loading = null; script.remove(); resolve(null); };
    document.head.appendChild(script);
  });
  return loading;
}
