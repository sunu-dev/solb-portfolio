import type { StockItem } from '@/config/constants';

/**
 * 체험 샘플로도 '내 종목과 연결된 설명'을 보여주기 위한 선택.
 *
 * 2026-12-02 초보자 여정 점검: 샘플로 둘러보면 리포트가 "직접 연결된 보유 종목은 확인되지 않았어요",
 * "샘플 종목은 실제 보유로 연결하지 않아요"만 보여줘, 주비의 핵심(시장 변화가 내 종목에 닿는 길)을 체험할 수 없었다.
 *
 * 규칙: 실제 종목이 하나라도 있으면 샘플은 쓰지 않는다(지금과 같음). 실제 종목이 없고 샘플만 있을 때만
 * 샘플을 연결에 쓰고 `sample: true`로 알린다 — 화면은 반드시 '체험용 샘플 종목' 기준이라고 밝힌다.
 * 저장·동기화·알림에는 쓰지 않는다(표시 전용).
 */
export function withSampleFallback(stocks: StockItem[]): { stocks: StockItem[]; sample: boolean } {
  const real = stocks.filter(stock => !stock.demo);
  if (real.length > 0) return { stocks: real, sample: false };
  const demo = stocks.filter(stock => stock.demo);
  return demo.length > 0 ? { stocks: demo.map(stock => ({ ...stock, demo: false })), sample: true } : { stocks: [], sample: false };
}
