import { describe, expect, it } from 'vitest';
import { FORBIDDEN_PHRASES, TAX_FORBIDDEN_PHRASES } from '@/utils/alertCompliance';
import { moneyText, percentText, priceText, readNumber, retype, sharesText, tidyNumber, writeNumber, type Currency } from '@/lib/calculators/amounts';
import type { CalculatorAnswer } from '@/lib/calculators/answer';
import { AVERAGE_EXAMPLE, averageAnswer, averageDrop, averageFormula, averageOf, averageSteps, goalAnswer, middleGoal, planFor, type AverageInput } from '@/lib/calculators/average';
import { RETURN_EXAMPLE, returnAnswer, returnFormula, returnMoves, returnsOf, SALE_TAX_PERCENT, type ReturnInput } from '@/lib/calculators/returns';

/** 늘 같은 순서로 나오는 난수. 실패하면 같은 숫자로 다시 볼 수 있다. */
function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
}

const close = (left: number, right: number) => Math.abs(left - right) <= Math.max(Math.abs(left), Math.abs(right)) * 1e-9;

const headline = ({ lead, parts }: CalculatorAnswer) => [lead, parts.map(part => part.text).join('')].filter(Boolean).join(' ');
const row = ({ rows }: CalculatorAnswer, index: number) => { const { label, before, value, change } = rows[index]; return [label, before && `${before} →`, value, change].filter(Boolean).join(' '); };

describe('숫자를 적는 법', () => {
  it('가격은 끝자리까지, 돈의 크기는 만·억으로 적는다', () => {
    expect(priceText(70_000, 'krw')).toBe('70,000원');
    expect(priceText(1_234_567_890, 'krw')).toBe('1,234,567,890원');
    expect(priceText(180, 'usd')).toBe('180달러');
    expect(priceText(1234.5, 'usd')).toBe('1,234.50달러');
    expect(priceText(149.999, 'usd')).toBe('150달러');
    expect(moneyText(1_200_000, 'krw')).toBe('120만원');
    expect(moneyText(12_345_000, 'krw')).toBe('1,234만 5,000원');
    expect(moneyText(-200_000, 'krw')).toBe('20만원');
    expect(moneyText(123_456_789, 'krw')).toBe('1억 2,346만원');
    expect(moneyText(1500, 'usd')).toBe('1,500달러');
    expect(sharesText(1200)).toBe('1,200주');
    expect(sharesText(0.5)).toBe('0.5주');
  });

  it('퍼센트는 크기에 맞춰 줄이고, 다 잃지 않았으면 100%라고 적지 않는다', () => {
    expect([0, 0.00001, 0.0042, 0.1111, 0.25, 0.42857, 1, 12.3456, 0.99996].map(percentText))
      .toEqual(['0%', '거의 0%', '0.42%', '11.1%', '25%', '42.9%', '100%', '1,235%', '99.99%']);
  });

  it('칸에는 숫자와 점 하나만 남는다', () => {
    expect(tidyNumber('70000', 'price', 'krw')).toBe('70,000');
    expect(tidyNumber('₩70,000원', 'price', 'krw')).toBe('70,000');
    expect(tidyNumber('12.5', 'price', 'krw')).toBe('12');
    expect(tidyNumber('007', 'shares', 'krw')).toBe('7');
    expect(tidyNumber('1234.567', 'price', 'usd')).toBe('1,234.56');
    expect(tidyNumber('1.', 'price', 'usd')).toBe('1.');
    expect(tidyNumber('.5', 'rate', 'krw')).toBe('0.5');
    expect(tidyNumber('1.2.3', 'shares', 'usd')).toBe('1.23');
    expect(tidyNumber('123.4', 'rate', 'krw')).toBe('12.4');
    expect(tidyNumber('123456789012345', 'price', 'krw')).toBe('1,234,567,890');
    expect(tidyNumber('가나다', 'price', 'krw')).toBe('');
    expect([readNumber('70,000'), readNumber(''), readNumber('.'), readNumber('0.')]).toEqual([70_000, 0, 0, 0]);
    expect([writeNumber(70_000), writeNumber(0.015), writeNumber(SALE_TAX_PERCENT)]).toEqual(['70,000', '0.015', '0.2']);
  });

  it('쉼표가 생기거나 빠져도 커서 오른쪽의 숫자는 그대로다', () => {
    // '7|0,000'에 1을 넣으면 '71|0,000'
    expect(retype('70,000', '710,000', 2, false, 'price', 'krw')).toEqual({ text: '710,000', caret: 2 });
    expect(retype('7,000', '7,0001', 6, false, 'price', 'krw')).toEqual({ text: '70,001', caret: 6 });
    expect(retype('999', '9991', 4, false, 'price', 'krw')).toEqual({ text: '9,991', caret: 5 });
    expect(retype('1,234', '1,34', 2, true, 'price', 'krw')).toEqual({ text: '134', caret: 1 });
    // 쉼표만 지웠을 때는 그 앞의 숫자를 지운다: '70,|000' → '7,|000'. 이어서 누르면 7도 지워진다.
    expect(retype('70,000', '70000', 2, true, 'price', 'krw')).toEqual({ text: '7,000', caret: 2 });
    expect(retype('7,000', '7000', 1, true, 'price', 'krw')).toEqual({ text: '0', caret: 0 });
    // 앞으로 지우는 키는 쉼표를 되살리기만 한다.
    expect(retype('70,000', '70000', 2, false, 'price', 'krw')).toEqual({ text: '70,000', caret: 3 });
    expect(retype('70,000', '70,000a', 7, false, 'price', 'krw')).toEqual({ text: '70,000', caret: 6 });
    expect(retype('5', '', 0, true, 'price', 'krw')).toEqual({ text: '', caret: 0 });
  });

  it('어디를 고쳐도 커서 오른쪽에 남은 숫자의 수가 같다', () => {
    const pick = dice(7), count = (text: string) => text.replace(/\D/g, '').length, wrong: unknown[] = [];
    for (let round = 0; round < 20_000; round++) {
      const before = tidyNumber(String(pick(0, 9_999_999)), 'price', 'krw'), at = pick(0, before.length);
      const typed = `${before.slice(0, at)}${pick(0, 9)}${before.slice(at)}`, next = retype(before, typed, at + 1, false, 'price', 'krw');
      const kept = /^0/.test(typed) || count(next.text.slice(next.caret)) === count(before.slice(at));
      if (next.text !== tidyNumber(typed, 'price', 'krw') || !kept) wrong.push({ typed, at, next });
    }
    expect(wrong).toEqual([]);
  });
});

