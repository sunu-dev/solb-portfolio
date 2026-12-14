import type { SupabaseClient } from '@supabase/supabase-js';
import { AGE_GATE_VERSION, TERMS_VERSION, PRIVACY_ACCEPTED_VERSIONS } from '@/config/legalVersions';
import { AI_ADULT_CONSENT_TYPE } from '@/lib/aiAgeGate';
import { persistPendingConsent } from '@/lib/pendingConsent';
import { readAccountAccess } from '@/lib/accountAccessRead';

export type SignupConsentType = typeof AI_ADULT_CONSENT_TYPE | 'terms' | 'privacy';
export interface SignupRequirements {
  status: 'eligible' | 'required' | 'error';
  missing: SignupConsentType[];
}

/** Only a completed write followed by a current-version read may open the gate. */
export async function resolveSignupRequirements(
  client: SupabaseClient,
  userId: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  signal?: AbortSignal,
): Promise<SignupRequirements> {
  try {
    await persistPendingConsent(client, userId, storage, signal);
    if (signal?.aborted) return { status: 'error', missing: [] };
    const { data, error } = await readAccountAccess(childSignal => client.from('user_consents')
      .select('consent_type,version').eq('user_id', userId)
      .in('consent_type', [AI_ADULT_CONSENT_TYPE, 'terms', 'privacy'])
      .retry(false).abortSignal(childSignal), signal);
    if (error || !data) return { status: 'error', missing: [] };
    // 처리방침은 수집 범위가 그대로인 개정이면 이전 버전 동의도 인정한다(PRIVACY_ACCEPTED_VERSIONS).
    const required: [SignupConsentType, readonly string[]][] = [
      [AI_ADULT_CONSENT_TYPE, [AGE_GATE_VERSION]],
      ['terms', [TERMS_VERSION]],
      ['privacy', PRIVACY_ACCEPTED_VERSIONS],
    ];
    const missing = required.filter(([type, versions]) => !data.some(row =>
      row.consent_type === type && versions.includes(row.version))).map(([type]) => type);
    return { status: missing.length ? 'required' : 'eligible', missing };
  } catch {
    return { status: 'error', missing: [] };
  }
}

export async function resolveSignupEligibility(
  client: SupabaseClient,
  userId: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
): Promise<SignupRequirements['status']> {
  return (await resolveSignupRequirements(client, userId, storage)).status;
}
