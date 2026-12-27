'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { CAKE, STEP, cutAt, knifeAt, layCake, longest, pctAt, placeNames, type Piece } from '@/lib/newYear/cake';
import { knifeLabel, type Move } from '@/lib/newYear/copy';
import { Knife, Slice } from './CakeArt';
import styles from './diary.module.css';

/** 떡이 새 길이로 옮겨 가는 빠르기. 칼질은 살짝 튕기고, 끄는 동안에는 손을 바로 따라온다. */
export type Glide = 'cut' | 'drag' | 'grow' | null;
const GLIDE_MS = { cut: 420, drag: 110, grow: 420 } as const;
type Shown = Piece & { grow: number };

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (from: number, to: number, k: number) => from + (to - from) * k;

function useGlide(goal: Shown[], glide: Glide): Shown[] {
  const [shown, setShown] = useState(goal), live = useRef(goal);
  const key = JSON.stringify(goal);
  useEffect(() => {
    const target = JSON.parse(key) as Shown[], from = new Map(live.current.map(piece => [piece.symbol, piece]));
    const ms = glide && !calm() ? GLIDE_MS[glide] : 0;
    let frame = 0, start = 0;
    const step = (now: number) => {
      start ||= now;
      const x = ms ? Math.min(1, (now - start) / ms) : 1;
      const k = glide === 'drag' ? 1 - (1 - x) ** 3 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
      live.current = x < 1 ? target.map(piece => ({ ...piece, pct: mix(from.get(piece.symbol)?.pct ?? 0, piece.pct, k), grow: mix(from.get(piece.symbol)?.grow ?? 1, piece.grow, k) })) : target;
      setShown(live.current);
      if (x < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key, glide]);
  // 조각이 늘거나 줄면 첫 그림부터 맞는 개수로 그린다. 새 조각은 길이 0에서 자라난다.
  return shown.length === goal.length && shown.every((piece, i) => piece.symbol === goal[i].symbol) ? shown
    : goal.map(piece => shown.find(old => old.symbol === piece.symbol) ?? (glide ? { ...piece, pct: 0 } : piece));
}

const near = (value: number) => Math.round(value * 10) / 10;
/** 서버가 그릴 때 쓰는 폭. 브라우저에서 재기 전까지는 이 폭으로 그린 그림을 옆으로 늘려 보인다. */
const FIRST_WIDTH = 354;

export default function RiceCake({ pieces, move, glide, onCut }: { pieces: Piece[]; move: Move; glide: Glide; onCut: (pieces: Piece[], glide: Glide) => void }) {
  const host = useRef<HTMLDivElement>(null), names = useRef<HTMLUListElement>(null), held = useRef<number | null>(null);
  const [width, setWidth] = useState(FIRST_WIDTH), [, remeasure] = useState(0);
  const top = longest(pieces), goal = pieces.map(piece => ({ ...piece, grow: piece.symbol === top?.symbol ? 1 + move * .1 : 1 }));
  const shown = useGlide(goal, glide);
  const { at } = layCake(width, shown.length ? shown : [{ symbol: '', name: '', pct: 100, rice: -1, grow: 1 }]);
  // 칼 두 개가 가까우면 그 사이의 화살표는 서로 겹치므로 그리지 않는다.
  const stands = pieces.slice(1).map((_, knife) => (at[knife]?.x1 ?? 0) + 10), apart = (knife: number) => !(Math.abs(stands[knife + 1] - stands[knife]) < 44);
  const { middle: cy, ry, rx } = CAKE, end = at[at.length - 1].x1, plainEnd = move && shown.length ? layCake(width, shown.map(piece => ({ ...piece, grow: 1 }))).at.at(-1)!.x1 : end;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { if (element.clientWidth) setWidth(element.clientWidth); });
    observer.observe(element);
    const fontsCame = () => remeasure(count => count + 1);
    document.fonts?.addEventListener?.('loadingdone', fontsCame);
    return () => { observer.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fontsCame); };
  }, []);

  // 이름은 조각 가운데에 두고, 겹치면 옆으로 민다. 이름이 길어 한 줄에 다 못 들어가면 고르게 줄인다.
  useLayoutEffect(() => {
    const labels = [...names.current?.children ?? []] as HTMLElement[];
    if (!labels.length || labels.length !== at.length) return;
    const measure = () => labels.map(label => label.getBoundingClientRect().width);
    labels.forEach(label => { label.style.maxWidth = ''; });
    let widths = measure();
    const gaps = 10 * (labels.length - 1);
    if (widths.reduce((sum, value) => sum + value, gaps) > width) {
      const fair = (width - gaps) / labels.length, spare = widths.reduce((sum, value) => sum + Math.max(0, fair - value), 0), long = widths.filter(value => value > fair).length;
      labels.forEach((label, i) => { if (widths[i] > fair) label.style.maxWidth = `${Math.floor(fair + spare / long)}px`; });
      widths = measure();
    }
    placeNames(width, at, widths).forEach((x, i) => { labels[i].style.left = `${near(x)}px`; });
  });

  const pctUnder = (event: { clientX: number }, knife: number) => {
    const box = host.current!.getBoundingClientRect();
    return pctAt((event.clientX - box.left) * width / box.width, width, pieces.length, knife);
  };
  const cut = (knife: number, pct: number, how: Glide): boolean => {
    const next = cutAt(pieces, knife, pct), moved = next[knife].pct !== pieces[knife].pct;
    if (moved || move) onCut(next, how);
    return moved;
  };
  const chop = (element: Element | null | undefined, frames: Keyframe[], ms: number) => { if (element && !calm()) element.animate(frames, ms); };

  const grab = (event: PointerEvent<HTMLButtonElement>, knife: number) => {
    if (event.button) return;
    held.current = knife;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (move) onCut(pieces, 'drag');
  };
  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    if (held.current === null || !cut(held.current, pctUnder(event, held.current), 'drag')) return;
    chop(event.currentTarget, [{ transform: 'none' }, { transform: 'translateY(5px)' }, { transform: 'none' }], 150);
  };
  const letGo = () => { held.current = null; };
  const press = (event: KeyboardEvent<HTMLButtonElement>, knife: number) => {
    const by = ({ ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, Home: -100, End: 100 } as Record<string, number>)[event.key];
    if (!by) return;
    event.preventDefault();
    cut(knife, knifeAt(pieces, knife) + by, 'drag');
  };
  // 떡을 누르면 가장 가까운 칼이 그 자리로 온다.
  const tap = (event: MouseEvent<HTMLDivElement>) => {
    if (pieces.length < 2 || (event.target as Element).closest('button')) return;
    const nearest = pieces.slice(1).map((_, knife) => ({ knife, off: Math.abs(knifeAt(pieces, knife) - pctUnder(event, knife)) })).sort((a, b) => a.off - b.off)[0].knife;
    if (cut(nearest, pctUnder(event, nearest), 'cut')) chop(host.current?.querySelectorAll('button')[nearest], [{ transform: 'translateY(-10px)' }, { transform: 'translateY(6px)', offset: .6 }, { transform: 'none' }], 320);
  };

  return <>
    <div ref={host} className={styles.cake} onClick={tap}>
      <svg viewBox={`0 0 ${width} ${CAKE.height}`} preserveAspectRatio="none" aria-hidden="true">
        <rect x=".8" y="38" width={width - 1.6} height="98" rx="17" className={styles.board} />
        <path d={`M14 122C${near(width * .3)} 116 ${near(width * .6)} 128 ${width - 16} 121M${near(width * .55)} 50C${near(width * .7)} 47 ${near(width * .85)} 53 ${width - 14} 49`} className={styles.grain} />
        {at.map(piece => <Slice key={piece.symbol} x0={piece.x0} x1={piece.x1} cy={cy} rx={rx} ry={ry} rice={piece.rice} />).reverse()}
        {pieces.length < 2 && <g transform={`translate(${width - 45} 0)`}><Knife /></g>}
        {Math.abs(plainEnd - end) > .5 && <path className={styles.ghost}
          d={`M${near(plainEnd)} ${cy - ry}A${rx} ${ry} 0 0 1 ${near(plainEnd)} ${cy + ry}${plainEnd > end ? `M${near(end + 4)} ${cy - ry}H${near(plainEnd)}M${near(end + 4)} ${cy + ry}H${near(plainEnd)}` : ''}`} />}
      </svg>
      {pieces.slice(1).map((right, knife) => {
        const { label, text } = knifeLabel(pieces[knife], right), now = knifeAt(pieces, knife);
        return <button key={knife} type="button" role="slider" className={styles.knife} style={{ left: near(stands[knife]) }}
          aria-label={label} aria-valuemin={now - pieces[knife].pct + 1} aria-valuemax={now + right.pct - 1} aria-valuenow={now} aria-valuetext={text}
          onPointerDown={event => grab(event, knife)} onPointerMove={drag} onPointerUp={letGo} onPointerCancel={letGo} onKeyDown={event => press(event, knife)}>
          <svg viewBox="0 0 44 132" aria-hidden="true"><Knife left={apart(knife - 1)} right={apart(knife)} /></svg>
        </button>;
      })}
    </div>
    {pieces.length > 0 && <ul ref={names} className={styles.names}>{pieces.map(piece => <li key={piece.symbol}><span>{piece.name}</span><b>{piece.pct}%</b></li>)}</ul>}
  </>;
}
