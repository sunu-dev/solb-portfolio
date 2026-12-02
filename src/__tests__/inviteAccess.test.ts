import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { currentInviteAccess, resolveInviteAccess } from '@/lib/inviteAccess';

function setup() {
  const session = vi.fn().mockResolvedValue({ data: { session: { user: { id: 'a' }, access_token: 'test' } }, error: null });
  // A row the browser could still read. The gate must not use it as evidence.
  const from = vi.fn(() => { throw new Error('client must not read invited_by_code directly'); });
  const client = { auth: { getSession: session }, from } as unknown as SupabaseClient;
  const request = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({ access: 'required' }));
  return { client, request, session, from };
}
const call = (s: ReturnType<typeof setup>, userId = 'a') => resolveInviteAccess(s.client, userId, s.request as unknown as typeof fetch);
afterEach(() => vi.useRealTimers());

describe('초대 확인 전 화면 진입 차단 — 서버 판정만 사용', () => {
  it('최초 조회와 계정 변경에는 기존 허용 결과를 사용하지 않는다', () => {
    expect(currentInviteAccess('a', null)).toBe('checking');
    expect(currentInviteAccess('b', { userId: 'a', status: 'allowed' })).toBe('checking');
    expect(currentInviteAccess('a', { userId: 'a', status: 'required' })).toBe('required');
  });

  it('본인 토큰으로 서버 판정을 한 번 묻고 허용 결과를 그대로 쓴다', async () => {
    const s = setup();
    s.request.mockResolvedValue(Response.json({ access: 'allowed' }));
    expect(await call(s)).toBe('allowed');
    expect(s.request).toHaveBeenCalledOnce();
    const [url, init] = s.request.mock.calls[0];
    expect(url).toBe('/api/me/access');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test');
    expect(init?.cache).toBe('no-store');
  });

  it('브라우저가 쓸 수 있는 초대 값은 읽지 않고, 서버가 미초대라 하면 초대 화면', async () => {
    const s = setup();
    expect(await call(s)).toBe('required');
    expect(s.from).not.toHaveBeenCalled();
  });

  it('서버 응답이 늦어도 중간에 허용하지 않는다', async () => {
    const s = setup();
    let finish!: (response: Response) => void;
    s.request.mockReturnValue(new Promise<Response>(resolve => { finish = resolve; }));
    const completed = vi.fn();
    const result = call(s).then(completed);
    await vi.waitFor(() => expect(s.request).toHaveBeenCalled());
    expect(completed).not.toHaveBeenCalled();
    finish(Response.json({ access: 'allowed' }));
    await result;
    expect(completed).toHaveBeenCalledWith('allowed');
  });

  it('첫 응답이 7초 걸려도 실제 판정을 기다린다', async () => {
    vi.useFakeTimers();
    const s = setup();
    s.request.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(Response.json({ access: 'allowed' })), 7000)));
    const result = call(s);
    await vi.advanceTimersByTimeAsync(7000);
    expect(await result).toBe('allowed');
    expect(s.request).toHaveBeenCalledOnce();
  });

  it('일시적 503은 새로고침 없이 한 번 다시 묻는다', async () => {
    vi.useFakeTimers();
    const s = setup();
    s.request.mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ access: 'allowed' }));
    const result = call(s);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.request).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(499);
    expect(await result).toBe('allowed');
    expect(s.request).toHaveBeenCalledTimes(2);
  });

  it('서버 확인 실패를 허용이나 미초대로 오인하지 않는다', async () => {
    const s = setup();
    s.request.mockResolvedValue(new Response('', { status: 503 }));
    vi.useFakeTimers();
    const result = call(s);
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toBe('error');
    expect(s.request).toHaveBeenCalledTimes(2);
  });

  it('인증 실패(401)는 재시도하지 않고 오류로 알린다', async () => {
    const s = setup();
    s.request.mockResolvedValue(new Response('', { status: 401 }));
    expect(await call(s)).toBe('error');
    expect(s.request).toHaveBeenCalledOnce();
  });

  it.each([{}, { access: 'open' }, { access: true }, null])('알 수 없는 응답 %j은 열지 않는다', async body => {
    const s = setup();
    s.request.mockResolvedValue(Response.json(body));
    expect(await call(s)).toBe('error');
  });

  it('응답 본문이 깨져도 열지 않는다', async () => {
    const s = setup();
    s.request.mockResolvedValue(new Response('<html>', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await call(s)).toBe('error');
  });

  it('조회 시점의 계정이 다르면 이전 계정으로 판정하지 않는다', async () => {
    const s = setup();
    expect(await call(s, 'b')).toBe('error');
    expect(s.request).not.toHaveBeenCalled();
  });

  it('세션 확인이 실패하면 서버에 묻지 않고 오류', async () => {
    const s = setup();
    s.session.mockResolvedValue({ data: { session: null }, error: { message: 'offline' } });
    expect(await call(s)).toBe('error');
    expect(s.request).not.toHaveBeenCalled();
  });

  it('모든 조회가 멈추면 18.5초에 오류를 알리고 진행 요청을 취소한다', async () => {
    vi.useFakeTimers();
    const s = setup();
    s.request.mockImplementation(() => new Promise(() => {}));
    const result = call(s);
    await vi.advanceTimersByTimeAsync(18500);
    expect(await result).toBe('error');
    expect(s.request).toHaveBeenCalledTimes(2);
    expect(s.request.mock.calls.every(([, init]) => init?.signal?.aborted)).toBe(true);
  });
});

describe('access response parsing', () => {
  it('keeps maintenance and the waitlist mode, and treats anything else as an error', async () => {
    const { parseAccessResponse } = await import('@/lib/inviteAccess');
    expect(parseAccessResponse({ access: 'maintenance' })).toEqual({ status: 'maintenance' });
    expect(parseAccessResponse({ access: 'required', mode: 'waitlist' })).toEqual({ status: 'required', mode: 'waitlist' });
    expect(parseAccessResponse({ access: 'required' })).toEqual({ status: 'required', mode: 'beta' });
    expect(parseAccessResponse({ access: 'open' })).toEqual({ status: 'error' });
    expect(parseAccessResponse(null)).toEqual({ status: 'error' });
  });
});
