import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ALERT_PREFS, normalizeAlertPrefs, type AlertPrefs } from '@/utils/alertPrefs';

/**
 * 푸시 크론이 발송 전에 읽는 계정별 알림 설정(`notification_preferences`).
 *
 * 읽기에 실패하면(표 없음 포함) ok:false를 돌려준다. 크론은 그 실행에서 아무것도 보내지 않는다 —
 * 끈 알림을 기본값(모두 켬)으로 착각해 보내는 것보다 한 번 늦는 편이 낫다.
 * 행이 없는 사용자는 기본값(모두 켬)이다.
 */
export type AlertPrefsLoad =
  | { ok: true; get: (userId: string) => AlertPrefs }
  | { ok: false; error: unknown };

const CHUNK = 200;

export async function loadAlertPrefsForUsers(db: SupabaseClient, userIds: string[]): Promise<AlertPrefsLoad> {
  const unique = [...new Set(userIds)];
  const prefs = new Map<string, AlertPrefs>();
  try {
    for (let start = 0; start < unique.length; start += CHUNK) {
      const ids = unique.slice(start, start + CHUNK);
      const { data, error } = await db.from('notification_preferences')
        .select('user_id, categories, quiet_hours')
        .in('user_id', ids)
        .limit(ids.length);
      if (error || !Array.isArray(data)) return { ok: false, error: error ?? new Error('notification_preferences: no data') };
      for (const row of data as Array<{ user_id?: unknown; categories?: unknown; quiet_hours?: unknown }>) {
        if (typeof row.user_id !== 'string') continue;
        prefs.set(row.user_id, normalizeAlertPrefs({ categories: row.categories, quietHours: row.quiet_hours }));
      }
    }
  } catch (error) {
    return { ok: false, error };
  }
  return { ok: true, get: userId => prefs.get(userId) ?? DEFAULT_ALERT_PREFS };
}
