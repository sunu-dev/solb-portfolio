import { NextRequest, NextResponse } from 'next/server';
import { requireAuthClient, getServiceClient } from '@/lib/supabaseServer';
import { MAX_PUSH_DEVICES_PER_USER } from '@/lib/pushDevices';

// 모듈 스코프에서 클라이언트를 만들면 키가 없을 때 **빌드 전체가 실패**한다
// (Next가 page data 수집 중 이 모듈을 import한다). 요청 시점 지연 생성으로 국소화.
//
// 토큰 확인은 auth client, 데이터 변경은 검증된 사용자 ID로 제한한 service client.
const supabase = () => requireAuthClient();

/**
 * 클라이언트 획득을 **try 밖에서** 먼저 한다.
 *
 * 지연 생성으로 바꾸면서 `supabase()` 자체가 던질 수 있게 됐는데, 아래 핸들러들의
 * `catch { /* not logged in *\/ }`는 '토큰 무효'를 삼키려고 만든 것이라
 * **설정 오류(anon 키 누락)까지 같이 삼켜** 401 '로그인이 필요해요'로 위장했다.
 * 모듈 스코프 시절엔 빌드 실패로 즉시 드러나던 것이라 이 오분류는 지연 전환이 만든 회귀다.
 * 설정 오류는 503으로, 토큰 검증 실패만 401로 남긴다.
 */
function acquireClient(): { ok: true; db: ReturnType<typeof requireAuthClient> } | { ok: false; res: NextResponse } {
  try {
    return { ok: true, db: supabase() };
  } catch (e) {
    console.error('[push/subscribe] Supabase 클라이언트 사용 불가 — 환경변수 확인 필요', e);
    return { ok: false, res: NextResponse.json({ error: 'storage unavailable' }, { status: 503 }) };
  }
}

/** 브라우저 푸시 주소. https만, 지나치게 긴 값은 받지 않는다. */
function validEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

async function verifiedUserId(db: ReturnType<typeof requireAuthClient>, token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  // 여기 catch는 '토큰 무효'만 삼킨다. 클라이언트 설정 오류는 acquireClient가 먼저 503으로 돌린다.
  try {
    const { data: { user } } = await db.auth.getUser(token);
    return user?.id ?? null;
  } catch { return null; }
}

/**
 * 이 기기(브라우저)의 푸시 구독을 저장한다. 기기마다 한 행(endpoint 기준)이라 다른 기기의 구독은 그대로 남는다.
 * 2026-12-03 전에는 계정당 한 행을 덮어써 마지막에 켠 기기 하나만 알림을 받았다.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { subscription?: PushSubscriptionJSON; token?: string } | null;
  if (!body) return NextResponse.json({ error: 'invalid body' }, { status: 400 });
  const { subscription } = body;
  const token = req.headers.get('authorization')?.replace('Bearer ', '') || body.token;

  if (!subscription || typeof subscription !== 'object' || !validEndpoint(subscription.endpoint) || typeof token !== 'string') {
    return NextResponse.json({ error: 'invalid subscription' }, { status: 400 });
  }
  const endpoint = subscription.endpoint;

  const acquired = acquireClient();
  if (!acquired.ok) return acquired.res;

  const userId = await verifiedUserId(acquired.db, token);
  if (!userId) {
    return NextResponse.json({ error: 'login required' }, { status: 401 });
  }

  const storage = getServiceClient();
  if (!storage) return NextResponse.json({ error: 'storage unavailable' }, { status: 503 });

  // 같은 브라우저를 다른 계정이 쓰던 경우(계정 전환): 이전 계정의 행을 지우고 지금 계정으로 새로 만든다.
  // 이전 계정의 알림이 이 기기로 계속 오지 않게 하고, 신규 7일 기준(created_at)도 새로 시작한다.
  const takeover = await storage.from('push_subscriptions').delete().eq('endpoint', endpoint).neq('user_id', userId);
  if (takeover.error) {
    console.error('[push/subscribe] takeover failed', { code: takeover.error.code });
    return NextResponse.json({ error: 'db error' }, { status: 500 });
  }

  const { error } = await storage
    .from('push_subscriptions')
    .upsert({ user_id: userId, endpoint, subscription, updated_at: new Date().toISOString() }, { onConflict: 'endpoint' });

  if (error) {
    console.error('[push/subscribe]', { code: error.code });
    return NextResponse.json({ error: 'db error' }, { status: 500 });
  }

  // 기기 수 상한 — 가장 오래 갱신되지 않은 기기부터 정리한다. 실패해도 저장은 끝났다.
  try {
    const { data: devices } = await storage.from('push_subscriptions')
      .select('endpoint, updated_at').eq('user_id', userId).order('updated_at', { ascending: false });
    const stale = (devices ?? []).slice(MAX_PUSH_DEVICES_PER_USER).map(row => row.endpoint as string);
    if (stale.length) await storage.from('push_subscriptions').delete().eq('user_id', userId).in('endpoint', stale);
  } catch { /* 다음 저장 때 다시 정리한다 */ }

  return NextResponse.json({ ok: true });
}

/** 이 기기의 구독만 지운다. 같은 계정의 다른 기기는 계속 알림을 받는다. */
export async function DELETE(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => null) as { endpoint?: unknown } | null;
  const endpoint = body?.endpoint ?? req.nextUrl.searchParams.get('endpoint');
  if (!validEndpoint(endpoint)) return NextResponse.json({ error: 'endpoint required' }, { status: 400 });

  const acquired = acquireClient();
  if (!acquired.ok) return acquired.res;

  try {
    const userId = await verifiedUserId(acquired.db, token);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const storage = getServiceClient();
    if (!storage) return NextResponse.json({ error: 'storage unavailable' }, { status: 503 });
    const { error } = await storage.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
    if (error) return NextResponse.json({ error: 'db error' }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[push/subscribe] DELETE 실패', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
