/**
 * OCR 서버 실행 조건.
 *
 * 공개 UI 플래그(NEXT_PUBLIC_OCR_ENABLED)와 제공자 선택(OCR_PROVIDER=anthropic)이 모두 맞을 때만
 * 이미지를 외부 AI로 전송한다. 어느 한 값이라도 없거나 오타가 나면 닫힌다.
 *
 * 2026-12-02: 무료 Gemini(전송 내용이 제품 개선·검토에 쓰일 수 있음)에서 Anthropic API로 전환.
 * 예전 GEMINI_PAID_SERVICE 플래그로는 더 이상 열리지 않는다.
 */
export function isOcrProviderEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.NEXT_PUBLIC_OCR_ENABLED === 'true'
    && env.OCR_PROVIDER === 'anthropic';
}
