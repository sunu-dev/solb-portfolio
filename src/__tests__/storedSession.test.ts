import { describe, expect, it } from 'vitest';
import { readStoredSessionUser, storedSessionKey } from '@/lib/storedSession';

describe('저장된 로그인 기록 읽기', () => {
  const storage = (value: string | null) => ({ getItem: () => value });
  it('supabase-js 기본 저장 위치를 쓴다', () => {
    expect(storedSessionKey('https://abcd.supabase.co')).toBe('sb-abcd-auth-token');
    expect(storedSessionKey(undefined)).toBeNull();
    expect(storedSessionKey('not a url')).toBeNull();
  });
  it('갱신 토큰과 계정 id가 있을 때만 계정을 돌려준다', () => {
    expect(readStoredSessionUser(storage(JSON.stringify({ refresh_token: 'r', user: { id: 'u1' } })), 'k')?.id).toBe('u1');
    expect(readStoredSessionUser(storage(JSON.stringify({ user: { id: 'u1' } })), 'k')).toBeNull();
    expect(readStoredSessionUser(storage(JSON.stringify({ refresh_token: 'r', user: {} })), 'k')).toBeNull();
    expect(readStoredSessionUser(storage('{broken'), 'k')).toBeNull();
    expect(readStoredSessionUser(storage(null), 'k')).toBeNull();
    expect(readStoredSessionUser(null, 'k')).toBeNull();
  });
});
