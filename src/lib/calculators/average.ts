import { euroRo, ieyoYeyo, withEulReul, withEunNeun, withIGa } from '@/utils/koreanJosa';
import { moneyText, percentText, priceText, sharesText, trendOf, type Currency, type Trend } from './amounts';
import { EMPTY_ANSWER, NOT_YET, strong, type AnswerRow, type CalculatorAnswer } from './answer';

/** 물타기 계산(/calculators/average-price). 숫자를 정하는 함수와 그 숫자를 말로 적는 함수를 나눠 둔다. */
export interface AverageInput {
  /** 산 가격 */ bought: number;
  /** 가진 주식 수 */ owned: number;
  /** 지금 가격 */ price: number;
  /** 더 살 주식 수. 적지 않았으면 0 */ more: number;
}

/** 화면을 처음 열었을 때 적혀 있는 지어낸 숫자. */
export const AVERAGE_EXAMPLE: Record<Currency, AverageInput> = {
  krw: { bought: 70_000, owned: 10, price: 50_000, more: 10 },
  usd: { bought: 180, owned: 10, price: 150, more: 10 },
};

export interface Average {
  trend: Trend;
  average: number;
  shares: number;
  /** 처음 넣은 돈과, 더 산 뒤 모두 넣은 돈 */ paid: number; total: number;
  /** 본전까지의 폭. 내렸으면 올라야 하는 폭, 올랐으면 내려가도 되는 폭 */ gapBefore: number; gapAfter: number;
  /** 지금 이익(+)이나 손실(−). 지금 가격에 더 사는 것이라 더 사도 그대로다. */ gain: number;
  worth: number;
}

/** 빈칸이 있으면 null. */
export function averageOf({ bought, owned, price, more }: AverageInput): Average | null {
  if (!(bought > 0 && owned > 0 && price > 0)) return null;
  const paid = bought * owned, total = paid + price * more, shares = owned + more, average = total / shares, trend = trendOf(bought, price);
  const gap = (from: number) => (trend === 'up' ? 1 - from / price : from / price - 1);
  return { trend, average, shares, paid, total, gapBefore: gap(bought), gapAfter: gap(average), gain: (price - bought) * owned, worth: price * shares };
}

/** 평균을 목표에 맞추려면 더 사야 하는 주식 수. 1주씩 산다고 보고 올림한다. */
export type GoalPlan =
  | { status: 'empty' | 'flat' }
  | { status: 'already' | 'never'; down: boolean }
  | { status: 'reachable'; shares: number; cost: number; average: number };

export function planFor({ bought, owned, price }: AverageInput, goal: number): GoalPlan {
  if (!(bought > 0 && owned > 0 && price > 0 && goal > 0)) return { status: 'empty' };
  if (bought === price) return { status: 'flat' };
  const down = price < bought;
  if (down ? goal >= bought : goal <= bought) return { status: 'already', down };
  if (down ? goal <= price : goal >= price) return { status: 'never', down };
  // 딱 나누어떨어질 때 소수 오차로 1주가 더 붙지 않게 아주 조금 깎는다.
  const shares = Math.ceil(owned * (bought - goal) / (goal - price) - 1e-9);
  return { status: 'reachable', shares, cost: shares * price, average: (bought * owned + price * shares) / (owned + shares) };
}

/** 적지 않은 목표는 산 가격과 지금 가격의 가운데로 둔다. */
export const middleGoal = ({ bought, price }: AverageInput, currency: Currency): number =>
  (bought > 0 && price > 0 ? (currency === 'krw' ? Math.round((bought + price) / 2) : Math.round((bought + price) * 50) / 100) : 0);

function headline(input: AverageInput, { trend, average, gapBefore }: Average, currency: Currency): Pick<CalculatorAnswer, 'lead' | 'parts'> {
  const text = priceText(average, currency), down = trend === 'down';
  if (input.more > 0) {
    if (trend === 'same') return { lead: '평균 산 가격은', parts: [strong(text), { text: ' 그대로예요' }] };
    if (text === priceText(input.bought, currency)) return { lead: '평균 산 가격은', parts: [strong(text), { text: '에서 거의 그대로예요' }] };
    return { lead: '평균 산 가격이', parts: [strong(text), { text: `${euroRo(text)} ${down ? '내려가요' : '올라가요'}` }] };
  }
  if (trend === 'same') return { lead: '', parts: [strong('지금이 본전'), { text: '이에요' }] };
  return down
    ? { lead: '지금은 본전까지', parts: [strong(percentText(gapBefore)), { text: ' 올라야 해요' }] }
    : { lead: '지금은 산 가격보다', parts: [strong(percentText(input.price / input.bought - 1)), { text: ' 높아요' }] };
}

function rows({ more }: AverageInput, { trend, paid, total, gapBefore, gapAfter, gain }: Average, currency: Currency): AnswerRow[] {
  const mixed = more > 0, before = percentText(gapBefore), after = percentText(gapAfter), moved = mixed && trend !== 'same' && before !== after;
  return [
    {
      label: { down: '본전까지 올라야 하는 폭', up: '본전까지 남은 여유', same: '본전까지' }[trend],
      ...(moved ? { before } : {}), value: trend === 'same' ? '지금이 본전' : after,
      change: !mixed ? '' : moved ? '줄어요' : trend === 'same' ? '그대로예요' : '거의 그대로예요',
    },
    { label: '이 주식에 넣은 돈', ...(mixed ? { before: moneyText(paid, currency) } : {}), value: moneyText(total, currency), change: mixed ? '늘어요' : '' },
    {
      label: { down: '지금 잃고 있는 돈', up: '지금 벌고 있는 돈', same: '지금 이익이나 손실' }[trend],
      value: trend === 'same' ? '없음' : moneyText(gain, currency), change: mixed ? '그대로예요' : '',
    },
  ];
}