describe('물타기 계산', () => {
  it('예시: 7만원 10주에 5만원 10주를 더하면 평균 6만원이다', () => {
    const result = averageOf(AVERAGE_EXAMPLE.krw)!;
    expect(result).toMatchObject({ trend: 'down', average: 60_000, shares: 20, paid: 700_000, total: 1_200_000, gain: -200_000, worth: 1_000_000 });
    expect(result.gapBefore).toBeCloseTo(0.4, 12);
    expect(result.gapAfter).toBeCloseTo(0.2, 12);
  });

  it('어떤 숫자를 넣어도 넣은 돈과 손익이 맞아떨어진다', () => {
    const pick = dice(20261227), wrong: unknown[] = [];
    for (let round = 0; round < 20_000; round++) {
      const input = { bought: pick(1, 2_000_000), owned: pick(1, 5000), price: pick(1, 2_000_000), more: pick(0, 20_000) }, result = averageOf(input)!;
      const { average, shares, total, gain, worth, gapBefore, gapAfter, trend } = result;
      const breakEven = input.price * (trend === 'up' ? 1 - gapAfter : 1 + gapAfter);
      const right = total === input.bought * input.owned + input.price * input.more
        && close(average * shares, total)
        // 지금 가격에 더 사는 것이라 손익은 그대로다.
        && worth - total === gain
        && average >= Math.min(input.bought, input.price) * (1 - 1e-12) && average <= Math.max(input.bought, input.price) * (1 + 1e-12)
        && gapAfter <= gapBefore + 1e-12 && close(breakEven, average);
      if (!right) wrong.push({ input, result });
    }
    expect(wrong).toEqual([]);
  });

  it('거꾸로 계산한 주식 수는 목표에 닿는 가장 적은 수다', () => {
    const pick = dice(11), wrong: unknown[] = [];
    let reached = 0;
    for (let round = 0; round < 20_000; round++) {
      const input = { bought: pick(1, 100_000), owned: pick(1, 500), price: pick(1, 100_000), more: 0 }, goal = pick(1, 100_000), plan = planFor(input, goal);
      if (plan.status !== 'reachable') continue;
      reached++;
      // 소수로 나누지 않고 정수끼리 견준다: 평균 ≤ 목표 ⇔ 넣은 돈 ≤ 목표 × 주식 수
      const met = (more: number) => { const paid = input.bought * input.owned + input.price * more, wanted = goal * (input.owned + more); return input.price < input.bought ? paid <= wanted : paid >= wanted; };
      if (!met(plan.shares) || met(plan.shares - 1) || plan.cost !== plan.shares * input.price || !close(plan.average, averageOf({ ...input, more: plan.shares })!.average)) wrong.push({ input, goal, plan });
    }
    expect(wrong).toEqual([]);
    expect(reached).toBeGreaterThan(5000);
  });

  it('닿을 수 없는 목표를 나눠 말한다', () => {
    const { krw } = AVERAGE_EXAMPLE;
    expect(planFor(krw, 60_000)).toEqual({ status: 'reachable', shares: 10, cost: 500_000, average: 60_000 });
    expect([70_000, 50_000, 0].map(goal => planFor(krw, goal).status)).toEqual(['already', 'never', 'empty']);
    expect(planFor({ ...krw, price: 70_000 }, 60_000).status).toBe('flat');
    expect(goalAnswer(krw, 60_000, 'krw')).toBe('10주를 더 샀을 때예요. 50만원이 더 들어가요.');
    expect(goalAnswer(krw, 58_000, 'krw')).toBe('15주를 더 샀을 때예요. 75만원이 더 들어가요.');
    expect(goalAnswer(krw, 57_000, 'krw')).toBe('19주를 더 샀을 때예요. 95만원이 더 들어가요. 1주씩 세면 평균은 56,897원이에요.');
    expect(goalAnswer(AVERAGE_EXAMPLE.usd, 165, 'usd')).toBe('10주를 더 샀을 때예요. 1,500달러가 더 들어가요.');
    expect(goalAnswer(krw, 70_000, 'krw')).toBe('이미 평균 산 가격이 70,000원이에요. 이보다 낮은 숫자를 적어 보세요.');
    expect(goalAnswer(krw, 40_000, 'krw')).toBe('지금 가격에 더 사서는 40,000원까지 내려가지 않아요. 50,000원보다 높은 숫자를 적어 보세요.');
    expect(goalAnswer({ ...krw, price: 90_000 }, 95_000, 'krw')).toBe('지금 가격에 더 사서는 95,000원까지 올라가지 않아요. 90,000원보다 낮은 숫자를 적어 보세요.');
    expect([middleGoal(krw, 'krw'), middleGoal({ ...krw, price: 0 }, 'krw'), middleGoal({ ...krw, bought: 10.5, price: 10 }, 'usd')]).toEqual([60_000, 0, 10.25]);
  });

  it('답은 줄어든 것과 늘어난 것과 그대로인 것을 함께 말한다', () => {
    const down = averageAnswer(AVERAGE_EXAMPLE.krw, 'krw');
    expect(headline(down)).toBe('평균 산 가격이 60,000원으로 내려가요');
    expect([0, 1, 2].map(index => row(down, index))).toEqual(['본전까지 올라야 하는 폭 40% → 20% 줄어요', '이 주식에 넣은 돈 70만원 → 120만원 늘어요', '지금 잃고 있는 돈 20만원 그대로예요']);
    expect(down.caption).toContain('손실 20만원은 사라지지 않고');
    const usd = averageAnswer(AVERAGE_EXAMPLE.usd, 'usd');
    expect(headline(usd)).toBe('평균 산 가격이 165달러로 내려가요');
    expect(usd.caption).toContain('손실 300달러는 사라지지 않고');
    const up = averageAnswer({ ...AVERAGE_EXAMPLE.krw, price: 90_000 }, 'krw');
    expect(headline(up)).toBe('평균 산 가격이 80,000원으로 올라가요');
    expect([0, 2].map(index => row(up, index))).toEqual(['본전까지 남은 여유 22.2% → 11.1% 줄어요', '지금 벌고 있는 돈 20만원 그대로예요']);
    expect(headline(averageAnswer({ ...AVERAGE_EXAMPLE.krw, price: 70_000 }, 'krw'))).toBe('평균 산 가격은 70,000원 그대로예요');
    expect(headline(averageAnswer({ ...AVERAGE_EXAMPLE.krw, more: 0 }, 'krw'))).toBe('지금은 본전까지 40% 올라야 해요');
    expect(headline(averageAnswer({ ...AVERAGE_EXAMPLE.krw, more: 0, price: 84_000 }, 'krw'))).toBe('지금은 산 가격보다 20% 높아요');
    expect(headline(averageAnswer({ ...AVERAGE_EXAMPLE.krw, more: 0, price: 70_000 }, 'krw'))).toBe('지금이 본전이에요');
    expect(headline(averageAnswer({ bought: 70_000, owned: 1_000_000, price: 69_999, more: 1 }, 'krw'))).toBe('평균 산 가격은 70,000원에서 거의 그대로예요');
    expect(headline(averageAnswer({ ...AVERAGE_EXAMPLE.krw, bought: 0 }, 'krw'))).toBe('빈칸을 채우면 바로 계산해 드려요.');
  });

  it('더 살수록 덜 움직이는 표와 10% 막대, 계산식', () => {
    const steps = averageSteps(AVERAGE_EXAMPLE.krw, 'krw');
    expect(steps.rows.map(({ cells }) => cells.join(' '))).toEqual(['5주 63,333원 26.7% 95만원', '10주 60,000원 20% 120만원', '20주 56,667원 13.3% 170만원', '50주 53,333원 6.7% 320만원']);
    expect(steps.rows.map(({ mine }) => mine)).toEqual([false, true, false, false]);
    expect(averageSteps({ ...AVERAGE_EXAMPLE.krw, owned: 1 }, 'krw').rows.map(({ cells }) => cells[0])).toEqual(['1주', '2주', '5주']);
    expect(averageDrop(AVERAGE_EXAMPLE.krw, 'krw').bars).toEqual([{ label: '더 사지 않았다면', text: '5만원', share: 0.5 }, { label: '더 산 뒤라면', text: '10만원', share: 1 }]);
    expect(averageFormula(AVERAGE_EXAMPLE.krw, 'krw')).toEqual({ left: '(70,000원 × 10주 + 50,000원 × 10주) ÷ 20주 =', right: '60,000원' });
  });
});

