/**
 * 편집 모달의 저장값 계산 — 평균 매수가·수량·매수 환율.
 *
 * - 매수 환율은 사용자가 입력한 값만 저장한다. 비워 둔 칸을 현재 환율로 채우면 과거 매수 환율이 만들어져
 *   '저장만 했는데 환차익이 생기는' 거짓 손익이 된다. 현재 환율은 입력 칸의 예시로만 보여준다.
 * - 추가 매수의 평균 환율은 금액 가중이다: Σ(수량 × 단가 × 환율) / Σ(수량 × 단가).
 *   수량 가중은 비싸게 산 쪽의 환율을 덜 반영해 원화 원금이 달라진다
 *   (1주 $100@1,200 + 1주 $300@1,600 → 원금 600,000원 = $400 × 1,500).
 */
export interface EditPositionInput {
  avgCost: string;
  shares: string;
  purchaseRate: string;
  addBuyPrice: string;
  addBuyShares: string;
  addBuyRate: string;
  /** 달러로 매입가를 기록하는 종목(미국 종목)인지 */
  usdCost: boolean;
}

export interface EditPosition {
  avgCost: number;
  shares: number;
  /** undefined면 저장하지 않는다(빈 값 유지). */
  purchaseRate: number | undefined;
  added: boolean;
  /** 추가 매수 미리보기에 그대로 쓰는 안내. 저장값과 같은 규칙에서 나온다. */
  rateNote: 'weighted' | 'old-rate-missing' | 'first-buy' | null;
  error: string | null;
}

const num = (value: string) => {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function editPosition(input: EditPositionInput): EditPosition {
  const oldCost = num(input.avgCost), oldShares = num(input.shares);
  const addPrice = num(input.addBuyPrice), addShares = num(input.addBuyShares);
  const enteredRate = num(input.purchaseRate), enteredAddRate = num(input.addBuyRate);
  const oldRate = input.usdCost && enteredRate > 0 ? enteredRate : undefined;
  const addRate = input.usdCost && enteredAddRate > 0 ? enteredAddRate : undefined;
  const added = addPrice > 0 && addShares > 0;
  if (!added) {
    return { avgCost: oldCost, shares: oldShares, purchaseRate: oldRate, added, rateNote: null, error: null };
  }
  if (oldShares > 0 && !(oldCost > 0)) {
    return { avgCost: oldCost, shares: oldShares, purchaseRate: oldRate, added, rateNote: null,
      error: '기존 평균 매수 단가를 먼저 입력해주세요. 그래야 추가 매수 후 평균을 계산할 수 있어요.' };
  }
  const shares = oldShares + addShares;
  const oldAmount = oldCost * oldShares, addAmount = addPrice * addShares;
  const avgCost = (oldAmount + addAmount) / shares;
  if (!input.usdCost) {
    return { avgCost, shares, purchaseRate: undefined, added, rateNote: null, error: null };
  }
  if (!(oldAmount > 0)) {
    return { avgCost, shares, purchaseRate: addRate, added, rateNote: 'first-buy', error: null };
  }
  if (oldRate === undefined) {
    return { avgCost, shares, purchaseRate: undefined, added, rateNote: 'old-rate-missing', error: null };
  }
  if (addRate === undefined) {
    return { avgCost, shares, purchaseRate: oldRate, added, rateNote: null,
      error: '추가로 산 날의 환율을 입력해주세요. 기존 매수 환율과 합쳐 평균 환율을 계산해요.' };
  }
  const purchaseRate = (oldAmount * oldRate + addAmount * addRate) / (oldAmount + addAmount);
  return { avgCost, shares, purchaseRate, added, rateNote: 'weighted', error: null };
}
