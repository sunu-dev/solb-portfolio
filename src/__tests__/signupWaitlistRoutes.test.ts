import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

/**
 * 가입 대기 신청과 관리자 '입장 허용' (2026-12-03).
 * 사용자 결정: 초대 코드는 유지하며 운영하다가 나중에 없앤다. 코드가 없는 사람은 대기 신청을 남긴다.
 */
type Row = { requested_at: string; admitted_at: string | null; notified_at: string | null; notify_result: string | null };
type Device = { user_id: string; endpoint: string; subscription: { endpoint: string }; created_at: string | null };
type Query = { table: string; op: string; filters: Array<[string, string, unknown]>; payload?: unknown; options?: unknown; single: boolean; head: boolean };

const store = vi.hoisted(() => ({
  waitlist: new Map<string, Row>(),
  devices: [] as Device[],
  config: [] as { key: string; value: string }[],
  signupUses: 0,
  failUpsert: false,
  queries: [] as Query[],
  admit: null as null | ((userId: string) => unknown),
}));
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), invite: vi.fn(), send: vi.fn(), rpc: vi.fn() }));

function value(q: Query, column: string) {
  return q.filters.find(([, c]) => c === column)?.[2];
}

function execute(q: Query): unknown {
  store.queries.push(q);
  if (q.table === 'signup_waitlist') {
    const userId = value(q, 'user_id') as string | undefined;
    if (q.op === 'upsert') {
      if (store.failUpsert) return { error: { code: 'XX000' } };
      const id = (q.payload as { user_id: string }).user_id;
      if (!store.waitlist.has(id)) store.waitlist.set(id, { requested_at: new Date().toISOString(), admitted_at: null, notified_at: null, notify_result: null });
      return { error: null };
    }
    if (q.op === 'delete') {
      const row = userId ? store.waitlist.get(userId) : undefined;
      const onlyWaiting = q.filters.some(([op, c, v]) => op === 'is' && c === 'admitted_at' && v === null);
      if (row && (!onlyWaiting || !row.admitted_at)) store.waitlist.delete(userId!);
      return { error: null };
    }
    if (q.op === 'update') {
      const row = userId ? store.waitlist.get(userId) : undefined;
      if (row) Object.assign(row, q.payload);
      return { error: null };
    }
    if (q.single) {
      const row = userId ? store.waitlist.get(userId) : undefined;
      return { data: row ? { requested_at: row.requested_at, admitted_at: row.admitted_at } : null, error: null };
    }
    const waitingOnly = q.filters.some(([op, c, v]) => op === 'is' && c === 'admitted_at' && v === null);
    const admittedOnly = q.filters.some(([op, c]) => op === 'not' && c === 'admitted_at');
    return { data: [...store.waitlist].map(([user_id, row]) => ({ user_id, ...row }))
      .filter(row => waitingOnly ? !row.admitted_at : admittedOnly ? !!row.admitted_at : true), error: null };
  }
  if (q.table === 'app_config') return { data: store.config, error: null };
  if (q.table === 'code_uses') return { count: store.signupUses, error: null };
  if (q.table === 'push_subscriptions') {
    if (q.op === 'delete') {
      const gone = value(q, 'endpoint') as string[];
      store.devices = store.devices.filter(d => !(d.user_id === value(q, 'user_id') && gone.includes(d.endpoint)));
      return { error: null };
    }
    const eq = value(q, 'user_id');
    const users = Array.isArray(eq) ? eq : [eq];
    return { data: store.devices.filter(d => users.includes(d.user_id)), error: null };
  }
  throw new Error(`unexpected table ${q.table}`);
}

function from(table: string) {
  const q: Query = { table, op: 'select', filters: [], single: false, head: false };
  const api: Record<string, unknown> = {
    select: (_columns?: string, options?: { head?: boolean }) => { q.head = !!options?.head; return api; },
    upsert: (payload: unknown, options: unknown) => { q.op = 'upsert'; q.payload = payload; q.options = options; return api; },
    update: (payload: unknown) => { q.op = 'update'; q.payload = payload; return api; },
    delete: () => { q.op = 'delete'; return api; },
    eq: (column: string, v: unknown) => { q.filters.push(['eq', column, v]); return api; },
    in: (column: string, v: unknown) => { q.filters.push(['in', column, v]); return api; },
    is: (column: string, v: unknown) => { q.filters.push(['is', column, v]); return api; },
    not: (column: string, _op: string, v: unknown) => { q.filters.push(['not', column, v]); return api; },
    order: () => api,
    limit: () => api,
    maybeSingle: () => { q.single = true; return api; },
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => execute(q)).then(resolve, reject),
  };
  return api;
}

vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
vi.mock('@/lib/supabaseServer', () => {
  const client = { auth: { getUser: mocks.getUser }, from, rpc: mocks.rpc };
  return { getServiceClient: () => client, requireServiceClient: () => client, getAuthClient: () => client };
});
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {},
  rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
}));
vi.mock('@/lib/inviteAdmission', async original => ({
  ...await original<typeof import('@/lib/inviteAdmission')>(), checkInviteAdmission: mocks.invite,
}));
vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification: mocks.send } }));