describe('수익률 계산', () => {
  it('예시: 7만원에 산 주식이 8만 4천원이면 20%다', () => {
    const result = returnsOf(RETURN_EXAMPLE.krw)!;
    expect(result).toMatchObject({ trend: 'up', cost: 700_000, worth: 840_000, gain: 140_000 });
    expect(result.ratio).toBeCloseTo(0.2, 12);
    expect(result.back).toBeCloseTo(-1 / 6, 12);
    // 수수료 0.015%를 살 때와 팔 때, 거래세 0.2%를 팔 때: 105 + 126 + 1,680
    expect(result.net).toBeCloseTo(138_089, 6);
    expect(SALE_TAX_PERCENT).toBe(0.2);
    expect(RETURN_EXAMPLE.usd.tax).toBe(0);
  });

  it('어떤 숫자를 넣어도 본전으로 되돌아가는 폭과 남는 돈이 맞는다', () => {
    const pick = dice(5), wrong: unknown[] = [];
    for (let round = 0; round < 20_000; round++) {
      const input = { bought: pick(1, 2_000_000), owned: pick(1, 5000), price: pick(1, 2_000_000), fee: pick(0, 500) / 1000, tax: pick(0, 300) / 1000 }, result = returnsOf(input)!;
      const { cost, worth, gain, net, ratio, back } = result, left = worth * (1 - (input.fee + input.tax) / 100) - cost * (1 + input.fee / 100);
      const right = close(input.price * (1 + back), input.bought) && close(input.bought * (1 + ratio), input.price) && worth - cost === gain && net <= gain && Math.abs(net - left) <= (cost + worth) * 1e-12;
      if (!right) wrong.push({ input, result });
    }
    expect(wrong).toEqual([]);
  });

  it('답은 폭과 돈과 본전까지를 함께 말한다', () => {
    const up = returnAnswer(RETURN_EXAMPLE.krw, 'krw');
    expect(headline(up)).toBe('20% 올라서 14만원 이익이에요');
    expect([0, 1, 2].map(index => row(up, index))).toEqual(['지금 팔면, 수수료와 거래세를 빼고 13만 8,089원 (19.7%) 이익이에요', '본전까지 남은 여유 16.7% 내리면 본전이에요', '가격이 1% 움직일 때마다 8,400원 바뀌어요']);
    const down = returnAnswer({ ...RETURN_EXAMPLE.krw, price: 50_000 }, 'krw');
    expect(headline(down)).toBe('28.6% 내려서 20만원 손실이에요');
    expect(row(down, 1)).toBe('본전까지 올라야 하는 폭 40% 오르면 본전이에요');
    expect(down.parts.filter(part => part.strong).map(part => part.tone)).toEqual(['down', 'down']);
    expect(row(returnAnswer(RETURN_EXAMPLE.usd, 'usd'), 0)).toBe('지금 팔면, 수수료를 빼고 296.70달러 (19.8%) 이익이에요');
    const same = returnAnswer({ ...RETURN_EXAMPLE.krw, price: 70_000 }, 'krw');
    expect(headline(same)).toBe('산 가격과 같아요. 지금이 본전이에요.');
    expect(row(same, 0)).toBe('지금 팔면, 수수료와 거래세를 빼고 1,610원 (0.23%) 손실이에요');
    expect(row(returnAnswer({ ...RETURN_EXAMPLE.krw, price: 70_000, fee: 0, tax: 0 }, 'krw'), 0)).toBe('지금 팔면, 수수료와 거래세를 빼고 0원 본전이에요');
    expect(row(returnAnswer({ ...RETURN_EXAMPLE.krw, bought: 50, price: 60, owned: 1 }, 'krw'), 2)).toBe('가격이 1% 움직일 때마다 1원 미만 바뀌어요');
    expect(headline(returnAnswer({ ...RETURN_EXAMPLE.krw, owned: 0 }, 'krw'))).toBe('빈칸을 채우면 바로 계산해 드려요.');
    expect(up.caption).toBe('산 가격에서 20% 올라왔고, 지금 가격에서 16.7% 내려가면 본전이에요. 같은 14,000원인데 출발하는 가격이 달라서 퍼센트도 달라요.');
    // 두 퍼센트가 같은 숫자로 적힐 만큼 조금 움직였으면 다르다고 말하지 않는다.
    expect(returnAnswer({ ...RETURN_EXAMPLE.krw, price: 69_000 }, 'krw').caption).toBe('산 가격에서 1.4% 내려왔고, 지금 가격에서 그만큼 올라가면 본전이에요. 조금 움직였을 때는 두 퍼센트가 거의 같고, 크게 움직일수록 벌어져요.');
  });

  it('10%씩 움직인 표와 계산식', () => {
    const moves = returnMoves(RETURN_EXAMPLE.krw, 'krw');
    expect(moves.lead).toBe('70,000원에 10주를 샀을 때예요. 수수료와 거래세는 빼지 않은 금액이에요.');
    expect(moves.rows.map(({ cells }) => cells.join(' '))).toEqual(['−30% 49,000원 −21만원', '−20% 56,000원 −14만원', '−10% 63,000원 −7만원', '+10% 77,000원 +7만원', '+20% 84,000원 +14만원', '+30% 91,000원 +21만원']);
    expect(returnFormula(RETURN_EXAMPLE.krw, 'krw')).toEqual({ left: '(84,000원 − 70,000원) ÷ 70,000원 =', right: '20%' });
    expect(returnFormula({ ...RETURN_EXAMPLE.krw, price: 50_000 }, 'krw').right).toBe('−28.6%');
  });
});

