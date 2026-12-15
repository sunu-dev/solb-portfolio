import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from '@supabase/supabase-js';

// 2026-12-15: 이미 입장 확인을 통과한 브라우저는 재방문 때 확인을 기다리지 않고 홈부터 보여 준다.
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn() }, from: vi.fn() } }));
import { ACCESS_MEMORY_KEY, ACCESS_MEMORY_MAX_AGE_MS, forgetAccess, hasRememberedAccess, rememberAccessPart } from '@/lib/accessMemory';
import { USER_STORAGE_KEYS } from '@/lib/userStorage';
import AccountEntryGate from '@/components/auth/AccountEntryGate';

const memory = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
};

afterEach(() => vi.unstubAllGlobals());

describe('입장 확인 통과 기억', () => {
  it('초대와 이용 동의를 둘 다 통과해야 기억으로 인정한다', () => {
    const storage = memory();
    rememberAccessPart('u1', 'invite', storage, 1_000);
    expect(hasRememberedAccess('u1', storage, 2_000)).toBe(false);
    rememberAccessPart('u1', 'consent', storage, 1_500);
    expect(hasRememberedAccess('u1', storage, 2_000)).toBe(true);
  });

  it('다른 계정·30일 경과·약관 버전 변경·지운 뒤에는 인정하지 않는다', () => {
    const storage = memory();
    rememberAccessPart('u1', 'invite', storage, 1_000);
    rememberAccessPart('u1', 'consent', storage, 1_000);
    expect(hasRememberedAccess('u2', storage, 2_000)).toBe(false);
    expect(hasRememberedAccess('u1', storage, 1_000 + ACCESS_MEMORY_MAX_AGE_MS)).toBe(false);
    const saved = JSON.parse(storage.getItem(ACCESS_MEMORY_KEY)!);
    storage.setItem(ACCESS_MEMORY_KEY, JSON.stringify({ ...saved, versions: 'old|old|old' }));
    expect(hasRememberedAccess('u1', storage, 2_000)).toBe(false);
    rememberAccessPart('u1', 'invite', storage, 3_000); // 옛 버전 기록 위에 쌓지 않고 새로 시작
    expect(hasRememberedAccess('u1', storage, 3_000)).toBe(false);
    rememberAccessPart('u1', 'consent', storage, 3_000);
    forgetAccess(storage);
    expect(hasRememberedAccess('u1', storage, 3_000)).toBe(false);
  });

  it('다른 계정의 통과 기록에 이어 붙이지 않는다', () => {
    const storage = memory();
    rememberAccessPart('u1', 'invite', storage, 1_000);
    rememberAccessPart('u2', 'consent', storage, 1_000);
    expect(hasRememberedAccess('u2', storage, 1_000)).toBe(false);
  });

  it('망가진 기록이나 쓸 수 없는 저장소는 기억 없음으로 본다', () => {
    const storage = memory();
    storage.setItem(ACCESS_MEMORY_KEY, '{broken');
    expect(hasRememberedAccess('u1', storage, 1_000)).toBe(false);
    expect(hasRememberedAccess('u1', null, 1_000)).toBe(false);
  });

  it('로그아웃·계정 전환 때 지우는 키 목록에 들어 있다', () => {
    expect(USER_STORAGE_KEYS).toContain(ACCESS_MEMORY_KEY);
  });
});

describe('재방문 첫 화면', () => {
  const user = { id: 'u1' } as User;
  const render = () => renderToStaticMarkup(createElement(AccountEntryGate, {
    user, onSignOut: () => {}, onSwitchAccount: () => {}, children: createElement('main', null, '홈 화면'),
  }));

  it('통과 기억이 있으면 확인 응답 전에 홈을 그린다', () => {
    const storage = memory();
    rememberAccessPart('u1', 'invite', storage);
    rememberAccessPart('u1', 'consent', storage);
    vi.stubGlobal('window', { localStorage: storage });
    expect(render()).toContain('홈 화면');
  });

  it('기억이 없으면(첫 로그인) 예전처럼 확인 화면을 먼저 보여 준다', () => {
    vi.stubGlobal('window', { localStorage: memory() });
    const html = render();
    expect(html).not.toContain('홈 화면');
    expect(html).toContain('이용 동의 내역을 확인하고 있어요');
  });
});
