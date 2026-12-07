import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { createClient } from '@supabase/supabase-js';
import { sendCronAlert } from '@/lib/cronAlert';

const supabaseAdmin = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
})();

const BUG_WEBHOOK = process.env.SLACK_WEBHOOK_BUG || process.env.SLACK_WEBHOOK_URL || '';

interface ReportBody {
  category?: 'bug' | 'feedback' | 'praise' | 'payment';
  message: string;
  page?: string;
  /** 2026-12-06부터 받지 않는다(무시). 예전 클라이언트 호환용. */
  email?: string;
  viewport?: string;
  appVersion?: string;
}

// 익명 POST가 service-role DB 쓰기 + Slack 발송을 유발 — 스팸 표적이라 시간당으로 좁게 잡는다.
export const POST = defineRoute({
  name: '/api/feedback/report',
  auth: 'public',
  rateLimit: { windowSec: 3600, maxLoggedIn: 10, maxAnon: 3 },
  handler: async ({ req }) => {
  if (!supabaseAdmin) {
    return NextResponse.json({ ok: false, error: 'config missing' }, { status: 503 });
  }

  let body: ReportBody;
  try {
    body = await req.json() as ReportBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid body' }, { status: 400 });
  }

  const message = (body.message || '').trim();
  if (!message || message.length < 5) {
    return NextResponse.json({ ok: false, error: '내용을 5자 이상 입력해주세요.' }, { status: 400 });
  }
  if (message.length > 2000) {
    return NextResponse.json({ ok: false, error: '2000자 이내로 입력해주세요.' }, { status: 400 });
  }

  // 인증된 사용자면 user_id 추출 (선택)
  let userId: string | null = null;
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const { data: { user } } = await supabaseAdmin.auth.getUser(authHeader.replace('Bearer ', ''));
      userId = user?.id ?? null;
    } catch { /* anonymous */ }
  }

  const userAgent = req.headers.get('user-agent')?.slice(0, 500) || null;
  // 화면에 있는 분류만 받는다. 결제 기능은 없고, 모르는 값은 개선 요청으로 둔다.
  const category = body.category === 'bug' || body.category === 'praise' ? body.category : 'feedback';

  try {
    const { error } = await supabaseAdmin.from('bug_reports').insert({
      user_id: userId,
      // 2026-12-06: 이메일은 받지 않는다(방침에 없는 수집). 답장이 필요하면 문의 메일로 안내한다.
      user_email: null,
      category,
      page: body.page?.slice(0, 200) || null,
      message,
      user_agent: userAgent,
      viewport: body.viewport?.slice(0, 50) || null,
      app_version: body.appVersion?.slice(0, 50) || null,
    });
    if (error) {
      console.error('[feedback/report] DB insert failed:', error);
      return NextResponse.json({ ok: false, error: '저장 실패. 잠시 후 다시 시도해주세요.' }, { status: 500 });
    }
  } catch (e) {
    console.error('[feedback/report] DB error:', e);
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 });
  }

  // Slack #beta-bug 알림 (미설정 시 silent)
  if (BUG_WEBHOOK) {
    try {
      // 본문·계정·브라우저 정보는 외부(Slack)로 보내지 않는다 — 방침의 국외 이전 목록에 없다.
      // 알림은 '새 글이 있다'만 알리고 내용은 관리자 '의견·신고' 탭에서 읽는다.
      const label = category === 'bug' ? '오류 제보' : category === 'praise' ? '좋았던 점' : '개선 요청';
      const lines = [`주비 새 ${label} 1건 — 관리자 화면 '의견·신고'에서 확인해 주세요.`];
      await fetch(BUG_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: lines.join('\n') }),
        signal: AbortSignal.timeout(3000),
      });
    } catch (e) {
      // 신고 자체는 저장됐으니 webhook 실패는 silent + Sentry 캡쳐
      console.error('[feedback/report] slack webhook failed:', e);
      // sendCronAlert 활용 — runtime 실패 추적
      await sendCronAlert({
        jobName: 'feedback-report',
        stage: 'slack-webhook',
        error: e,
        level: 'warn',
      });
    }
  }

  return NextResponse.json({ ok: true });
},
});
