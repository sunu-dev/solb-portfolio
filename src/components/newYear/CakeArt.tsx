import { KNIFE, loopOf, stampMarkup } from '@/lib/newYear/art';
import { layRow, riceOf, slicePath, type Piece } from '@/lib/newYear/cake';
import styles from './art.module.css';

const near = (value: number) => Math.round(value * 10) / 10;

/** 떡 한 조각. 몸통에 옅은 빛을 얹고 오른쪽 끝에 자른 면을 그린다. */
export function Slice({ x0, x1, cy, rx, ry, rice }: { x0: number; x1: number; cy: number; rx: number; ry: number; rice: number }) {
  const { body, face } = riceOf({ rice }), a = near(x0), b = near(x1);
  return <g className={styles.slice}>
    <path d={slicePath(a, b, cy, rx, ry)} fill={body} />
    {b - a > 14 && <path d={`M${a + 3} ${near(cy - ry * .58)}H${b - 7}`} className={styles.shine} strokeWidth={ry * .2} />}
    <ellipse cx={b} cy={cy} rx={rx} ry={ry} fill={face} />
  </g>;
}

type Drawn = readonly Pick<Piece, 'symbol' | 'pct' | 'rice'>[];
/** 조각이 없으면 썰지 않은 흰떡 하나다. */
const orPlain = (pieces: Drawn): Drawn => pieces.length ? pieces : [{ symbol: '', pct: 100, rice: -1 }];

/** 작은 떡 한 줄. 동그라미 친 날의 홈에 쓴다. */
export function MiniCake({ pieces, width = 300, height = 44, ry = 15 }: { pieces: Drawn; width?: number; height?: number; ry?: number }) {
  const list = orPlain(pieces), row = layRow(list, 10, width - 24 - 9 * (list.length - 1), 9);
  // 앞 조각의 자른 면이 뒤 조각을 가리도록 오른쪽부터 그린다.
  return <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{row.map(piece => <Slice key={piece.symbol} x0={piece.x0} x1={piece.x1} cy={height / 2} rx={6} ry={ry} rice={piece.rice} />).reverse()}</svg>;
}
/** 도마 위의 떡(높이 84). 도마가 길면 떡도 길다. 아직 썰지 않았으면 칼이 꽂혀 있다. */
export function CakeThumb({ pieces, width = 132, className }: { pieces: Drawn; width?: number; className?: string }) {
  const list = orPlain(pieces), long = width - 35, row = layRow(list, 13, long - 8 * (list.length - 1), 8);
  return <svg viewBox={`0 0 ${width} 84`} width={width} height="84" className={className} aria-hidden="true">
    <rect x="1" y="20" width={width - 2} height="60" rx="12" className={styles.plank} />
    {row.map(piece => <Slice key={piece.symbol} x0={piece.x0} x1={piece.x1} cy={49} rx={5} ry={15} rice={piece.rice} />).reverse()}
    {!pieces.length && <g transform={`translate(${near(long * .6 - .6)} -1) scale(.62)`}><Knife /></g>}
  </svg>;
}

/** left·right: 끌 수 있다고 알려 주는 화살표를 어느 쪽에 그릴지. */
export function Knife({ left = false, right = false }: { left?: boolean; right?: boolean }) {
  return <>
    {(left || right) && <path d={`${left ? KNIFE.left : ''}${right ? KNIFE.right : ''}`} className={styles.arrows} />}
    <path d={KNIFE.blade} className={styles.blade} />
    <rect x="14.5" y="2" width="15" height="38" rx="6.5" className={styles.grip} />
    <path d={KNIFE.rivets} className={styles.rivets} />
  </>;
}

/** 빨간 펜으로 친 동그라미. fresh면 방금 그리는 것처럼 움직인다. */
export function Loop({ day, fresh = false }: { day: string; fresh?: boolean }) {
  return <svg viewBox="2 0 44 50" preserveAspectRatio="none" aria-hidden="true"><path d={loopOf(day)} pathLength={1} className={`${styles.loop} ${fresh ? styles.drawing : ''}`} /></svg>;
}

export function Stamp({ day, label, fresh = false }: { day: string; label: string; fresh?: boolean }) {
  return <svg viewBox="0 0 124 124" role="img" aria-label={label} className={`${styles.stamp} ${fresh ? styles.hit : ''}`} dangerouslySetInnerHTML={{ __html: stampMarkup(day, 'currentColor') }} />;
}
/** 도장을 찍을 자리. */
export const StampSpot = () => <svg viewBox="0 0 124 124" aria-hidden="true"><circle cx="62" cy="62" r="52" className={styles.spot} /></svg>;

/** 종목과 떡의 색을 잇는 점. */
export const Dot = ({ rice }: { rice: number }) => <i className={styles.dot} style={{ background: riceOf({ rice }).body }} aria-hidden="true" />;
