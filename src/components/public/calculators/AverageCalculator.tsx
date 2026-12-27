'use client';

import { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { ieyoYeyo, iGa } from '@/utils/koreanJosa';
import { CURRENCY_UNIT, readNumber, writeNumber } from '@/lib/calculators/amounts';
import { averageAnswer, averageDrop, averageFormula, averageOf, averageSteps, goalAnswer, middleGoal, type AverageInput } from '@/lib/calculators/average';
import { Answer, AnswerRows, Blank, CurrencySwitch, Hint, useCalculator } from './Calculator';
import TankScene from './TankScene';
import { useScene } from './useScene';
import styles from './Calculators.module.css';

const complete = (input: AverageInput) => averageOf(input) !== null;

function useAverage() {
  const { currency, texts } = useCalculator();
  const input = useMemo<AverageInput>(() => {
    const [bought, owned, price, more] = [texts.bought, texts.owned, texts.price, texts.more].map(text => readNumber(text ?? ''));
    return { bought, owned, price, more };
  }, [texts]);
  return { currency, texts, input };
}

function Tank({ alt, caption }: { alt: string; caption: string }) {
  const { currency, input } = useAverage();
  const { box, size, shown, progress, replay } = useScene(input, { setting: currency, complete, storyMs: 2600 });
  return (
    <figure className={styles.picture}>
      <div ref={box} className={styles.canvas}><TankScene shown={shown} told={input} progress={progress} currency={currency} width={size?.width ?? 350} height={size?.height ?? 312} alt={alt} /></div>
      <figcaption>{caption}</figcaption>
      {input.more > 0 && complete(input) && <button type="button" className={styles.replay} onClick={replay}><RotateCcw size={16} aria-hidden="true" />섞이는 모습 다시 보기</button>}
    </figure>
  );
}

export function AverageCalculator() {
  const { currency, input } = useAverage(), answer = averageAnswer(input, currency), unit = CURRENCY_UNIT[currency];
  return (
    <section className={styles.calculator} aria-label="물타기 계산" data-blanks>
      <CurrencySwitch />
      <p className={styles.sentence}>
        <span className={styles.phrase}><Blank field="bought" name="산 가격" />에</span>{' '}
        <span className={styles.group}><span className={styles.phrase}><Blank field="owned" name="가진 주식 수" /> 산</span> 주식이</span>{' '}
        <span className={styles.group}>지금 <span className={styles.phrase}><Blank field="price" name="지금 가격" />{input.price > 0 ? `${ieyoYeyo(unit)}.` : '예요?'}</span></span>
        <br />
        <span className={styles.phrase}><Blank field="more" name="더 살 주식 수" /> 더 사면?</span>
      </p>
      <Hint />
      <Answer answer={answer} />
      <Tank alt={answer.alt} caption={answer.caption} />
      <div className={styles.details}><AnswerRows rows={answer.rows} /></div>
    </section>
  );
}

/** 더 산 수에 따라 달라지는 표. 지금 적은 수와 같은 줄에는 형광펜을 칠한다. */
export function AverageSteps() {
  const { currency, input } = useAverage(), { lead, rows } = averageSteps(input, currency);
  return (
    <>
      <p>{lead}</p>
      {rows.length > 0 && (
        <div className={styles.tableBox}>
          <table className={styles.table}>
            <thead><tr><th scope="col">더 사면</th><th scope="col">평균 산 가격</th><th scope="col">본전까지</th><th scope="col">넣은 돈</th></tr></thead>
            <tbody>
              {rows.map(({ cells: [count, ...cells], mine }) => (
                <tr key={count} data-mine={mine || undefined}>
                  <th scope="row">{count}{mine && <span className="sr-only"> (위에 적은 수)</span>}</th>
                  {cells.map((cell, index) => <td key={index}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function AverageDrop() {
  const { currency, input } = useAverage(), { lead, bars } = averageDrop(input, currency);
  return (
    <>
      <p>{lead}</p>
      {bars.length > 0 && (
        <ul className={styles.bars}>
          {bars.map(({ label, text, share }) => <li key={label}><span>{label} <b>{text}</b></span><i style={{ width: `${share * 100}%` }} /></li>)}
        </ul>
      )}
    </>
  );
}

/** 평균을 정하고 몇 주인지 거꾸로 묻는 칸. 적기 전에는 산 가격과 지금 가격의 가운데를 보여 준다. */
export function AverageGoal() {
  const { currency, texts, input } = useAverage(), middle = middleGoal(input, currency), text = texts.goal ?? (middle ? writeNumber(middle) : ''), goal = readNumber(text);
  return (
    <div data-blanks>
      <p className={`${styles.sentence} ${styles.smaller}`}>
        <span className={styles.phrase}>평균 산 가격이</span>{' '}
        <span className={styles.phrase}><Blank field="goal" name="맞추고 싶은 평균 산 가격" text={text} />{text ? iGa(CURRENCY_UNIT[currency]) : '가'}</span>{' '}
        <span className={styles.phrase}>되려면?</span>
      </p>
      <p className={styles.result} aria-live="polite">{goalAnswer(input, goal, currency)}</p>
    </div>
  );
}

export function AverageFormula() {
  const { currency, input } = useAverage(), { left, right } = averageFormula(input, currency);
  return <p className={styles.formula}>{left} <b>{right}</b></p>;
}
