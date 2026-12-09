import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';
import { privateNotificationsPaused } from '@/lib/privateNotificationPause';
import { configureWebPush, groupDevicesByUser, sendToDevices } from '@/lib/pushDevices';

/**
 * 관리자 — 가입 대기 목록과 '입장 허용' (2026-12-03).
 *
 * 입장 허용 = DB 함수 admit_waitlisted_user: 1회용 초대 코드를 만들어 그 계정에 apply_signup_code로 적용한다.
 * 정원(beta_max_users)·중복 가입 규칙은 초대 코드를 직접 입력할 때와 같고, 하나라도 실패하면 아무것도 남지 않는다.
 * 처음 허용됐을 때만 그 계정이 켠 푸시 기기로 알린다. 기기가 없으면 다음에 들어올 때 바로 시작한다.
 *
 * 계정은 ID 앞 8자리만 화면에 보인다(코드 관리 화면과 같은 규칙). 이름·연락처는 다루지 않는다.
 */

const headers = { 'Cache-Control': 'private, no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PER_REQUEST = 50;

type NotifyResult = 'sent' | 'no_device' | 'failed' | 'paused';

type WaitlistRow = {
  user_id: string;
  requested_at: string;
  admitted_at: string | null;
  notified_at: string | null;
  notify_result: NotifyResult | null;
};

export const GET = defineRoute({
  name: '/api/admin/waitlist',
  auth: 'admin',
  handler: async () => {
    const db = getServiceClient();
    const unavailable = () => NextResponse.json({ error: '가입 대기 목록을 불러오지 못했어요.' }, { status: 503, headers });
    if (!db) return unavailable();
    // Waiting and admitted rows are read separately: one 500-row window over both hid new
    // applicants once 500 people had ever applied (2026-12-09 audit).
    const columns = 'user_id, requested_at, admitted_at, notified_at, notify_result';
    const [waitingRows, admittedRows, config, seats] = await Promise.all([
      db.from('signup_waitlist').select(columns).is('admitted_at', null)
        .order('requested_at', { ascending: true }).limit(500),
      db.from('signup_waitlist').select(columns).not('admitted_at', 'is', null)
        .order('admitted_at', { ascending: false }).limit(30),
      db.from('app_config').select('key, value').in('key', ['service_mode', 'invite_required', 'beta_max_users']),
      db.from('code_uses').select('id', { count: 'exact', head: true }).eq('context', 'signup'),
    ]);
    if (waitingRows.error || admittedRows.error || config.error || seats.error
      || !Array.isArray(waitingRows.data) || !Array.isArray(admittedRows.data)) return unavailable();
    const list = [...waitingRows.data, ...admittedRows.data] as WaitlistRow[];

    // 입장 알림을 받을 기기 수. 읽지 못하면 null(모름)로 둔다 — 0대라고 말하지 않는다.
    const devices = new Map<string, number>();
    let devicesKnown = true;
    if (list.length) {
      const found = await db.from('push_subscriptions').select('user_id').in('user_id', list.map(row => row.user_id));
      if (found.error) devicesKnown = false;
      else for (const row of (found.data ?? []) as { user_id: string }[]) devices.set(row.user_id, (devices.get(row.user_id) ?? 0) + 1);
    }
    const deviceCount = (userId: string) => devicesKnown ? devices.get(userId) ?? 0 : null;

    const settings = new Map(((config.data ?? []) as { key: string; value: string }[]).map(row => [row.key, row.value]));
    const rawMax = settings.get('beta_max_users');
    const max = typeof rawMax === 'string' && /^\d{1,7}$/.test(rawMax.trim()) ? Number.parseInt(rawMax.trim(), 10) : 0;

    return NextResponse.json({
      waiting: list.filter(row => !row.admitted_at)
        .map(row => ({ userId: row.user_id, requestedAt: row.requested_at, devices: deviceCount(row.user_id) })),
      admitted: list.filter(row => row.admitted_at)
        .sort((a, b) => Date.parse(b.admitted_at!) - Date.parse(a.admitted_at!))
        .slice(0, 30)
        .map(row => ({
          userId: row.user_id, requestedAt: row.requested_at, admittedAt: row.admitted_at,
          notifiedAt: row.notified_at, notifyResult: row.notify_result,
        })),
      seats: { used: seats.count ?? 0, max },
      serviceMode: settings.get('service_mode') ?? null,
      inviteRequired: settings.get('invite_required') ?? null,
    }, { headers });
  },
});

/** 처음 허용된 계정에 입장 알림을 보낸다. 결과를 대기 기록에 남긴다. */
async function notifyAdmitted(db: SupabaseClient, userId: string, appUrl: string): Promise<NotifyResult> {
  let result: NotifyResult;
  if (privateNotificationsPaused()) result = 'paused';
  else {
    const found = await db.from('push_subscriptions').select('user_id, endpoint, subscription, created_at').eq('user_id', userId);
    const devices = found.error ? null : groupDevicesByUser((found.data ?? []) as { user_id?: unknown }[]).get(userId) ?? [];
    if (!devices) result = 'failed';
    else if (!devices.length) result = 'no_device';
    else if (!configureWebPush()) result = 'failed';
    else {
      const delivery = await sendToDevices(db, userId, devices, JSON.stringify({
        title: '주비를 시작할 수 있어요',
        body: '기다려주셔서 고마워요. 지금 들어오면 바로 시작할 수 있어요.',
        url: appUrl,
        tag: 'joobi-admitted',
      }), { timeout: 10000, TTL: 86400 });
      result = delivery.sent > 0 ? 'sent' : delivery.expired === delivery.devices ? 'no_device' : 'failed';
    }
  }
  await db.from('signup_waitlist')
    .update({ notified_at: result === 'sent' ? new Date().toISOString() : null, notify_result: result })
    .eq('user_id', userId);
  return result;
}

export const POST = defineRoute({
  name: '/api/admin/waitlist',
  auth: 'admin',
  handler: async ({ req }) => {
    const body = await req.json().catch(() => null) as { userIds?: unknown } | null;
    const ids = Array.isArray(body?.userIds) ? [...new Set(body.userIds)] : [];
    if (!ids.length || ids.length > MAX_PER_REQUEST || !ids.every(id => typeof id === 'string' && UUID.test(id))) {
      return NextResponse.json({ error: `계정을 1~${MAX_PER_REQUEST}개 골라주세요.` }, { status: 400, headers });
    }
    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: '지금은 처리할 수 없어요. 잠시 후 다시 시도해주세요.' }, { status: 503, headers });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://joobi.kr';

    const results: Array<{ userId: string; ok: boolean; already?: boolean; error?: string; notify?: NotifyResult }> = [];
    // 정원을 순서대로 확인하도록 한 명씩 처리한다(신청 순서는 화면이 정한다).
    for (const userId of ids as string[]) {
      const { data, error } = await db.rpc('admit_waitlisted_user', { p_user_id: userId });
      if (error) {
        console.error('[admin/waitlist] admit failed', { code: error.code });
        results.push({ userId, ok: false, error: '처리하지 못했어요. 잠시 후 다시 시도해주세요.' });
        continue;
      }
      const outcome = (data ?? {}) as { admitted?: boolean; already?: boolean; error?: string };
      if (outcome.admitted !== true) {
        results.push({ userId, ok: false, error: outcome.error || '입장을 허용하지 못했어요.' });
        continue;
      }
      if (outcome.already) {
        results.push({ userId, ok: true, already: true });
        continue;
      }
      results.push({ userId, ok: true, notify: await notifyAdmitted(db, userId, appUrl) });
    }
    return NextResponse.json({ results }, { headers });
  },
});
