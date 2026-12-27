import { SECURITIES_TRANSACTION_TAX_2026 } from '@/config/taxRates';
import { withEulReul } from '@/utils/koreanJosa';
import { moneyText, percentText, priceText, sharesText, signText, trendOf, type Currency, type Trend } from './amounts';
import { EMPTY_ANSWER, NOT_YET, strong, type AnswerRow, type CalculatorAnswer } from './answer';

/** 수익률 계산(/calculators/return). 숫자를 정하는 함수와 그 숫자를 말로 적는 함수를 나눠 둔다. */
export interface ReturnInput {
  /** 산 가격 */ bought: number;
  /** 가진 주식 수 */ owned: number;
  /** 지금 가격 */ price: number;
  /** 살 때와 팔 때 한 번씩 내는 수수료(%) */ fee: number;
  /** 팔 때 내는 증권거래세(%). 미국 주식에는 없다. */ tax: number;
}

/** 코스피는 농어촌특별세를 더한 세율이고, 코스닥과 같다. */
export const SALE_TAX_PERCENT = SECURITIES_TRANSACTION_TAX_2026.kospiWithRuralTax * 100;

/** 화면을 처음 열었을 때 적혀 있는 숫자. 거래세만 실제 세율이고 나머지는 지어냈다. */
export const RETURN_EXAMPLE: Record<Currency, ReturnInput> = {
  krw: { bought: 70_000, owned: 10, price: 84_000, fee: 0.015, tax: SALE_TAX_PERCENT },
  usd: { bought: 150, owned: 10, price: 180, fee: 0.1, tax: 0 },
};

export interface Returns {
  trend: Trend;
  /** 산 가격에서 움직인 폭. 0.2면 20% 올랐다. */ ratio: number;
  /** 지금 가격에서 본전까지의 폭 */ back: number;
  cost: number;
  worth: number;
  gain: number;
  /** 지금 팔아 수수료와 거래세를 뺀 이익(+)이나 손실(−) */ net: number;
}

/** 빈칸이 있으면 null. 수수료와 거래세는 비어 있으면 0으로 본다. */
export function returnsOf({ bought, owned, price, fee, tax }: ReturnInput): Returns | null {
  if (!(bought > 0 && owned > 0 && price > 0)) return null;
  const cost = bought * owned, worth = price * owned, gain = worth - cost, charges = ((cost + worth) * fee + worth * tax) / 100;
  return { trend: trendOf(bought, price), ratio: price / bought - 1, back: bought / price - 1, cost, worth, gain, net: gain - charges };
}

/** 화면에 적히는 가장 작은 돈: 1원, 1센트. */
const SMALLEST: Record<Currency, number> = { krw: 1, usd: 0.01 };
/** 미국 주식을 팔 때는 증권거래세가 없어 수수료만 뺀다. */
const charged = (currency: Currency) => (currency === 'krw' ? '수수료와 거래세' : '수수료');

function rows({ trend, back, cost, worth, net }: Returns, currency: Currency): AnswerRow[] {
  const smallest = SMALLEST[currency], step = worth * 0.01, even = Math.abs(net) < smallest / 2;
  return [
    {
      label: `지금 팔면, ${withEulReul(charged(currency))} 빼고`,
      value: even ? moneyText(0, currency) : `${moneyText(net, currency)} (${percentText(net / cost)})`,
      change: even ? '본전이에요' : net > 0 ? '이익이에요' : '손실이에요',
    },
    {
      label: { same: '본전까지', up: '본전까지 남은 여유', down: '본전까지 올라야 하는 폭' }[trend],
      value: trend === 'same' ? '지금이 본전' : percentText(back),
      change: { same: '', up: '내리면 본전이에요', down: '오르면 본전이에요' }[trend],
    },
    { label: '가격이 1% 움직일 때마다', value: step < smallest ? `${moneyText(smallest, currency)} 미만` : moneyText(step, currency), change: '바뀌어요' },
  ];
}

/** 오르내린 폭과 되돌아갈 폭은 기준 가격이 달라 서로 다르다. 조금 움직였을 때는 같은 숫자로 적혀서 다르다고 말하지 않는다. */
function caption(input: ReturnInput, { trend, ratio, back }: Returns, currency: Currency): string {
  const up = trend === 'up', change = percentText(ratio), home = percentText(back), alike = change === home;
  return `산 가격에서 ${change} ${up ? '올라왔고' : '내려왔고'}, 지금 가격에서 ${alike ? '그만큼' : home} ${up ? '내려가면' : '올라가면'} 본전이에요. ${alike
    ? '조금 움직였을 때는 두 퍼센트가 거의 같고, 크게 움직일수록 벌어져요.'
    : `같은 ${priceText(input.price - input.bought, currency)}인데 출발하는 가격이 달라서 퍼센트도 달라요.`}`;
}

export function returnAnswer(input: ReturnInput, currency: Currency): CalculatorAnswer {
  const result = returnsOf(input);
  if (!result) return { ...EMPTY_ANSWER, caption: '숫자를 적으면 길이 그려져요.' };
  const { trend, ratio, gain } = result, up = trend === 'up', change = percentText(ratio);
  const alt = `산 가격 ${priceText(input.bought, currency)}, 지금 가격 ${priceText(input.price, currency)}, 수익률 ${signText(ratio)}${change}`;
  if (trend === 'same') return { lead: '산 가격과 같아요. 지금이 본전이에요.', parts: [], rows: rows(result, currency), caption: '산 가격과 지금 가격이 같아서 평평한 길이에요.', alt };
  return {
    lead: '',
    parts: [strong(change, trend), { text: up ? ' 올라서 ' : ' 내려서 ' }, strong(moneyText(gain, currency), trend), { text: up ? ' 이익이에요' : ' 손실이에요' }],
    rows: rows(result, currency), caption: caption(input, result, currency), alt,
  };
}

/** 산 가격에서 10%씩 움직였을 때의 가격과 이익이나 손실. */
export function returnMoves(input: ReturnInput, currency: Currency): { lead: string; rows: { cells: string[]; trend: Trend }[] } {
  const result = returnsOf(input);
  if (!result) return { lead: NOT_YET, rows: [] };
  return {
    lead: `${priceText(input.bought, currency)}에 ${withEulReul(sharesText(input.owned))} 샀을 때예요. ${charged(currency)}는 빼지 않은 금액이에요.`,
    rows: [-30, -20, -10, 10, 20, 30].map(move => ({
      trend: move > 0 ? 'up' : 'down',
      cells: [`${signText(move)}${Math.abs(move)}%`, priceText(input.bought * (1 + move / 100), currency), `${signText(move)}${moneyText(result.cost * move / 100, currency)}`],
    })),
  };
}

/** 계산식. '÷ 70,000원 ='은 한 덩어리로 다음 줄에 넘어가게 붙여 둔다. */
export function returnFormula(input: ReturnInput, currency: Currency): { left: string; right: string } {
  const result = returnsOf(input), bought = priceText(input.bought, currency);
  if (!result) return { left: '(지금 가격 − 산 가격) ÷ 산 가격 =', right: '수익률' };
  return { left: `(${priceText(input.price, currency)} − ${bought}) ÷ ${bought} =`, right: `${result.ratio < 0 ? '−' : ''}${percentText(result.ratio)}` };
}
