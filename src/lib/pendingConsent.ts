import type { SupabaseClient } from '@supabase/supabase-js';
import { AGE_GATE_VERSION } from '@/config/legalVersions';
import { AI_ADULT_CONSENT_TYPE } from '@/lib/aiAgeGate';

export const PENDING_CONSENT_KEY = 'solb_consent_pending';

/** DB가 저장 성공을 반환하기 전에는 동의 증거를 버리지 않는다. */
export async function persistPendingConsent(
  client: SupabaseClient,
  userId: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  signal?: AbortSignal,
): Promise<void> {
  const pending = storage.getItem(PENDING_CONSENT_KEY);
  if (!pending) return;
  let consent: { age_18_plus?: unknown; terms?: unknown; privacy?: unknown; ts?: unknown } | null;
  try {
    consent = JSON.parse(pending);
  } catch {
    // An unreadable draft cannot attest agreement. Continue to the server's consent records.
    return;
  }
  if (consent?.age_18_plus !== true
    || typeof consent.terms !== 'string' || !consent.terms.trim()
    || typeof consent.privacy !== 'string' || !consent.privacy.trim()
    || typeof consent.ts !== 'string' || !Number.isFinite(Date.parse(consent.ts))) return;
  const query = client.from('user_consents').upsert(
    [
      { user_id: userId, consent_type: AI_ADULT_CONSENT_TYPE, version: AGE_GATE_VERSION, agreed_at: consent.ts },
      { user_id: userId, consent_type: 'terms', version: consent.terms, agreed_at: consent.ts },
      { user_id: userId, consent_type: 'privacy', version: consent.privacy, agreed_at: consent.ts },
    ],
    { onConflict: 'user_id,consent_type,version', ignoreDuplicates: true },
  );
  const { error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error('consent persistence failed');
  // 저장 중 새 동의가 들어왔다면 그 기록은 지우지 않는다.
  if (storage.getItem(PENDING_CONSENT_KEY) === pending) storage.removeItem(PENDING_CONSENT_KEY);
}
