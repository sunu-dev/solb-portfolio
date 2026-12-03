import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => ({ upsert: db.upsert }) }),
}));

import { GET, POST } from '@/app/api/email/unsubscribe/route';
import { makeUnsubToken } from '@/utils/unsubscribeToken';

const url = (token: string) => `https://joobi.kr/api/email/unsubscribe?token=${encodeURIComponent(token)}`;

describe('이메일 수신 거부 링크', () => {
  beforeEach(() => {
    vi.stubEnv('EMAIL_UNSUB_SECRET', 'test-unsubscribe-secret');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
    db.upsert.mockReset();
    db.upsert.mockResolvedValue({ error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('링크를 열기만 하면 해지하지 않고 확인 버튼을 보여준다', async () => {
    const token = makeUnsubToken('user-1', 'monthly_d3');
    const response = await GET(new NextRequest(url(token)));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('월말 D-3 리마인더 이메일을 그만 받을까요?');
    expect(html).toContain('<form method="post"');
    expect(html).toContain('구독 해제하기');
    expect(db.upsert).not.toHaveBeenCalled();
  });

  it('확인 버튼을 누르면 그 종류만 해지하고 결과 화면을 보여준다', async () => {
    const token = makeUnsubToken('user-1', 'monthly_d3');
    const response = await POST(new NextRequest(url(token), {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'confirm=1',
    }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('월말 D-3 리마인더 이메일 구독을 해제했어요');
    expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', monthly_d3_enabled: false }), { onConflict: 'user_id' });
    expect(db.upsert.mock.calls[0][0]).not.toHaveProperty('morning_brief_enabled');
  });

  it('메일 앱의 1-click 해지(RFC 8058)는 계속 바로 처리한다', async () => {
    const token = makeUnsubToken('user-2', 'morning_brief');
    const response = await POST(new NextRequest(url(token), {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click',
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-2', morning_brief_enabled: false }), { onConflict: 'user_id' });
  });

  it('실패와 잘못된 링크는 성공 상태 코드로 숨기지 않는다', async () => {
    const bad = await GET(new NextRequest(url('not-a-token')));
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('잘못된 링크예요');

    db.upsert.mockResolvedValue({ error: { message: 'down' } });
    const token = makeUnsubToken('user-1', 'all');
    const failedPage = await POST(new NextRequest(url(token), {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'confirm=1',
    }));
    expect(failedPage.status).toBe(503);
    expect(await failedPage.text()).toContain('구독을 해제하지 못했어요');
    const failedClick = await POST(new NextRequest(url(token), { method: 'POST', body: 'List-Unsubscribe=One-Click' }));
    expect(failedClick.status).toBe(503);
  });

  it('토큰은 확인 화면의 주소에 안전하게 들어간다', async () => {
    const token = makeUnsubToken('user-1', 'all');
    const html = await (await GET(new NextRequest(url(token)))).text();
    expect(html).toContain(`action="/api/email/unsubscribe?token=${encodeURIComponent(token)}"`);
    expect(html).not.toMatch(/<script/i);
  });
});
