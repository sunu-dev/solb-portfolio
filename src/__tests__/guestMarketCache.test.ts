import { describe, expect, it, vi } from 'vitest';
import { clearUserStorage, USER_STORAGE_KEYS } from '@/lib/userStorage';

// 2026-12-14: 비로그인 방문자는 화면을 열 때마다 저장소를 정리하는데, 지수 캐시까지 지워져
// 재방문해도 지수 숫자가 서버 응답을 기다렸다(운영 측정: 캐시가 있어도 숫자 0.36~0.51초, 응답을 3초 늦추면 3.9초).
describe('비로그인 재방문 지수 캐시', () => {
  it('저장소 정리 뒤에도 시장 지수 캐시는 남고, 종목 시세 캐시는 지운다', () => {
    const store = new Map<string, string>([['solb_macro_cache', '{"data":{},"ts":1}'], ['solb_quote_cache', '{"data":{},"ts":1}']]);
    vi.stubGlobal('localStorage', {
      get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
    });
    clearUserStorage({ preserveGuestDiscovery: true });
    expect(store.has('solb_macro_cache')).toBe(true);
    expect(store.has('solb_quote_cache')).toBe(false);
    expect(USER_STORAGE_KEYS).not.toContain('solb_macro_cache');
    vi.unstubAllGlobals();
  });
});
