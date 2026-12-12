/**
 * 운영 관측 테이블(api_calls·api_logs) 쓰기 허용 여부 — 서버 전용.
 *
 * 로컬 `next start`·`next dev`·프리뷰 배포도 운영 Supabase를 쓰기 때문에, 막지 않으면 운영 지표가 오염된다
 * (2026-12-12 운영 점검: 최근 48시간 api_calls 행의 85%가 localhost에서 온 기록).
 * Vercel 운영 배포(VERCEL_ENV=production)에서만 기록한다. 시험 등에서 일부러 기록해야 하면
 * JOOBI_RECORD_TELEMETRY=1 로 명시적으로 켠다.
 *
 * 레이트리밋 읽기(api_calls 개수 세기)는 막지 않는다. 로컬에서는 기록이 없으니 공유 원장 한도는 사실상
 * 프로세스 안 입장 한도(reserveAdmission)만 적용된다.
 */
export function telemetryWritesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === 'production' || env.JOOBI_RECORD_TELEMETRY === '1';
}