function caption({ more }: AverageInput, { trend, gain }: Average, currency: Currency): string {
  const money = moneyText(gain, currency);
  if (!(more > 0)) return '더 살 주식 수를 적으면 물이 섞이는 모습을 보여 드려요.';
  if (trend === 'same') return '산 가격과 지금 가격이 같아서 물 높이가 그대로예요.';
  return trend === 'down'
    ? `물의 넓이가 넣은 돈이에요. 더 사면 물이 섞여 높이가 낮아져요. 점선 위에 있는 손실 ${withEunNeun(money)} 사라지지 않고 넓게 퍼져요.`
    : `물의 넓이가 넣은 돈이에요. 더 높은 가격에 사서 물 높이가 올라가요. 점선 아래 빈 곳이 지금 벌고 있는 돈이고, 더 사도 ${money} 그대로예요.`;
}

export function averageAnswer(input: AverageInput, currency: Currency): CalculatorAnswer {
  const result = averageOf(input);
  if (!result) return { ...EMPTY_ANSWER, caption: '숫자를 적으면 물이 차올라요.' };
  const prices = `산 가격 ${priceText(input.bought, currency)}, 지금 가격 ${priceText(input.price, currency)}`;
  return {
    ...headline(input, result, currency), rows: rows(input, result, currency), caption: caption(input, result, currency),
    alt: input.more > 0 ? `${prices}, 평균 산 가격 ${priceText(result.average, currency)}` : prices,
  };
}

const FLAT = '산 가격과 지금 가격이 같아서 몇 주를 더 사도 평균은 그대로예요.';

/** 가진 수의 절반, 같은 수, 두 배, 다섯 배를 더 샀을 때. */
export function averageSteps(input: AverageInput, currency: Currency): { lead: string; rows: { cells: string[]; mine: boolean }[] } {
  const now = averageOf(input);
  if (!now) return { lead: NOT_YET, rows: [] };
  const counts = [...new Set([0.5, 1, 2, 5].map(times => Math.max(1, Math.ceil(input.owned * times))))];
  return {
    lead: now.trend === 'same' ? FLAT
      : `위에 적은 숫자로 계산했어요. 아무리 많이 사도 평균은 지금 가격인 ${priceText(input.price, currency)}보다 ${now.trend === 'down' ? '낮아지지' : '높아지지'} 않아요.`,
    rows: counts.map(more => {
      const then = averageOf({ ...input, more })!;
      return {
        mine: more === input.more,
        cells: [sharesText(more), priceText(then.average, currency), then.trend === 'same' ? '본전' : percentText(then.gapAfter), moneyText(then.total, currency)],
      };
    }),
  };
}

/** 여기서 10% 내리면 줄어드는 돈. share는 막대 길이다. */
export function averageDrop(input: AverageInput, currency: Currency): { lead: string; bars: { label: string; text: string; share: number }[] } {
  const result = averageOf(input);
  if (!result) return { lead: NOT_YET, bars: [] };
  return {
    lead: input.more > 0 ? '주식 수가 늘었으니 가격이 내릴 때 줄어드는 돈도 커져요.' : '더 살 주식 수를 적으면 줄어드는 돈이 얼마나 달라지는지 보여 드려요.',
    bars: [['더 사지 않았다면', input.owned], ['더 산 뒤라면', result.shares]].map(([label, shares]) => ({
      label: String(label), text: moneyText(input.price * 0.1 * Number(shares), currency), share: Number(shares) / result.shares,
    })),
  };
}

export function goalAnswer(input: AverageInput, goal: number, currency: Currency): string {
  const plan = planFor(input, goal), price = (value: number) => priceText(value, currency), end = (text: string) => `${text}${ieyoYeyo(text)}.`;
  switch (plan.status) {
    case 'empty': return averageOf(input) ? '맞추고 싶은 평균을 적으면 몇 주인지 알려 드려요.' : '위 칸을 먼저 채워 주세요.';
    case 'flat': return '산 가격과 지금 가격이 같아서 더 사도 평균이 그대로예요.';
    case 'already': return `이미 평균 산 가격이 ${end(price(input.bought))} 이보다 ${plan.down ? '낮은' : '높은'} 숫자를 적어 보세요.`;
    case 'never': return `지금 가격에 더 사서는 ${price(goal)}까지 ${plan.down ? '내려가지' : '올라가지'} 않아요. ${price(input.price)}보다 ${plan.down ? '높은' : '낮은'} 숫자를 적어 보세요.`;
    case 'reachable': {
      const exact = price(plan.average) === price(goal) ? '' : ` 1주씩 세면 평균은 ${end(price(plan.average))}`;
      return `${withEulReul(sharesText(plan.shares))} 더 샀을 때예요. ${withIGa(moneyText(plan.cost, currency))} 더 들어가요.${exact}`;
    }
  }
}

/** 계산식. '÷ 20주 ='은 한 덩어리로 다음 줄에 넘어가게 붙여 둔다. */
export function averageFormula(input: AverageInput, currency: Currency): { left: string; right: string } {
  const result = averageOf(input);
  if (!result) return { left: '(산 가격 × 가진 수 + 지금 가격 × 더 산 수) ÷ 모두 더한 수 =', right: '평균 산 가격' };
  const first = `${priceText(input.bought, currency)} × ${sharesText(input.owned)}`;
  return {
    left: `${input.more > 0 ? `(${first} + ${priceText(input.price, currency)} × ${sharesText(input.more)})` : first} ÷ ${sharesText(result.shares)} =`,
    right: priceText(result.average, currency),
  };
}
