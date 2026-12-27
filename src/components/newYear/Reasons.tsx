'use client';

import { useEffect, useRef, useState } from 'react';
import { REST, type Piece } from '@/lib/newYear/cake';
import { forgotHint, reasonLabel } from '@/lib/newYear/copy';
import { FORGOT, REASON_LENGTH, STARTS, updateNewYearPage, type NewYearPage, type Reason } from '@/lib/newYear/store';
import { eulReul } from '@/utils/koreanJosa';
import { Dot } from './CakeArt';
import styles from './diary.module.css';
import hand from './hand.module.css';

const EMPTY: Reason = { text: '', from: [] };
const write = (symbol: string, change: (reason: Reason) => Reason) =>
  updateNewYearPage(page => ({ ...page, reasons: { ...page.reasons, [symbol]: change(page.reasons[symbol] ?? EMPTY) } }));

function ReasonBox({ piece, reason, focus, onEdit }: { piece: Piece; reason: Reason; focus: boolean; onEdit: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null), { symbol, name } = piece;
  // 적는 만큼 줄이 늘어난다. field-sizing을 모르는 브라우저에서는 높이를 직접 맞춘다.
  useEffect(() => {
    const element = box.current;
    if (!element || CSS.supports?.('field-sizing', 'content')) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [reason.text]);
  useEffect(() => { if (focus) box.current?.focus({ preventScroll: true }); }, [focus]);
  const toggle = (start: string) => write(symbol, old => ({ ...old, from: old.from.includes(start) ? old.from.filter(item => item !== start) : [...old.from, start] }));

  return <div className={styles.reason}>
    <div className={styles.who}><Dot rice={piece.rice} />{name}</div>
    <textarea ref={box} rows={2} autoComplete="off" maxLength={REASON_LENGTH} className={`${hand.hand} ${styles.pen}`} aria-label={reasonLabel(name)} placeholder="내 말로 한 줄이면 충분해요"
      value={reason.text} onChange={event => { const text = event.target.value.slice(0, REASON_LENGTH); onEdit(); write(symbol, old => ({ ...old, text })); }} />
    <div className={styles.chips} role="group" aria-label={`${name}${eulReul(name)} 사게 된 시작`}>
      {[...STARTS, FORGOT].map(start => <button key={start} type="button" className={styles.chip} aria-pressed={reason.from.includes(start)} onClick={() => toggle(start)}>{start}</button>)}
    </div>
    {reason.from.includes(FORGOT) && <p className={styles.hint}>{forgotHint(symbol)}</p>}
  </div>;
}

/** 왜 샀는지 적는 자리. 가장 긴 조각의 칸만 먼저 열고 나머지는 고르면 열린다. */
export default function Reasons({ page }: { page: NewYearPage }) {
  const [opened, setOpened] = useState<string[]>([]), [focus, setFocus] = useState<string | null>(null);
  const stocks = page.pieces.filter(piece => piece.symbol !== REST).sort((a, b) => b.pct - a.pct);
  const isOpen = (piece: Piece, i: number) => !i || opened.includes(piece.symbol) || !!page.reasons[piece.symbol]?.text;
  const open = (symbol: string) => setOpened(list => list.includes(symbol) ? list : [...list, symbol]);
  // 첫 글자를 적는 순간 글씨체가 바뀌지 않게, 칸이 생기면 손글씨를 미리 받아 둔다.
  const any = stocks.length > 0;
  useEffect(() => { if (any) void document.fonts?.load('22px "Joobi Hand"', '가').catch(() => {}); }, [any]);

  if (!any) return <p className={styles.hint}>떡을 썰면 가장 긴 조각부터 적을 칸이 생겨요.</p>;
  const closed = stocks.filter((piece, i) => !isOpen(piece, i));
  return <>
    {stocks.filter(isOpen).map(piece => <ReasonBox key={piece.symbol} piece={piece} reason={page.reasons[piece.symbol] ?? EMPTY} focus={focus === piece.symbol} onEdit={() => open(piece.symbol)} />)}
    {closed.length > 0 && <div className={styles.more}>{closed.map(({ symbol, name }) => <button key={symbol} type="button" className={styles.text} onClick={() => { open(symbol); setFocus(symbol); }}>{name}도 적기</button>)}</div>}
  </>;
}
