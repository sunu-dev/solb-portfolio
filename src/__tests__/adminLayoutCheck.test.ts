import { afterEach, describe, expect, it, vi } from 'vitest';

// 2026-12-17: 관리자 확인이 한 번 실패하면 바로 '인증 상태를 확인하지 못했어요'가 떴다. 이제 두 번 더 다시 묻는다.
import { readAdminState } from '@/lib/adminCheck';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('관리자 확인', () => {
  it('서버 오류·네트워크 실패는 두 번까지 다시 묻고, 성공하면 그 결과를 쓴다', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(ok({ isAdmin: true, mfaRequired: false }));
    vi.stubGlobal('fetch', fetchMock);
    const result = readAdminState('t', new AbortController().signal);
    await vi.runAllTimersAsync();
    expect(await result).toBe('ready');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('세 번 모두 실패하면 오류 화면으로 간다', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = readAdminState('t', new AbortController().signal);
    await vi.runAllTimersAsync();
    expect(await result).toBe('error');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('권한 없음·2단계 인증 필요는 다시 묻지 않는다', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(ok({ isAdmin: true, mfaRequired: true }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await readAdminState('t', new AbortController().signal)).toBe('denied');
    expect(await readAdminState('t', new AbortController().signal)).toBe('mfa');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
