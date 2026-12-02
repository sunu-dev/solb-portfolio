import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  rpc: vi.fn(),
  from: vi.fn(),
  deleteUser: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: (_url: string, key: string) => key === 'anon-key'
    ? { auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { message: 'bad' } }) } }
    : { rpc: state.rpc, from: state.from, auth: { admin: { deleteUser: state.deleteUser } } },
}));

import { POST } from '@/app/api/account/delete/route';

const request = (auth = 'Bearer token') => new NextRequest('https://joobi.kr/api/account/delete', {
  method: 'POST', headers: auth ? { authorization: auth } : {},
});

describe('계정 탈퇴 API', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
    state.user = { id: 'user-1' };
    state.rpc.mockReset();
    state.from.mockReset();
    state.deleteUser.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('한 번의 DB 함수로 지우고 표를 하나씩 지우거나 Auth를 따로 지우지 않는다', async () => {
    state.rpc.mockResolvedValue({ data: true, error: null });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(state.rpc).toHaveBeenCalledWith('delete_account', { p_user_id: 'user-1' });
    expect(state.from).not.toHaveBeenCalled();
    expect(state.deleteUser).not.toHaveBeenCalled();
  });

  it('DB가 오류로 답하면 아무것도 지우지 않았다고 알리고 예전 방식으로 돌아가지 않는다', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'missing function' } });
    const response = await POST(request());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.code).toBe('account_delete_failed');
    expect(body.error).toContain('아무것도 지우지 않았');
    expect(state.from).not.toHaveBeenCalled();
    expect(state.deleteUser).not.toHaveBeenCalled();
  });

  it('응답을 받지 못하면 지우지 않았다고 단정하지 않는다', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: '', message: 'TypeError: fetch failed' } });
    const unknown = await POST(request());
    expect(unknown.status).toBe(503);
    const body = await unknown.json();
    expect(body.code).toBe('account_delete_unknown');
    expect(body.error).not.toContain('아무것도 지우지 않았');

    state.rpc.mockRejectedValue(new Error('socket hang up'));
    const thrown = await POST(request());
    expect((await thrown.json()).code).toBe('account_delete_unknown');
  });

  it('인증이 없거나 틀리면 DB 함수를 부르지 않는다', async () => {
    expect((await POST(request(''))).status).toBe(401);
    state.user = null;
    expect((await POST(request())).status).toBe(401);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

// supabase/ is excluded from the Vercel upload (.vercelignore); read the SQL inside each test, not while collecting.
const migrationSql = () => readFileSync('supabase/migrations/20261202000200_account_delete_atomic.sql', 'utf8');
describe.skipIf(process.env.VERCEL === '1')('계정 탈퇴 migration', () => {
  it('서버 역할만 부를 수 있고 Auth 계정까지 같은 트랜잭션에서 지운다', () => {
    const sql = migrationSql();
    expect(sql).toMatch(/security definer/);
    expect(sql).toMatch(/set search_path = ''/);
    expect(sql).toMatch(/revoke all on function public\.delete_account\(uuid\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.delete_account\(uuid\) to service_role/);
    expect(sql).toMatch(/delete from auth\.users where id = p_user_id/);
  });

  it('운영에서 auth.users를 NO ACTION으로 참조하는 표를 모두 처리한다', () => {
    const sql = migrationSql();
    // 2026-12-02 운영 FK 조회: api_logs·code_uses·user_credits(삭제), codes·app_config·config_audit_log(연결 해제)
    for (const pair of ["('api_logs', 'user_id')", "('code_uses', 'used_by')", "('user_credits', 'user_id')",
      "('codes', 'created_by')", "('app_config', 'updated_by')", "('config_audit_log', 'changed_by')"]) {
      expect(sql).toContain(pair);
    }
  });
});
