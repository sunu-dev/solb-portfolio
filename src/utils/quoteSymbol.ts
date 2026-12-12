/**
 * 공개 시세 라우트(/api/kr-quote, /api/candle)가 Yahoo로 넘기기 전에 받는 심볼 형식.
 * 형식이 아닌 값은 외부 호출 없이 400으로 돌려보낸다(경로 조작·임의 요청 방지). 대문자로 맞춘 값을 돌려준다.
 */
/** 한국 종목코드 6자리(신형 영숫자 코드 0193W0 포함), 접미사 .KS/.KQ 선택. */
const KOREAN_CODE = /^[0-9][0-9A-Z]{5}(?:\.(?:KS|KQ))?$/;
/** /api/kr-quote가 함께 받는 지표: 지수(^KS11·^KQ11), 환율(USDKRW=X), 선물(CL=F). */
const MACRO = /^(?:\^[A-Z0-9]{2,10}|[A-Z]{6}=X|[A-Z]{1,3}=F)$/;
/** 미국 티커(BRK.B·BRK-B 포함)와 거래소 접미사가 붙은 해외 티커. */
const GENERAL_TICKER = /^[A-Z0-9]{1,10}(?:[.-][A-Z0-9]{1,4})?$/;

const normalize = (value: string | null | undefined) => (value ?? '').trim().toUpperCase();

export function parseKrQuoteSymbol(value: string | null | undefined): string | null {
  const symbol = normalize(value);
  return symbol.length <= 16 && (KOREAN_CODE.test(symbol) || MACRO.test(symbol)) ? symbol : null;
}

export function parseCandleSymbol(value: string | null | undefined): string | null {
  const symbol = normalize(value);
  return symbol.length <= 16 && (KOREAN_CODE.test(symbol) || MACRO.test(symbol) || GENERAL_TICKER.test(symbol)) ? symbol : null;
}
