/** 소개 화면과 첫 안내가 함께 쓰는 "종목 고르기" 값. */
export interface StockPick { symbol: string; name: string }

/** 처음 보는 사람도 아는 종목. 추천이 아니라 고르기 쉬운 예시다(화면에 그렇게 적는다). */
export const EXAMPLE_PICKS: StockPick[] = [
  { symbol: '005930.KS', name: '삼성전자' }, { symbol: '000660.KS', name: 'SK하이닉스' }, { symbol: '005380.KS', name: '현대차' },
  { symbol: 'NVDA', name: '엔비디아' }, { symbol: 'TSLA', name: '테슬라' }, { symbol: 'AAPL', name: '애플' },
];
/** 한 번에 한 장으로 볼 수 있는 종목 수. */
export const MAX_STOCK_PICKS = 4;

export function hasPick(picks: readonly StockPick[], symbol: string): boolean {
  return picks.some(pick => pick.symbol === symbol);
}

/** 이미 골랐으면 빼고, 아니면 더한다. 한도를 넘으면 그대로 둔다. */
export function togglePick(picks: StockPick[], pick: StockPick): StockPick[] {
  if (hasPick(picks, pick.symbol)) return picks.filter(item => item.symbol !== pick.symbol);
  return picks.length >= MAX_STOCK_PICKS ? picks : [...picks, pick];
}
