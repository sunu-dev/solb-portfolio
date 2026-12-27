'use client';

import { Fragment, useState } from 'react';
import { useMounted, useNewYearPage } from '@/hooks/useNewYearPage';
import { togglePiece, type Piece } from '@/lib/newYear/cake';
import { NEW_YEAR_PAGE as COPY, NEW_YEAR_TITLE, cakeAnswer, type Move } from '@/lib/newYear/copy';
import type { NewYearDay } from '@/lib/newYear/days';
import { updateNewYearPage } from '@/lib/newYear/store';
import type { StockPick } from '@/lib/stockPicks';
import art from './art.module.css';
import DayPicker from './DayPicker';
import styles from './diary.module.css';
import Keepsake from './Keepsake';
import Reasons from './Reasons';
import RiceCake, { type Glide } from './RiceCake';
import StockPicks from './StockPicks';

/** 자리가 모자라면 문장 사이에서 먼저 줄을 바꾼다. 띄어쓰기는 덩어리 밖에 두어야 남는다. */
const Lines = ({ text }: { text: readonly string[] }) => <>{text.map(line => <Fragment key={line}><span className={styles.line}>{line}</span>{' '}</Fragment>)}</>;
/** '40%예요'처럼 숫자와 끝말이 붙은 자리에서는 줄을 바꾸지 않는다. */
const Head = ({ text }: { text: string }) => { const tail = text.match(/\S*%\S*$/)?.[0]; return tail ? <>{text.slice(0, -tail.length)}<span className={styles.line}>{tail}</span></> : <>{text}</>; };
const MOVES: { value: Move; label: string }[] = [{ value: 1, label: '10% 오르면' }, { value: 0, label: '그대로' }, { value: -1, label: '10% 내리면' }];

function Answer({ pieces, move, hint, onMove }: { pieces: readonly Piece[]; move: Move; hint: boolean; onMove: (move: Move) => void }) {
  const answer = cakeAnswer(pieces, move);
  if (!answer) return <div aria-live="polite">
    <p className={styles.answer}>종목을 고르면 떡이 썰려요</p>
    <p className={styles.after}><Lines text={['고를 때마다 가장 긴 조각이 반으로 나뉘어요.', '네 종목까지 고를 수 있어요.']} /></p>
  </div>;
  return <>
    <div aria-live="polite">
      <p className={styles.answer}><Head text={answer.head} /></p>
      <p className={styles.after}><span className={styles.line}>{answer.when}</span>{' '}<span className={styles.line}>{answer.total}<b className={move > 0 ? styles.up : move < 0 ? styles.down : undefined}>{answer.amount}</b> {answer.then}</span></p>
    </div>
    <div className={styles.moves} role="group" aria-label="가장 긴 조각의 가격이 달라지면">
      {MOVES.map(({ value, label }) => <button key={value} type="button" aria-pressed={move === value} onClick={() => onMove(value)}>{label}</button>)}
    </div>
    {hint && <p className={styles.hint}><Lines text={['칼을 끌거나 떡을 눌러서 길이를 맞춰요.', '한 칸이 5%예요.']} /></p>}
  </>;
}

/**
 * 새해 첫 장. 떡을 썰고, 산 이유를 적고, 챙길 날에 동그라미를 치고, 도장을 찍는다.
 * 적은 것은 이 브라우저에만 저장한다(lib/newYear/store). 서버가 만든 화면은 빈 장이고, 저장된 장이 있으면 그린 뒤에 바꿔 보인다.
 */
export default function Diary({ days }: { days: NewYearDay[] }) {
  const page = useNewYearPage(), mounted = useMounted();
  const [move, setMove] = useState<Move>(0), [glide, setGlide] = useState<Glide>(null), [cutOnce, setCutOnce] = useState(false);
  const { pieces, marks } = page;
  const change = (next: Piece[], how: Glide) => { setMove(0); setGlide(how); updateNewYearPage(old => ({ ...old, pieces: next })); };
  const pick = (stock: StockPick) => change(togglePiece(pieces, stock), 'cut');

  return <div className={`${art.paper} ${styles.book}`} data-ready={mounted || undefined}>
    <div className={styles.leaf}>
      <h1 className={styles.title}>{NEW_YEAR_TITLE}</h1>
      <p className={styles.lead}>{COPY.lead}</p>
      <section className={styles.part} aria-labelledby="cake">
        <h2 id="cake">{COPY.cake.title}</h2>
        <p><Lines text={COPY.cake.lead} /></p>
        <StockPicks pieces={pieces} onToggle={pick} />
        <RiceCake pieces={pieces} move={move} glide={glide} onCut={(next, how) => { setCutOnce(true); change(next, how); }} />
        <Answer pieces={pieces} move={move} hint={pieces.length > 1 && !cutOnce && !page.stamped} onMove={value => { setGlide('grow'); setMove(value); }} />
      </section>
      <section className={styles.part} aria-labelledby="reasons">
        <h2 id="reasons">{COPY.reasons.title}</h2>
        <p><Lines text={COPY.reasons.lead} /></p>
        <Reasons page={page} />
      </section>
    </div>
    <div className={styles.leaf}>
      <section className={styles.part} aria-labelledby="days">
        <h2 id="days">{COPY.days.title}</h2>
        <p><Lines text={COPY.days.lead} /></p>
        <DayPicker days={days} marks={marks} />
      </section>
      <Keepsake page={page} days={days} />
    </div>
  </div>;
}