import { DELETE as cancelOwn, GET as readOwn, POST as requestOwn } from '@/app/api/me/waitlist/route';
import { GET as adminList, POST as adminAdmit } from '@/app/api/admin/waitlist/route';

// 합성 계정 ID. UUID 리터럴은 관리자 신원 누출 검사(adminAuthBoundary)에 걸리므로 만들어 쓴다.
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MEMBER = uuid(161);
const OTHER = uuid(178);
const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const memberToken = jwt({ sub: MEMBER });
const adminToken = jwt({ sub: 'mfa-admin', aal: 'aal2' });
const call = (handler: (req: NextRequest) => Promise<Response>, method: string, token: string | null, body?: unknown) =>
  handler(new NextRequest(`https://joobi.test/api/x`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('ADMIN_IDS', 'mfa-admin');
  vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
  vi.stubEnv('VAPID_PUBLIC_KEY', 'test-public');
  vi.stubEnv('VAPID_PRIVATE_KEY', 'test-private');
  store.waitlist.clear();
  store.devices = [];
  store.config = [{ key: 'service_mode', value: 'beta' }, { key: 'invite_required', value: 'true' }, { key: 'beta_max_users', value: '50' }];
  store.signupUses = 3;
  store.failUpsert = false;
  store.queries = [];
  mocks.getUser.mockImplementation(async (token: string) => token === adminToken
    ? { data: { user: { id: 'mfa-admin', email: 'admin@example.test' } }, error: null }
    : { data: { user: { id: MEMBER, email: null } }, error: null });
  mocks.invite.mockResolvedValue({ status: 'required', mode: 'beta' });
  mocks.send.mockResolvedValue({});
  mocks.rpc.mockImplementation(async (name: string, args: { p_user_id: string }) => {
    expect(name).toBe('admit_waitlisted_user');
    const row = store.waitlist.get(args.p_user_id);
    if (!row) return { data: { admitted: false, error: '대기 신청을 찾지 못했어요.' }, error: null };
    if (row.admitted_at) return { data: { admitted: true, already: true }, error: null };
    row.admitted_at = new Date().toISOString();
    return { data: { admitted: true, code: 'JOOBI-AAAA1111' }, error: null };
  });
});

describe('/api/me/waitlist — 본인 대기 신청', () => {
  it('로그인하지 않으면 401', async () => {
    expect((await call(readOwn, 'GET', null)).status).toBe(401);
    expect((await call(requestOwn, 'POST', null)).status).toBe(401);
  });

  it('신청 전에는 requested false, 신청하면 저장을 다시 읽고 시각과 함께 돌려준다', async () => {
    expect(await (await call(readOwn, 'GET', memberToken)).json()).toEqual({ requested: false, requestedAt: null, admitted: false });
    const response = await call(requestOwn, 'POST', memberToken);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ requested: true, admitted: false });
    expect(typeof body.requestedAt).toBe('string');
    const upsert = store.queries.find(q => q.op === 'upsert')!;
    expect(upsert.payload).toEqual({ user_id: MEMBER });
    expect(upsert.options).toEqual({ onConflict: 'user_id', ignoreDuplicates: true });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('다시 신청해도 처음 신청한 시각(순서)을 바꾸지 않는다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    const body = await (await call(requestOwn, 'POST', memberToken)).json();
    expect(body.requestedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('이미 들어올 수 있는 계정은 대기 명단에 올리지 않는다', async () => {
    mocks.invite.mockResolvedValue({ status: 'allowed', reason: 'invited' });
    const response = await call(requestOwn, 'POST', memberToken);
    expect(response.status).toBe(409);
    expect(store.queries.some(q => q.op === 'upsert')).toBe(false);
  });

  it('점검 중이거나 가입 조건을 모르면 저장하지 않고 503', async () => {
    mocks.invite.mockResolvedValue({ status: 'maintenance' });
    expect((await call(requestOwn, 'POST', memberToken)).status).toBe(503);
    mocks.invite.mockResolvedValue({ status: 'unavailable', reason: 'config' });
    expect((await call(requestOwn, 'POST', memberToken)).status).toBe(503);
    expect(store.queries.some(q => q.op === 'upsert')).toBe(false);
  });

  it('저장에 실패하면 신청 완료라고 하지 않는다', async () => {
    store.failUpsert = true;
    const response = await call(requestOwn, 'POST', memberToken);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('저장하지 못했어요');
  });

  it('취소는 아직 대기 중인 신청만 지운다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    expect(await (await call(cancelOwn, 'DELETE', memberToken)).json()).toMatchObject({ requested: false });
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: '2026-12-02T00:00:00.000Z', notified_at: null, notify_result: null });
    expect(await (await call(cancelOwn, 'DELETE', memberToken)).json()).toMatchObject({ requested: true, admitted: true });
  });
});

