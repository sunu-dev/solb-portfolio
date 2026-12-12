import { getServiceClient } from '@/lib/supabaseServer';
import { withDeadline } from '@/lib/withDeadline';
import { telemetryWritesEnabled } from '@/lib/telemetryWrites';


/**
 * 서버 사이드 API 호출 로깅 (api_logs 테이블)
 * 외부 API(Finnhub, Yahoo, Google News 등) 호출 추적용
 */
export async function logServerApi(
  action: string,
  metadata?: Record<string, unknown>,
) {
  // 운영 배포에서만 기록 — 로컬·프리뷰 실행이 운영 지표를 오염시키지 않게 (telemetryWrites.ts).
  if (!telemetryWritesEnabled()) return;
  const supabase = getServiceClient();
  if (!supabase) return;
  try {
    await withDeadline(Promise.resolve(supabase.from('api_logs').insert({
      user_id: null,
      action,
      symbol: null,
      metadata: metadata || {},
    }).abortSignal(AbortSignal.timeout(1000))), 1000);
  } catch { /* silent */ }
}
