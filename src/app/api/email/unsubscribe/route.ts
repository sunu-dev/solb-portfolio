/**
 * 이메일 unsubscribe — RFC 8058 1-click compliant
 *
 * 정책 SSOT: docs/NOTIFICATION_POLICY.md §7
 *
 * 흐름:
 *   GET  /api/email/unsubscribe?token=...  — 사용자가 링크를 연다. 해지하지 않고 확인 화면만 보여준다.
 *   POST /api/email/unsubscribe?token=...  — 확인 화면의 버튼(confirm=1, HTML 응답) 또는
 *                                          메일 클라이언트의 RFC 8058 1-click(List-Unsubscribe=One-Click, JSON 응답).
 *
 * 2026-11-27 점검: GET만으로 바로 해지돼, 메일 앱·보안 프로그램이 링크를 미리 열어보면 사용자 모르게 해지될 수 있었고
 * 실패해도 HTTP 200이었다. 이제 상태 변경은 POST에서만 하고, 실패는 실패 상태 코드로 돌려준다.
 *
 * 토큰: utils/unsubscribeToken — HMAC-SHA256, stateless. DB 조회 없이 검증.
 * 작업: email_subscriptions 행 update (해당 kind을 false로). all이면 모두 false.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyUnsubToken } from '@/utils/unsubscribeToken';

function getAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SERVICE_KEY
    || '';
  if (!url || !serviceKey) return null;
  return createClient(
    url,
    serviceKey,
    { auth: { persistSession: false } },
  );
}

async function applyUnsub(userId: string, kind: 'morning_brief' | 'monthly_d3' | 'all') {
  const supabase = getAdmin();
  if (!supabase) throw new Error('Supabase admin client unavailable');
  const update: Record<string, boolean | string> = {
    updated_at: new Date().toISOString(),
  };
  if (kind === 'morning_brief' || kind === 'all') update.morning_brief_enabled = false;
  if (kind === 'monthly_d3'   || kind === 'all') update.monthly_d3_enabled   = false;

  const { error } = await supabase
    .from('email_subscriptions')
    .upsert({ user_id: userId, ...update }, { onConflict: 'user_id' });
  if (error) throw error;
}

const KIND_LABEL = {
  morning_brief: '모닝 브리핑',
  monthly_d3: '월말 D-3 리마인더',
  all: '모든 이메일 알림',
} as const;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, ch => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string
));

function page(title: string, body: string, status: number): Response {
  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>이메일 구독 해제</title>
  <style>
    :root { color-scheme: light dark; --surface: #FFFFFF; --text-primary: #191F28; --text-secondary: #6B7684; --accent: #3182F6; --color-danger: #D92F3D; }
    @media (prefers-color-scheme: dark) { :root { --surface: #17171C; --text-primary: #F2F4F6; --text-secondary: #B0B8C1; --accent: #4D94F8; --color-danger: #FF6B78; } }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif; padding: 40px 20px; max-width: 480px; margin: 0 auto; background: var(--surface); color: var(--text-primary); line-height: 1.6; word-break: keep-all; }
    h1 { font-size: 19px; margin: 0 0 12px; }
    p { margin: 0 0 10px; color: var(--text-secondary); font-size: 15px; }
    .error { color: var(--color-danger); }
    button, .back { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; margin-top: 16px; padding: 0 20px; border: 0; border-radius: 10px; background: var(--accent); color: #fff; font: inherit; font-size: 15px; font-weight: 600; text-decoration: none; cursor: pointer; }
    .back { background: transparent; color: var(--accent); padding: 0; }
  </style>
</head>
<body>
  <h1>${title}</h1>
  ${body}
  <a href="${escapeHtml(process.env.NEXT_PUBLIC_APP_URL || '/')}" class="back">앱으로 돌아가기</a>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

const INVALID = () => page('잘못된 링크예요', '<p class="error">만료되었거나 변조된 링크일 수 있어요. 앱 설정에서 이메일 알림을 끌 수 있어요.</p>', 400);

/** 링크를 열면 확인만 받는다. 미리보기·자동 열람으로는 아무것도 바뀌지 않는다. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || '';
  const verified = verifyUnsubToken(token);
  if (!verified) return INVALID();
  const label = KIND_LABEL[verified.kind];
  const action = `/api/email/unsubscribe?token=${encodeURIComponent(token)}`;
  return page(
    `${label} 이메일을 그만 받을까요?`,
    `<p>아래 버튼을 눌러야 해제돼요. 링크를 연 것만으로는 바뀌지 않아요.</p>
  <form method="post" action="${escapeHtml(action)}">
    <input type="hidden" name="confirm" value="1">
    <button type="submit">구독 해제하기</button>
  </form>
  <p>언제든 앱 설정에서 다시 받을 수 있어요.</p>`,
    200,
  );
}

/**
 * 확인 화면의 버튼(confirm=1) → HTML 결과 화면.
 * RFC 8058 1-click — 메일 클라이언트가 자동으로 POST 호출(List-Unsubscribe=One-Click) → JSON.
 * `List-Unsubscribe-Post: List-Unsubscribe=One-Click` 헤더와 짝.
 */
export async function POST(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || '';
  let fromPage = false;
  try { fromPage = new URLSearchParams(await req.text()).get('confirm') === '1'; } catch { /* 본문 없음 = 1-click */ }
  const verified = verifyUnsubToken(token);
  if (!verified) return fromPage ? INVALID() : NextResponse.json({ error: 'invalid_token' }, { status: 400 });

  try {
    await applyUnsub(verified.userId, verified.kind);
  } catch (e) {
    console.error('[email/unsubscribe] error', e instanceof Error ? e.message : 'unknown');
    return fromPage
      ? page('구독을 해제하지 못했어요', '<p class="error">잠시 후 다시 시도해주세요. 앱 설정에서도 이메일 알림을 끌 수 있어요.</p>', 503)
      : NextResponse.json({ error: 'failed' }, { status: 503 });
  }
  return fromPage
    ? page(`${KIND_LABEL[verified.kind]} 이메일 구독을 해제했어요`, '<p>언제든 앱 설정에서 다시 받을 수 있어요.</p>', 200)
    : NextResponse.json({ ok: true });
}
