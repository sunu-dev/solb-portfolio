/**
 * OCR 공개 UI 플래그.
 *
 * 증권사 화면은 학습에 쓰이지 않는 Anthropic API로만 읽는다(2026-12-02 무료 Gemini에서 전환).
 * 켜려면 Vercel에서 NEXT_PUBLIC_OCR_ENABLED=true와 OCR_PROVIDER=anthropic을 함께 설정하고 재배포한다
 * (서버 조건은 src/lib/ocrAvailability.ts).
 */
export const OCR_UI_ENABLED = process.env.NEXT_PUBLIC_OCR_ENABLED === 'true';

export const OCR_DISABLED_COPY = {
  title: '스크린샷 가져오기는 준비 중이에요.',
  detail: '개인정보 보호 기준을 충족한 AI 처리 환경을 준비하고 있어요. 지금은 종목을 직접 추가해주세요.',
} as const;
