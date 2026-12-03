/**
 * 관리자 가입 대기 화면 — 처리 결과 요약 (2026-12-03).
 * 허용·이미 가능·실패를 나눠 말하고, 실패 이유(예: 정원이 참)를 숨기지 않는다.
 */
export type NotifyResult = 'sent' | 'no_device' | 'failed' | 'paused';
export interface AdmitResult { userId: string; ok: boolean; already?: boolean; error?: string; notify?: NotifyResult }

export function summarizeAdmitResults(results: AdmitResult[]): string {
  const admitted = results.filter(result => result.ok && !result.already).length;
  const already = results.filter(result => result.ok && result.already).length;
  const failed = results.filter(result => !result.ok);
  const parts = [] as string[];
  if (admitted) parts.push(`${admitted}명 입장을 허용했어요`);
  if (already) parts.push(`${already}명은 이미 들어올 수 있었어요`);
  if (failed.length) parts.push(`${failed.length}명은 허용하지 못했어요 — ${failed[0].error || '다시 시도해주세요.'}`);
  return parts.join(' · ') || '처리한 계정이 없어요.';
}
