'use client';

import { createContext, use, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { CURRENCY_UNIT, retype, type BlankKind, type Currency } from '@/lib/calculators/amounts';
import type { CalculatorAnswer } from '@/lib/calculators/answer';
import styles from './Calculators.module.css';

const KIND = { bought: 'price', price: 'price', goal: 'price', owned: 'shares', more: 'shares', fee: 'rate', tax: 'rate' } as const satisfies Record<string, BlankKind>;
export type Field = keyof typeof KIND;
/** 칸에 적힌 글자 그대로. 적는 중인 '1.'이나 빈칸도 여기 남고, 계산할 때만 숫자로 읽는다. */
export type Texts = Partial<Record<Field, string>>;

interface CalculatorState {
  currency: Currency;
  texts: Texts;
  /** 예시에서 하나라도 고쳤는가 */ edited: boolean;
  setCurrency: (currency: Currency) => void;
  write: (field: Field, text: string) => void;
  /** 고치기 전에는 칸을 비우고, 고친 뒤에는 예시로 되돌린다. */ clear: () => void;
}

const CalculatorContext = createContext<CalculatorState | null>(null);

export function useCalculator(): CalculatorState {
  const state = use(CalculatorContext);
  if (!state) throw new Error('CalculatorProvider 안에서만 쓴다');
  return state;
}

/** 적은 숫자를 화면 위아래가 함께 쓰게 한다. 이 브라우저 화면에만 있고, 저장하거나 보내지 않는다. */
export function CalculatorProvider({ example, children }: { example: Record<Currency, Texts>; children: ReactNode }) {
  const [state, setState] = useState({ currency: 'krw' as Currency, all: example, edited: false });
  const value = useMemo<CalculatorState>(() => ({
    currency: state.currency, texts: state.all[state.currency], edited: state.edited,
    setCurrency: currency => setState(now => ({ ...now, currency })),
    write: (field, text) => setState(now => ({ ...now, edited: true, all: { ...now.all, [now.currency]: { ...now.all[now.currency], [field]: text } } })),
    clear: () => setState(now => {
      if (now.edited) return { ...now, edited: false, all: example };
      const rates = Object.fromEntries(Object.entries(now.all[now.currency]).filter(([field]) => KIND[field as Field] === 'rate'));
      return { ...now, edited: true, all: { ...now.all, [now.currency]: rates } };
    }),
  }), [state, example]);
  return <CalculatorContext value={value}>{children}</CalculatorContext>;
}

export function CurrencySwitch() {
  const { currency, setCurrency } = useCalculator();
  return (
    <div role="group" aria-label="어느 나라 주식인가요?" className={styles.currency}>
      {([['krw', '한국 주식'], ['usd', '미국 주식']] as const).map(([value, label]) => (
        <button key={value} type="button" aria-pressed={currency === value} onClick={() => setCurrency(value)}>{label}</button>
      ))}
    </div>
  );
}

const PLACEHOLDER: Record<BlankKind, string> = { price: '얼마', shares: '몇', rate: '0' };

/** Enter를 누르면 다음 빈칸으로 간다. 마지막 칸에서는 자판을 내린다. */
function goToNext(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  const blanks = [...event.currentTarget.closest('[data-blanks]')?.querySelectorAll('input') ?? []], next = blanks[blanks.indexOf(event.currentTarget) + 1];
  if (next) next.focus(); else event.currentTarget.blur();
}

/** 문장 속 빈칸. 형광펜을 칠한 곳이 고칠 수 있는 곳이고, 칸의 폭은 적은 글자를 따라간다. text를 주면 칸에 적힌 글자 대신 보여 준다. */
export function Blank({ field, name, text: given }: { field: Field; name: string; text?: string }) {
  const { currency, texts, write } = useCalculator();
  const kind = KIND[field], text = given ?? texts[field] ?? '';
  // 칸에 막 들어왔을 때는 적힌 숫자를 모두 골라 두어, 지우지 않고 바로 고쳐 적게 한다.
  const entered = useRef(false);
  const unit = kind === 'price' ? (text && CURRENCY_UNIT[currency]) : kind === 'shares' ? (text ? '주' : ' 주') : '%';
  return (
    <label className={styles.blank}>
      <span className={styles.mirror} aria-hidden="true">{text || PLACEHOLDER[kind]}</span>
      {/* 아이폰 사파리는 단위 '주'를 보고 주소 칸이라 짐작해 자판 위에 '자동 완성 연락처'를 띄운다. name에 search가 있으면 짐작하지 않는다. */}
      <input
        id={`blank-${field}`} name={`search-${field}`} type="text" value={text} aria-label={name} placeholder={PLACEHOLDER[kind]}
        inputMode={kind === 'price' && currency === 'krw' ? 'numeric' : 'decimal'} enterKeyHint="next" autoComplete="off"
        onChange={event => {
          const input = event.currentTarget, erasing = (event.nativeEvent as InputEvent).inputType === 'deleteContentBackward';
          const next = retype(text, input.value, input.selectionStart ?? input.value.length, erasing, kind, currency);
          // React가 다시 그리기 전에 칸을 먼저 맞춘다. 그래야 쉼표가 새로 찍혀도 커서가 제자리에 있다.
          input.value = next.text;
          input.setSelectionRange(next.caret, next.caret);
          entered.current = false;
          write(field, next.text);
        }}
        onFocus={event => { entered.current = true; event.currentTarget.select(); }}
        onClick={event => { if (entered.current) event.currentTarget.select(); entered.current = false; }}
        onKeyDown={goToNext}
      />
      <span>{unit}</span>
    </label>
  );
}

export function Hint() {
  const { edited, clear } = useCalculator();
  return (
    <p className={styles.hint}>
      <span>{edited ? '적은 숫자는 저장하지 않아요.' : '지어낸 숫자예요. 노란 칸을 눌러 바꿔 보세요.'}</span>
      <button
        type="button"
        onClick={event => {
          clear();
          if (!edited) event.currentTarget.closest('[data-blanks]')?.querySelector('input')?.focus();
        }}
      >
        {edited ? '예시로 되돌리기' : '비우고 시작하기'}
      </button>
    </p>
  );
}

/** 한 문장 답. 숫자를 고칠 때마다 화면을 읽어 주는 기능이 다시 읽는다. */
export function Answer({ answer: { lead, parts } }: { answer: CalculatorAnswer }) {
  return (
    <p className={styles.answer} aria-live="polite">
      {lead && <span>{lead} </span>}
      {parts.map(({ text, strong, tone }, index) => (strong ? <strong key={index} data-trend={tone}>{text}</strong> : text))}
    </p>
  );
}

export function AnswerRows({ rows }: { rows: CalculatorAnswer['rows'] }) {
  if (!rows.length) return null;
  return (
    <ul className={styles.rows}>
      {rows.map(({ label, before, value, change }) => (
        <li key={label}>
          <span className={styles.rowName}>{label}</span>
          <span className={styles.rowValue}>{before && <><s>{before}</s><ArrowRight size={14} role="img" aria-label="에서" /></>}<b>{value}</b></span>
          {change && <em>{change}</em>}
        </li>
      ))}
    </ul>
  );
}
