/**
 * 이 브라우저(기기)의 웹 푸시 켜기·끄기 — 화면 공통 (2026-12-03).
 *
 * 푸시는 기기마다 따로 켠다. 서버는 기기(브라우저 푸시 주소 endpoint)마다 한 행을 두고 계정의 기기 전체에 보낸다.
 * 예전에는 계정당 한 행을 덮어써, 휴대폰과 컴퓨터에서 모두 켜도 마지막에 켠 기기만 알림을 받았다.
 *
 * - 켜기: 권한 → 서비스 워커 → 브라우저 구독 → 서버 저장. 서버 저장까지 끝나야 '켜짐'이다.
 * - 끄기: 서버에서 이 기기 행을 지운 뒤 브라우저 구독을 끊는다. 서버에서 못 지우면 끄지 않은 것으로 돌려준다.
 * - 로그아웃: 이 기기로 그 계정의 알림이 계속 오지 않게 한다. 로그아웃 자체는 막지 않는다.
 * - 다시 맞추기: 페이지를 열 때 이 브라우저에 구독이 있으면 지금 계정의 기기로 한 번 다시 저장한다
 *   (예전 방식에서 덮어써진 기기, 다른 계정에 묶여 있던 기기를 바로잡는다).
 */

export type PushSetup = 'subscribed' | 'denied' | 'unsupported' | 'failed';

export function browserPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** 활성 서비스 워커. 개발 서버는 서비스 워커를 등록하지 않아 null이다(useNotification과 같은 규칙). */
async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  const existing = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (!existing) {
    if (process.env.NODE_ENV !== 'production') return null;
    try { await navigator.serviceWorker.register('/sw.js'); } catch { return null; }
  }
  return withTimeout<ServiceWorkerRegistration | null>(navigator.serviceWorker.ready, 10_000, null);
}

export async function currentBrowserSubscription(): Promise<PushSubscription | null> {
  if (!browserPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

export async function saveBrowserSubscription(subscription: PushSubscription, accessToken: string): Promise<boolean> {
  try {
    const response = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function deleteDevice(endpoint: string, accessToken: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ endpoint }),
      signal,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** 이 기기에서 푸시를 켠다. 서버에 저장까지 끝나야 subscribed다. */
export async function enableBrowserPush(accessToken: string): Promise<PushSetup> {
  if (!browserPushSupported()) return 'unsupported';
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission().catch(() => 'default' as NotificationPermission);
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'failed';
  const registration = await readyRegistration();
  if (!registration) return 'failed';
  try {
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const keyResponse = await fetch('/api/push/vapid-key');
      if (!keyResponse.ok) return 'failed';
      const { publicKey } = await keyResponse.json() as { publicKey?: string };
      if (!publicKey) return 'failed';
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    return await saveBrowserSubscription(subscription, accessToken) ? 'subscribed' : 'failed';
  } catch {
    return 'failed';
  }
}

/** 이 기기에서만 푸시를 끈다. 서버에서 지우지 못하면 false(브라우저 구독도 그대로 둬서 다시 시도할 수 있다). */
export async function disableBrowserPush(accessToken: string | null): Promise<boolean> {
  const subscription = await currentBrowserSubscription();
  if (!subscription) return true;
  if (accessToken && !await deleteDevice(subscription.endpoint, accessToken)) return false;
  try { await subscription.unsubscribe(); } catch { /* 서버에서는 지웠다 — 이 기기로는 더 보내지 않는다 */ }
  return true;
}

/**
 * 로그아웃·계정 전환·탈퇴 직전: 이 기기로 그 계정의 알림이 계속 오지 않게 한다.
 * 서버 행을 지우지 못해도 브라우저 구독을 끊으면 푸시 서비스가 410을 돌려주고 다음 발송 때 행이 정리된다.
 * 시간을 정해 두어 로그아웃을 막지 않는다.
 */
export async function releaseBrowserPushOnSignOut(accessToken: string | null, timeoutMs = 2500): Promise<void> {
  const subscription = await withTimeout(currentBrowserSubscription(), 1500, null);
  if (!subscription) return;
  if (accessToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try { await deleteDevice(subscription.endpoint, accessToken, controller.signal); }
    finally { clearTimeout(timer); }
  }
  await withTimeout(subscription.unsubscribe(), 1500, false);
}

const resyncedThisPage = new Set<string>();

/** 이 브라우저에 구독이 있으면 지금 계정의 기기로 다시 저장한다. 페이지를 열 때 계정·기기마다 한 번. */
export async function resyncBrowserPush(accessToken: string, userId: string): Promise<boolean> {
  if (!browserPushSupported() || Notification.permission !== 'granted') return false;
  const subscription = await currentBrowserSubscription();
  if (!subscription) return false;
  const key = `${userId}\n${subscription.endpoint}`;
  if (resyncedThisPage.has(key)) return true;
  resyncedThisPage.add(key);
  const saved = await saveBrowserSubscription(subscription, accessToken);
  if (!saved) resyncedThisPage.delete(key);
  return saved;
}
