'use client';

import { useMemo } from 'react';
import { ieyoYeyo } from '@/utils/koreanJosa';
import { CURRENCY_UNIT, readNumber } from '@/lib/calculators/amounts';
import { returnAnswer, returnFormula, returnMoves, returnsOf, type ReturnInput } from '@/lib/calculators/returns';
import { Answer, AnswerRows, Blank, CurrencySwitch, Hint, useCalculator } from './Calculator';
import HillScene from './HillScene';
import { useScene } from './useScene';
import styles from './Calculators.module.css';

const complete = (input: ReturnInput) => returnsOf(input) !== null;

function useReturns() {
  const { currency, texts } = useCalculator();
  const input = useMemo<ReturnInput>(() => {
    const [bought, owned, price, fee, tax] = [texts.bought, texts.owned, texts.price, texts.fee, texts.tax].map(text => readNumber(text ?? ''));
    return { bought, owned, price, fee, tax };
  }, [texts]);
  return { currency, input };
}

function Hill({ alt, caption }: { alt: string; caption: string }) {
  const { currency, input } = useReturns();
  const { box, size, shown, progress } = useScene(input, { setting: currency, complete, storyMs: 1500 });
  return (
    <figure className={styles.picture}>
      <div ref={box} className={styles.canvas} data-scene="hill"><HillScene shown={shown} told={input} progress={progress} currency={currency} width={size?.width ?? 350} height={size?.height ?? 268} alt={alt} /></div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** taxNote는 거래세율을 언제 확인했는지 알리는 글이다. 세율을 고칠 때 함께 바뀌어야 해서 서버의 글(copy.ts)이 넘겨준다. */
export function ReturnCalculator({ taxNote }: { taxNote: string }) {
  const { currency, input } = useReturns(), answer = returnAnswer(input, currency);
  return (
    <section className={styles.calculator} aria-label="수익률 계산" data-blanks>
      <CurrencySwitch />
      <p className={styles.sentence}>
        <span className={styles.phrase}><Blank field="bought" name="산 가격" />에</span>{' '}
        <span className={styles.group}><span className={styles.phrase}><Blank field="owned" name="가진 주식 수" /> 산</span> 주식이</span>{' '}
        <span className={styles.group}>지금 <span className={styles.phrase}><Blank field="price" name="지금 가격" />{input.price > 0 ? `${ieyoYeyo(CURRENCY_UNIT[currency])}.` : '예요?'}</span></span>
      </p>
      <Hint />
      <Answer answer={answer} />
      <Hill alt={answer.alt} caption={answer.caption} />
      <div className={styles.details}>
        <AnswerRows rows={answer.rows} />
        {complete(input) && (
          <div className={styles.charges}>
            <p>
              <span className={styles.phrase}>수수료 <Blank field="fee" name="살 때와 팔 때 내는 수수료" /></span>
              {currency === 'krw' && <span className={styles.phrase}>팔 때 거래세 <Blank field="tax" name="팔 때 내는 거래세" /></span>}
            </p>
            <p>수수료는 살 때와 팔 때 한 번씩 빼요. 증권사마다 다르니 내 숫자로 바꿔 보세요.{currency === 'krw' && ` ${taxNote}`}</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** 산 가격에서 10%씩 움직였을 때. */
export function ReturnMoves() {
  const { currency, input } = useReturns(), { lead, rows } = returnMoves(input, currency);
  return (
    <>
      <p>{lead}</p>
      {rows.length > 0 && (
        <div className={styles.tableBox}>
          <table className={styles.table}>
            <thead><tr><th scope="col">산 가격에서</th><th scope="col">가격</th><th scope="col">이익이나 손실</th></tr></thead>
            <tbody>
              {rows.map(({ cells: [move, price, gain], trend }) => <tr key={move}><th scope="row">{move}</th><td>{price}</td><td data-trend={trend}>{gain}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function ReturnFormula() {
  const { currency, input } = useReturns(), { left, right } = returnFormula(input, currency);
  return <p className={styles.formula}>{left} <b>{right}</b></p>;
}