describe('어떤 숫자를 적어도 읽을 수 있는 글이 나온다', () => {
  const flatten = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(flatten) : value && typeof value === 'object' ? Object.values(value).flatMap(flatten) : []);
  const sentences = (currency: Currency, pick: ReturnType<typeof dice>) => {
    const scale = currency === 'krw' ? 1 : 0.01, price = () => [pick(1, 99), pick(100, 99_999), pick(100_000, 9_999_999), 0, 9_999_999_999][pick(0, 4)] * scale, count = () => [0, 1, pick(2, 99), pick(100, 99_999_999), 0.5][pick(0, 4)];
    const average: AverageInput = { bought: price(), owned: count(), price: price(), more: count() };
    if (pick(0, 9) === 0) average.price = average.bought;
    const returns: ReturnInput = { bought: average.bought, owned: average.owned, price: average.price, fee: pick(0, 9) / 10, tax: pick(0, 3) / 10 };
    return flatten([
      averageAnswer(average, currency), averageSteps(average, currency), averageDrop(average, currency), averageFormula(average, currency), goalAnswer(average, price(), currency),
      returnAnswer(returns, currency), returnMoves(returns, currency), returnFormula(returns, currency),
    ]);
  };

  it.each(['krw', 'usd'] as const)('%s', currency => {
    const pick = dice(currency === 'krw' ? 1 : 2), seen = new Set<string>(), broken = /undefined|NaN|Infinity|null|\[object|이\(가\)|은\(는\)|을\(를\)/;
    // 숫자 뒤의 조사는 원과 달러가 다르다.
    const particle = /원(?:가|는|를|로|예요)(?![가-힣])|달러(?:이|은|을|으로|이에요)(?![가-힣])/;
    for (let round = 0; round < 1500; round++) sentences(currency, pick).forEach(text => seen.add(text));
    expect([...seen].filter(text => broken.test(text) || particle.test(text))).toEqual([]);
    // 숫자만 다른 문장은 한 번만 본다.
    const shapes = [...new Set([...seen].map(text => text.replace(/[\d,.]+/g, '0')))];
    expect(shapes.filter(text => [...FORBIDDEN_PHRASES, ...TAX_FORBIDDEN_PHRASES].some(phrase => text.includes(phrase)))).toEqual([]);
    expect(shapes.length).toBeGreaterThan(60);
  });
});