describe('/api/admin/waitlist — 관리자 입장 허용', () => {
  it('관리자 2단계 인증이 없으면 목록도 처리도 막는다', async () => {
    expect((await call(adminList, 'GET', memberToken)).status).toBe(403);
    expect((await call(adminAdmit, 'POST', memberToken, { userIds: [MEMBER] })).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('대기·허용 목록, 알림 기기 수, 정원을 돌려준다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    store.waitlist.set(OTHER, { requested_at: '2026-11-30T00:00:00.000Z', admitted_at: '2026-12-02T00:00:00.000Z', notified_at: '2026-12-02T00:00:00.000Z', notify_result: 'sent' });
    store.devices = [
      { user_id: MEMBER, endpoint: 'https://p/1', subscription: { endpoint: 'https://p/1' }, created_at: null },
      { user_id: MEMBER, endpoint: 'https://p/2', subscription: { endpoint: 'https://p/2' }, created_at: null },
    ];
    const body = await (await call(adminList, 'GET', adminToken)).json();
    expect(body.waiting).toEqual([{ userId: MEMBER, requestedAt: '2026-12-01T00:00:00.000Z', devices: 2 }]);
    expect(body.admitted).toEqual([expect.objectContaining({ userId: OTHER, notifyResult: 'sent' })]);
    expect(body.seats).toEqual({ used: 3, max: 50 });
    expect(body.serviceMode).toBe('beta');
  });

  it('잘못된 계정 목록은 400', async () => {
    expect((await call(adminAdmit, 'POST', adminToken, { userIds: [] })).status).toBe(400);
    expect((await call(adminAdmit, 'POST', adminToken, { userIds: ['not-a-uuid'] })).status).toBe(400);
    expect((await call(adminAdmit, 'POST', adminToken, { userIds: Array.from({ length: 51 }, (_, i) => uuid(i)) })).status).toBe(400);
  });

  it('처음 허용하면 그 계정의 모든 기기로 입장 알림을 보내고 결과를 남긴다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    store.devices = [
      { user_id: MEMBER, endpoint: 'https://p/1', subscription: { endpoint: 'https://p/1' }, created_at: null },
      { user_id: MEMBER, endpoint: 'https://p/2', subscription: { endpoint: 'https://p/2' }, created_at: null },
      { user_id: OTHER, endpoint: 'https://p/3', subscription: { endpoint: 'https://p/3' }, created_at: null },
    ];
    const body = await (await call(adminAdmit, 'POST', adminToken, { userIds: [MEMBER] })).json();
    expect(body.results).toEqual([{ userId: MEMBER, ok: true, notify: 'sent' }]);
    expect(mocks.send.mock.calls.map(c => (c[0] as { endpoint: string }).endpoint).sort()).toEqual(['https://p/1', 'https://p/2']);
    const payload = JSON.parse(mocks.send.mock.calls[0][1] as string);
    expect(payload).toMatchObject({ title: '주비를 시작할 수 있어요', tag: 'joobi-admitted' });
    expect(store.waitlist.get(MEMBER)).toMatchObject({ notify_result: 'sent' });
    expect(store.waitlist.get(MEMBER)?.notified_at).toEqual(expect.any(String));
  });

  it('알림 기기가 없으면 보내지 않고 no_device로 남긴다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    const body = await (await call(adminAdmit, 'POST', adminToken, { userIds: [MEMBER] })).json();
    expect(body.results).toEqual([{ userId: MEMBER, ok: true, notify: 'no_device' }]);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(store.waitlist.get(MEMBER)).toMatchObject({ notify_result: 'no_device', notified_at: null });
  });

  it('정원이 차는 등 DB 함수가 거절하면 그 이유를 그대로 보여주고 알리지 않는다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    mocks.rpc.mockResolvedValueOnce({ data: { admitted: false, error: '현재 베타 참여 인원이 모두 찼어요.' }, error: null });
    const body = await (await call(adminAdmit, 'POST', adminToken, { userIds: [MEMBER] })).json();
    expect(body.results).toEqual([{ userId: MEMBER, ok: false, error: '현재 베타 참여 인원이 모두 찼어요.' }]);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('이미 허용된 계정은 다시 알리지 않는다', async () => {
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: '2026-12-02T00:00:00.000Z', notified_at: null, notify_result: 'sent' });
    store.devices = [{ user_id: MEMBER, endpoint: 'https://p/1', subscription: { endpoint: 'https://p/1' }, created_at: null }];
    const body = await (await call(adminAdmit, 'POST', adminToken, { userIds: [MEMBER] })).json();
    expect(body.results).toEqual([{ userId: MEMBER, ok: true, already: true }]);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('개인 알림 일시 중지 중이면 보내지 않는다', async () => {
    vi.stubEnv('PORTFOLIO_PRIVATE_NOTIFICATIONS_PAUSED', 'on');
    store.waitlist.set(MEMBER, { requested_at: '2026-12-01T00:00:00.000Z', admitted_at: null, notified_at: null, notify_result: null });
    store.devices = [{ user_id: MEMBER, endpoint: 'https://p/1', subscription: { endpoint: 'https://p/1' }, created_at: null }];
    const body = await (await call(adminAdmit, 'POST', adminToken, { userIds: [MEMBER] })).json();
    expect(body.results).toEqual([{ userId: MEMBER, ok: true, notify: 'paused' }]);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
