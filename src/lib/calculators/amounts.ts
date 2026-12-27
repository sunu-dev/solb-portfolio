import { formatKrw, formatKrwUnits } from '@/utils/koreanNumber';

/** 공개 계산기(/calculators)가 숫자를 읽고 적는 규칙. 금액은 모두 크기만 적고, 이익인지 손실인지는 문장이 말한다. */
export type Currency = 'krw' | 'usd';
export type BlankKind = 'price' | 'shares' | 'rate';
export type Trend = 'up' | 'down' | 'same';

export const CURRENCY_UNIT: Record<Currency, string> = { krw: '원', usd: '달러' };
export const trendOf = (from: number, to: number): Trend => (to > from ? 'up' : to < from ? 'down' : 'same');

const digits = (value: number, max: number, min = 0) => value.toLocaleString('ko-KR', { minimumFractionDigits: min, maximumFractionDigits: max });

/** 한 주의 가격처럼 끝자리까지 맞춰 보는 금액. 달러는 센트가 있을 때만 두 자리를 적는다. */
export function priceText(value: number, currency: Currency): string {
  const amount = Math.abs(value);
  if (currency === 'krw') return formatKrw(amount, { prefix: false, suffix: '원', short: false });
  const cents = Math.abs(amount - Math.round(amount)) < 0.005 ? 0 : 2;
  return `${digits(amount, cents, cents)}달러`;
}

/** 넣은 돈이나 이익처럼 크기를 읽는 금액. 원은 만·억으로 풀어 쓴다(1억원까지는 1원도 버리지 않는다). */
export const moneyText = (value: number, currency: Currency): string => (currency === 'krw'
  ? formatKrwUnits(Math.abs(value)).replace(/\d{4,}(?=[만억조])/g, group => digits(Number(group), 0))
  : priceText(value, currency));

export const sharesText = (value: number): string => `${digits(value, 4)}주`;

/** 부호 없는 퍼센트. 0.2를 넣으면 '20%'. */
export function percentText(ratio: number): string {
  const percent = Math.abs(ratio) * 100;
  if (percent === 0) return '0%';
  if (percent < 0.005) return '거의 0%';
  // 다 잃지 않았는데 100%라고 적지 않는다.
  if (percent > 99.9 && percent < 100) return `${digits(Math.floor(percent * 100) / 100, 2)}%`;
  return `${digits(percent, percent >= 1000 ? 0 : percent >= 1 ? 1 : 2)}%`;
}

export const signText = (value: number): string => (value > 0 ? '+' : value < 0 ? '−' : '');

const WHOLE_DIGITS: Record<BlankKind, (currency: Currency) => number> = { price: currency => (currency === 'krw' ? 10 : 7), shares: () => 8, rate: () => 2 };
const DECIMALS: Record<BlankKind, (currency: Currency) => number> = { price: currency => (currency === 'krw' ? 0 : 2), shares: () => 4, rate: () => 4 };

/** 칸에 적은 글자에서 숫자와 점 하나만 남기고 쉼표를 찍는다. 적는 중인 '1.'은 그대로 둔다. */
export function tidyNumber(text: string, kind: BlankKind, currency: Currency): string {
  const typed = text.replace(/[^\d.]/g, ''), dot = typed.indexOf('.'), decimals = DECIMALS[kind](currency);
  const whole = (dot < 0 ? typed : typed.slice(0, dot)).replace(/^0+(?=\d)/, '').slice(0, WHOLE_DIGITS[kind](currency));
  const tail = decimals && dot >= 0 ? `.${typed.slice(dot + 1).replace(/\./g, '').slice(0, decimals)}` : '';
  return (whole || (tail && '0')).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + tail;
}

/** 빈칸은 0으로 읽는다. 계산은 0보다 큰 숫자가 모두 있을 때만 한다. */
export const readNumber = (text: string): number => Number(text.replace(/,/g, '')) || 0;
export const writeNumber = (value: number): string => digits(value, 4);

/** 예시 숫자를 칸에 적힌 글자로 바꾼다. */
export const exampleTexts = <Input extends { [Key in keyof Input]: number }>(example: Record<Currency, Input>): Record<Currency, { [Key in keyof Input]: string }> => {
  const texts = (input: Input) => Object.fromEntries(Object.entries<number>(input).map(([field, value]) => [field, writeNumber(value)])) as { [Key in keyof Input]: string };
  return { krw: texts(example.krw), usd: texts(example.usd) };
};

const countDigits = (text: string) => text.replace(/[^\d.]/g, '').length;

/**
 * 칸을 고친 뒤의 글자와 커서 자리. 쉼표가 새로 찍히거나 빠져도 커서 오른쪽에 남은 숫자의 수는 그대로다.
 * 쉼표 바로 뒤에서 지우면 쉼표만 지워졌다가 다시 생기므로, 그 앞의 숫자를 지운다.
 */
export function retype(before: string, typed: string, caret: number, erasing: boolean, kind: BlankKind, currency: Currency): { text: string; caret: number } {
  const onlyComma = erasing && caret > 0 && typed.length < before.length && countDigits(typed) === countDigits(before);
  const raw = onlyComma ? typed.slice(0, caret - 1) + typed.slice(caret) : typed;
  const right = countDigits(raw.slice(onlyComma ? caret - 1 : caret)), text = tidyNumber(raw, kind, currency);
  let at = text.length;
  for (let passed = 0; at > 0 && passed < right;) if (text[--at] !== ',') passed++;
  return { text, caret: at };
}
