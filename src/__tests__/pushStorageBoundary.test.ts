import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * 푸시 구독 저장 경계 — 기기(endpoint)마다 한 행 (2026-12-03).
 * 예전에는 계정당 한 행을 user_id로 덮어써 마지막에 켠 기기 하나만 알림을 받았다.
 */
type Call = { op: string; args: unknown[] };
const state = vi.hoisted(() => ({
  calls: [] as Call[],
  auth: vi.fn(),
  service: vi.fn(),
  takeoverError: null as unknown,
  upsertError: null as unknown,
  deleteError: null as unknown,
  devices: [] as { endpoint: string; updated_at: string }[],
}));

function chain(kind: 'delete' | 'select') {
  const ops: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const op of ['eq', 'neq', 'in', 'order']) {
    builder[op] = (...args: unknown[]) => { ops.push({ op, args }); return builder; };
  }
  builder.then = (resolve: (value: unknown) => void) => {
    state.calls.push({ op: kind, args: ops });
    if (kind === 'select') return resolve({ data: state.devices, error: null });
    const isTakeover = ops.some(o => o.op === 'neq');
    return resolve({ error: isTakeover ? state.takeoverError : state.deleteError });
  };
  return builder;
}

vi.mock('@/lib/supabaseServer', () => ({
  requireAuthClient: () => ({ auth: { getUser: state.auth } }),
  getServiceClient: state.service,
}));
import { POST, DELETE } from '@/app/api/push/subscribe/route';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';
beforeEach(() => {
  vi.clearAllMocks();
  state.calls = [];
  state.takeoverError = null; state.upsertError = null; state.deleteError = null;
  state.devices = [];
  state.auth.mockResolvedValue({ data: { user: { id: 'verified-user' } } });
  state.service.mockReturnValue({
    from: (table: string) => {
      expect(table).toBe('push_subscriptions');
      return {
        delete: () => chain('delete'),
        select: () => chain('select'),
        upsert: async (...args: unknown[]) => { state.calls.push({ op: 'upsert', args }); return { error: state.upsertError }; },
      };
    },
  });
});
const post = (body: unknown) => new NextRequest('https://example.com/api/push/subscribe', { method: 'POST', body: JSON.stringify(body) });
const del = (body: unknown, token = 'test') => new NextRequest('https://example.com/api/push/subscribe', {
  method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
});

describe('푸시 저장 권한 경계', () => {
  it('검증된 사용자 ID로, 이 기기 주소(endpoint) 한 행만 저장한다', async () => {
    const response = await POST(post({ token: 'test-token', user_id: 'other-user', subscription: { endpoint: ENDPOINT, keys: { p256dh: 'k', auth: 'a' } } }));
    expect(response.status).toBe(200);
    const upsert = state.calls.find(call => call.op === 'upsert')!;
    expect(upsert.args[0]).toMatchObject({ user_id: 'verified-user', endpoint: ENDPOINT, subscription: { endpoint: ENDPOINT } });
    expect(upsert.args[1]).toEqual({ onConflict: 'endpoint' });
  });

  it('같은 브라우저를 다른 계정이 쓰던 행은 지우고 지금 계정으로 옮긴다', async () => {
    await POST(post({ token: 'test-token', subscription: { endpoint: ENDPOINT } }));
    const takeover = state.calls.find(call => call.op === 'delete')!;
    expect(takeover.args).toEqual([{ op: 'eq', args: ['endpoint', ENDPOINT] }, { op: 'neq', args: ['user_id', 'verified-user'] }]);
    expect(state.calls.findIndex(call => call.op === 'delete')).toBeLessThan(state.calls.findIndex(call => call.op === 'upsert'));
  });

  it('기기가 10대를 넘으면 가장 오래 갱신되지 않은 기기만 정리한다', async () => {
    state.devices = Array.from({ length: 12 }, (_, i) => ({ endpoint: `https://push.example/d${i}`, updated_at: `2026-12-${String(12 - i).padStart(2, '0')}T00:00:00Z` }));
    await POST(post({ token: 'test-token', subscription: { endpoint: ENDPOINT } }));
    const cleanup = state.calls.filter(call => call.op === 'delete').at(-1)!;
    expect(cleanup.args).toEqual([{ op: 'eq', args: ['user_id', 'verified-user'] }, { op: 'in', args: ['endpoint', ['https://push.example/d10', 'https://push.example/d11']] }]);
  });

  it('https가 아닌 주소와 잘못된 JSON은 400', async () => {
    expect((await POST(post({ token: 'test', subscription: { endpoint: 'http://insecure.example/push' } }))).status).toBe(400);
    expect((await POST(post({ token: 'test', subscription: {} }))).status).toBe(400);
    expect((await POST(new NextRequest('https://example.com/api/push/subscribe', { method: 'POST', body: '{' }))).status).toBe(400);
  });

  it('무효 토큰은 저장 전에 차단한다', async () => {
    state.auth.mockResolvedValue({ data: { user: null } });
    expect((await POST(post({ token: 'bad', subscription: { endpoint: ENDPOINT } }))).status).toBe(401);
    expect(state.service).not.toHaveBeenCalled();
  });

  it('서비스 설정 누락은 503, 저장 실패는 성공으로 표시하지 않는다', async () => {
    state.service.mockReturnValueOnce(null);
    expect((await POST(post({ token: 'test', subscription: { endpoint: ENDPOINT } }))).status).toBe(503);
    state.upsertError = { code: 'failure' };
    expect((await POST(post({ token: 'test', subscription: { endpoint: ENDPOINT } }))).status).toBe(500);
    state.upsertError = null; state.takeoverError = { code: 'failure' };
    expect((await POST(post({ token: 'test', subscription: { endpoint: ENDPOINT } }))).status).toBe(500);
  });

  it('끄기는 이 기기 주소만 지운다 — 같은 계정의 다른 기기는 그대로', async () => {
    expect((await DELETE(del({ endpoint: ENDPOINT }))).status).toBe(200);
    const removal = state.calls.find(call => call.op === 'delete')!;
    expect(removal.args).toEqual([{ op: 'eq', args: ['user_id', 'verified-user'] }, { op: 'eq', args: ['endpoint', ENDPOINT] }]);
  });

  it('끄기에 주소가 없으면 400, 삭제 실패는 500', async () => {
    expect((await DELETE(del({}))).status).toBe(400);
    state.deleteError = { code: 'failure' };
    expect((await DELETE(del({ endpoint: ENDPOINT }))).status).toBe(500);
  });
});
