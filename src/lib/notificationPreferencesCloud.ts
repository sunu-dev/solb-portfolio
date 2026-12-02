import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_ALERT_PREFS, getAlertPrefs, getAlertPrefsOwner, isDefaultAlertPrefs, normalizeAlertPrefs, setAlertPrefs,
  type AlertPrefs,
} from '@/utils/alertPrefs';
import { withDeadline } from './withDeadline';

/**
 * 알림 설정의 계정 저장(`notification_preferences`, 본인 행 RLS).
 * 서버 푸시 크론이 같은 행을 읽어 꺼진 알림을 거른다. 실패를 성공처럼 돌려주지 않는다.
 */
async function preferencesRequest<T>(request: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController();
  try { return await withDeadline(Promise.resolve(request(controller.signal)), 6000); }
  finally { controller.abort(); }
}

/** 행이 없으면 null(기본값 사용). 읽기 실패는 예외. */
export async function readCloudAlertPrefs(client: SupabaseClient, owner: string): Promise<AlertPrefs | null> {
  const { data, error } = await preferencesRequest(signal => client.from('notification_preferences')
    .select('categories, quiet_hours').eq('user_id', owner).abortSignal(signal).maybeSingle());
  if (error) throw new Error('alert_prefs_read_failed');
  if (!data) return null;
  const row = data as { categories?: unknown; quiet_hours?: unknown };
  return normalizeAlertPrefs({ categories: row.categories, quietHours: row.quiet_hours });
}

/** 저장 성공 여부. 한 행이 실제로 쓰였을 때만 true. */
export async function writeCloudAlertPrefs(client: SupabaseClient, owner: string, prefs: AlertPrefs): Promise<boolean> {
  try {
    const { data, error } = await preferencesRequest(signal => client.from('notification_preferences')
      .upsert({
        user_id: owner,
        categories: prefs.categories,
        quiet_hours: prefs.quietHours,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' })
      .select('user_id').abortSignal(signal));
    return !error && Array.isArray(data) && data.length === 1;
  } catch {
    return false;
  }
}

export type AlertPrefsSync =
  | { ok: true; prefs: AlertPrefs }
  /** 계정 값을 확인하지 못했다. 화면은 이 기기 사본을 보여주고, 다음 저장 전에 다시 확인한다. */
  | { ok: false; prefs: AlertPrefs };

/**
 * 로그인 사용자의 계정 값과 이 기기 사본을 맞춘다.
 * - 계정 행이 있으면 계정 값이 기준이다.
 * - 계정 행이 없고 이 기기 사본이 비로그인 때 값이거나 같은 계정 값이며 기본값과 다르면 한 번 올린다
 *   (서버 저장 이전에 이 기기에서만 꺼 둔 알림을 서버 크론에도 반영).
 * - 다른 계정의 사본은 올리지 않고 기본값으로 되돌린다.
 */
export async function syncAlertPrefsForOwner(client: SupabaseClient, owner: string): Promise<AlertPrefsSync> {
  let cloud: AlertPrefs | null;
  try { cloud = await readCloudAlertPrefs(client, owner); }
  catch { return { ok: false, prefs: getAlertPrefs() }; }
  if (cloud) {
    setAlertPrefs(cloud, owner);
    return { ok: true, prefs: cloud };
  }
  const localOwner = getAlertPrefsOwner();
  const local = localOwner && localOwner !== owner ? DEFAULT_ALERT_PREFS : getAlertPrefs();
  if (isDefaultAlertPrefs(local)) {
    setAlertPrefs(DEFAULT_ALERT_PREFS, owner);
    return { ok: true, prefs: DEFAULT_ALERT_PREFS };
  }
  if (!await writeCloudAlertPrefs(client, owner, local)) return { ok: false, prefs: local };
  setAlertPrefs(local, owner);
  return { ok: true, prefs: local };
}
