import type { SupabaseClient } from '@supabase/supabase-js';
import { withAbortDeadline } from '@/lib/withAbortDeadline';

/**
 * 베타 정원 — 관리자 화면 '베타 최대 인원'(app_config.beta_max_users, 0 = 무제한).
 *
 * 2026-11-27 점검: 화면에서 저장만 되고 어디서도 집행하지 않았다.
 * 베타·대기자 모드에서 새 초대 코드 등록(가입 사용 기록 code_uses.context='signup')을 이 수까지만 받는다.
 * 탈퇴하면 그 계정의 사용 기록도 지워져 자리가 돌아온다. 동시에 마지막 자리를 두 명이 등록하면 한 명 넘칠 수 있다.
 * 오픈 모드에서는 적용하지 않는다. 이미 가입 기록이 있는 계정의 재시도는 정원과 무관하게 통과시킨다.
 */
export type BetaSeat = 'ok' | 'full' | 'unavailable';
const READ_DEADLINE_MS = 3000;

export async function betaSeatCheck(client: SupabaseClient, userId: string): Promise<BetaSeat> {
  try {
    const { data, error } = await withAbortDeadline(signal => client
      .from('app_config').select('key, value').in('key', ['service_mode', 'beta_max_users']).abortSignal(signal),
    READ_DEADLINE_MS);
    if (error || !Array.isArray(data)) return 'unavailable';
    const config = new Map((data as { key: string; value: unknown }[]).map(row => [row.key, row.value]));
    const mode = config.get('service_mode');
    if (mode !== 'beta' && mode !== 'waitlist') return 'ok';
    const raw = config.get('beta_max_users');
    const max = typeof raw === 'string' && /^\d{1,7}$/.test(raw.trim()) ? Number.parseInt(raw.trim(), 10) : 0;
    if (max <= 0) return 'ok';

    const mine = await withAbortDeadline(signal => client.from('code_uses').select('id')
      .eq('used_by', userId).eq('context', 'signup').limit(1).abortSignal(signal).maybeSingle(), READ_DEADLINE_MS);
    if (mine.error) return 'unavailable';
    if (mine.data) return 'ok';

    const taken = await withAbortDeadline(signal => client.from('code_uses')
      .select('id', { count: 'exact', head: true }).eq('context', 'signup').abortSignal(signal), READ_DEADLINE_MS);
    if (taken.error || typeof taken.count !== 'number') return 'unavailable';
    return taken.count >= max ? 'full' : 'ok';
  } catch {
    return 'unavailable';
  }
}
