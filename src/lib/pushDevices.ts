import webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 계정 하나가 여러 기기에서 받는 웹 푸시 — 서버 발송 공통 (2026-12-03).
 *
 * 예전에는 push_subscriptions가 계정당 1행(UNIQUE user_id)이라 마지막에 켠 기기 하나만 알림을 받았다.
 * 이제 기기(브라우저 푸시 주소 endpoint)마다 1행이고(migration 20261203000100), 발송하는 곳은 모두 이 모듈로
 * 그 계정의 기기 전체에 보낸다: 이상 알림(check-alerts), 아침·마감 요약(digestDelivery), 월말 D-3, 가입 대기 입장 안내.
 *
 * 만료(404·410)된 기기는 그 주소의 행만 지운다. 같은 계정의 다른 기기와 새로 바뀐 구독은 건드리지 않는다.
 */

export interface PushDevice {
  endpoint: string;
  subscription: webpush.PushSubscription;
  createdAt: string | null;
}

export type DeviceOutcome = 'sent' | 'expired' | 'retryable' | 'rejected' | 'unknown';

export interface FanOutResult {
  devices: number;
  sent: number;
  expired: number;
  /** 429·5xx — 다시 보내면 될 수 있다. */
  retryable: number;
  /** 그 밖의 상태 코드(400·403·413 등) — 다시 보내도 같다. */
  rejected: number;
  /** 상태 코드 없이 끊김(시간 초과 등) — 이미 도착했을 수 있다. */
  unknown: number;
  firstErrorCode?: number;
  firstErrorMessage?: string;
}

type DeviceRow = { user_id?: unknown; endpoint?: unknown; subscription?: unknown; created_at?: unknown };

export function toPushDevice(row: DeviceRow): PushDevice | null {
  const subscription = row.subscription as { endpoint?: unknown } | null | undefined;
  if (!subscription || typeof subscription !== 'object') return null;
  const endpoint = typeof row.endpoint === 'string' && row.endpoint
    ? row.endpoint
    : typeof subscription.endpoint === 'string' ? subscription.endpoint : '';
  if (!endpoint) return null;
  return {
    endpoint,
    subscription: subscription as webpush.PushSubscription,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
  };
}

/** user_id → 그 계정의 기기 목록. 같은 주소는 한 번만 넣는다. */
export function groupDevicesByUser(rows: readonly DeviceRow[]): Map<string, PushDevice[]> {
  const byUser = new Map<string, PushDevice[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (typeof row.user_id !== 'string' || !row.user_id) continue;
    const device = toPushDevice(row);
    if (!device || seen.has(device.endpoint)) continue;
    seen.add(device.endpoint);
    const list = byUser.get(row.user_id) ?? [];
    list.push(device);
    byUser.set(row.user_id, list);
  }
  return byUser;
}

/**
 * 그 계정이 처음 푸시를 켠 시각 — 신규 유저 7일 ramp-up 기준(정책 §3.1).
 * 기기를 하나 더 켰다고 ramp-up을 다시 시작하지 않도록 가장 이른 값을 쓴다.
 */
export function earliestDeviceAt(devices: readonly PushDevice[]): string | null {
  let earliest: string | null = null;
  for (const device of devices) {
    if (!device.createdAt || !Number.isFinite(Date.parse(device.createdAt))) continue;
    if (!earliest || Date.parse(device.createdAt) < Date.parse(earliest)) earliest = device.createdAt;
  }
  return earliest;
}

export function classifyPushError(error: unknown): { outcome: Exclude<DeviceOutcome, 'sent'>; code?: number; message: string } {
  const raw = (error as { statusCode?: unknown } | null)?.statusCode;
  const code = typeof raw === 'number' ? raw : undefined;
  const message = error instanceof Error ? error.message : String(error);
  if (code === 404 || code === 410) return { outcome: 'expired', code, message };
  if (code === 429 || (code !== undefined && code >= 500)) return { outcome: 'retryable', code, message };
  if (code !== undefined) return { outcome: 'rejected', code, message };
  return { outcome: 'unknown', message };
}

/** VAPID 키가 있으면 설정하고 true. 없으면 보낼 수 없다. */
export function configureWebPush(): boolean {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(process.env.VAPID_EMAIL || 'mailto:admin@joobi.kr', publicKey, privateKey);
  return true;
}

type SendFn = (subscription: webpush.PushSubscription, payload: string, options?: webpush.RequestOptions) => Promise<unknown>;

/**
 * 한 계정의 모든 기기에 같은 알림을 보낸다. 기기마다 결과를 세고, 만료된 기기의 행만 지운다.
 * 행 삭제가 실패해도 결과는 그대로 돌려준다(다음 발송에서 다시 만료로 처리된다).
 */
export async function sendToDevices(
  db: SupabaseClient,
  userId: string,
  devices: readonly PushDevice[],
  payload: string,
  options?: webpush.RequestOptions,
  send: SendFn = (subscription, body, opts) => webpush.sendNotification(subscription, body, opts),
): Promise<FanOutResult> {
  const result: FanOutResult = { devices: devices.length, sent: 0, expired: 0, retryable: 0, rejected: 0, unknown: 0 };
  const outcomes = await Promise.all(devices.map(async device => {
    try {
      await send(device.subscription, payload, options);
      return { device, outcome: 'sent' as const };
    } catch (error) {
      return { device, ...classifyPushError(error) };
    }
  }));
  const expired: string[] = [];
  for (const outcome of outcomes) {
    result[outcome.outcome]++;
    if (outcome.outcome === 'expired') expired.push(outcome.device.endpoint);
    if (outcome.outcome !== 'sent' && result.firstErrorMessage === undefined) {
      result.firstErrorCode = outcome.code;
      result.firstErrorMessage = outcome.message;
    }
  }
  if (expired.length) {
    try {
      const { error } = await db.from('push_subscriptions').delete().eq('user_id', userId).in('endpoint', expired);
      if (error) console.warn('[push] expired device cleanup failed', { code: (error as { code?: string }).code });
    } catch { /* 다음 발송에서 다시 만료로 처리된다 */ }
  }
  return result;
}

/** 이 정도 기기를 넘으면 가장 오래 갱신되지 않은 기기부터 정리한다. */
export const MAX_PUSH_DEVICES_PER_USER = 10;
