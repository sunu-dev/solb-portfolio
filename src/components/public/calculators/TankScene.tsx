import { moneyText, priceText, sharesText } from '@/lib/calculators/amounts';
import { averageOf, type AverageInput } from '@/lib/calculators/average';
import { at, clamp, Label, mix, Scene, smooth, Tag, textWidth, type SceneProps } from './sceneParts';
import styles from './Calculators.module.css';

const CLIP = 'tank-inside';

/** 그림 왼쪽에 적는 한 줄. y는 글자 밑줄, on은 글자 뒤에 깔린 색, from은 나타나기 시작하는 때. */
interface Line { y: number; text: readonly [string, string]; on?: 'light' | 'deep'; from?: number }

/**
 * 물타기 그림. 폭은 주식 수, 높이는 가격이라 물의 넓이가 넣은 돈이다.
 * progress 0에서는 두 물이 칸막이로 나뉘어 있고, 칸막이가 올라가면 섞여 평균 높이가 된다.
 */
export default function TankScene({ shown, told, progress, currency, width, height, alt }: SceneProps<AverageInput>) {
  const large = width > 400, size = large ? 15.5 : 13, tall = large ? 88 : 60, top = tall + size * 3.4, bottom = height - size * 2.3, corner = large ? 28 : 20;
  const rim = top - size * 1.9, side = width - 1.5;
  const glass = `M1.5 ${at(rim)}V${at(bottom - corner)}Q1.5 ${at(bottom)} ${corner + 1.5} ${at(bottom)}H${at(side - corner)}Q${at(side)} ${at(bottom)} ${at(side)} ${at(bottom - corner)}V${at(rim)}`;
  const tank = <><clipPath id={CLIP}><path d={`${glass}Z`} /></clipPath><path className={styles.inside} d={`${glass}Z`} /></>;
  const drawn = averageOf(shown), result = averageOf(told);
  if (!drawn || !result) return <Scene width={width} height={height} alt={alt} back={tank} joobi={{ x: width / 2, y: bottom - 5, size: tall }} front={<path className={styles.glass} d={glass} />} />;

  const { bought, price, more } = shown, highest = Math.max(bought, price), down = price < bought, up = price > bought, mixed = more > 0;
  const level = (value: number) => bottom - value / highest * (bottom - top), wallAt = width * shown.owned / drawn.shares, nowLine = level(price);

  // 칸막이가 올라간 뒤(0.26)부터 양쪽 높이가 평균으로 모이고, 물결은 점점 잦아든다.
  const flow = clamp((progress - 0.26) / 0.74, 0, 1), eased = 1 - (1 - flow) ** 3, lift = smooth(0.14, 0.32, progress), spread = Math.max(1, eased * width * 0.5);
  const left = mix(bought, drawn.average, eased), right = mix(price, drawn.average, eased);
  const swing = (large ? 13 : 8) * Math.min(1, Math.abs(bought - price) / highest * 5) * (1 - flow) ** 1.5 * Math.min(1, flow * 9);
  const surface = (x: number) => level(mixed ? mix(left, right, smooth(wallAt - spread, wallAt + spread, x)) : bought) + swing * Math.sin(x / width * 8 - flow * 15);
  const columns = [...Array.from({ length: Math.ceil(width / 6) }, (_, index) => index * 6), wallAt - spread, wallAt, wallAt + spread, width].filter(x => x >= 0 && x <= width).sort((a, b) => a - b);
  const line = (y: (x: number) => number) => columns.map((x, index) => `${index ? 'L' : 'M'}${at(x)} ${at(y(x))}`).join('');
  const fill = (y: (x: number) => number) => `${line(y)}L${at(width)} ${at(bottom)}L0 ${at(bottom)}Z`;

  // 주비는 산 주식 쪽에 떠 있다가 물을 따라 흘러간다.
  const x = mixed ? mix(clamp(wallAt / 2, tall * 0.6, width - tall * 0.6), width * 0.74, smooth(0.3, 0.95, progress)) : width * 0.74, y = surface(x);

  const pad = size * 0.95, higher = Math.min(level(bought), nowLine), lower = Math.max(level(bought), nowLine), averageLine = level(result.average);
  const priceLabel = { bought: ['산 가격', priceText(told.bought, currency)], price: ['지금 가격', priceText(told.price, currency)], same: ['산 가격 = 지금 가격', priceText(told.bought, currency)] } as const;
  const lowerLabel = down ? priceLabel.price : priceLabel.bought;
  // 색이 깔린 곳에 적는 글을 위에서부터 모은다: 손실이나 이익, 둘 중 낮은 가격, 지금 가치. 자리가 모자라면 빼거나 위로 올린다.
  const lines: Line[] = [];
  if (Math.abs(nowLine - averageLine) > size * 1.75) lines.push({ y: (nowLine + averageLine) / 2 + size * 0.36, text: [down ? '손실' : '이익', moneyText(result.gain, currency)], on: down ? 'deep' : 'light', from: 0.72 });
  if (up || down) lines.push(bottom - lower > size * 2.1 ? { y: lower + size * 1.45, text: lowerLabel, on: 'light' } : { y: lower - size * 0.55, text: lowerLabel, on: down ? 'deep' : 'light' });
  if (bottom - lower > size * 5.2) lines.push({ y: bottom - size * 0.95, text: ['지금 가치', moneyText(result.worth, currency)], on: 'light' });

  const end = ([name, value]: Line['text']) => pad + textWidth(name + value, size) + size * 0.3;
  /** 칸막이에 걸리는 글자는 칸막이가 올라간 뒤에 보인다. */
  const label = ({ y: baseline, text, on, from = 0 }: Line) => {
    const opacity = mixed ? Math.min(end(text) > wallAt - 6 ? smooth(0.24, 0.42, progress) : 1, from ? smooth(from, from + 0.28, progress) : 1) : 1;
    return <g key={text[0]} opacity={opacity.toFixed(2)}><Label x={pad} y={baseline} size={size} name={text[0]} value={text[1]} on={on} /></g>;
  };
  /** 칸막이가 있던 자리의 점선. 글자를 지나는 줄에서는 끊는다. */
  const seam = () => {
    let from = surface(wallAt) + 6, path = '';
    for (const { y: baseline, text } of lines) {
      if (wallAt < pad - 4 || wallAt > end(text) + 4) continue;
      if (baseline - size > from) path += `M${at(wallAt)} ${at(from)}V${at(baseline - size)}`;
      from = Math.max(from, baseline + size * 0.45);
    }
    return `${path}M${at(wallAt)} ${at(from)}V${at(bottom)}`;
  };
  const now = <path className={styles.nowLine} d={`M2 ${at(nowLine)}H${at(width - 2)}`} />;
  /** 물 밑에 적는 주식 수. 칸이 좁으면 가까운 끝에 붙인다. */
  const count = (from: number, to: number, text: string) => {
    const center = (from + to) / 2, fits = to - from >= textWidth(text, size) + 6;
    const place = fits ? { x: at(center), textAnchor: 'middle' as const } : center < width / 2 ? { x: 2, textAnchor: 'start' as const } : { x: at(width - 2), textAnchor: 'end' as const };
    return <text className={styles.quiet} {...place} y={at(bottom + size * 1.65)} fontSize={size}>{text}</text>;
  };

  return (
    <Scene
      width={width} height={height} alt={alt}
      joobi={{ x, y: y + tall * 0.16, size: tall, tilt: clamp((surface(x + 8) - surface(x - 8)) / 16 * 40, -14, 14) }}
      back={<>
        {tank}
        {up && <path clipPath={`url(#${CLIP})`} className={styles.air} d={`M0 ${at(nowLine)}H${width}V${at(bottom)}H0Z`} />}
        {mixed && progress > 0.3 && <path className={styles.ghost} d={`M1 ${at(level(bought))}H${at(wallAt)}V${at(level(drawn.average))}`} opacity={smooth(0.3, 0.7, progress).toFixed(2)} />}
        {up && now}
      </>}
      front={<>
        <g clipPath={`url(#${CLIP})`}>
          {down && <path className={styles.deepWater} d={fill(surface)} />}
          <path className={styles.water} d={fill(column => (down ? Math.max(surface(column), nowLine) : surface(column)))} />
          <path className={styles.shine} d={line(surface)} />
          {mixed && <path className={styles.border} d={seam()} opacity={smooth(0.3, 0.6, progress).toFixed(2)} />}
        </g>
        {mixed && lift < 1 && (
          <rect
            className={styles.wall} x={at(wallAt - 2.5)} y={at(top - size * 2.4)} width="5" height={at(bottom - top + size * 2.2)} rx="2.5"
            opacity={(1 - lift).toFixed(2)} transform={`translate(0 ${at(-lift * (bottom - top) * 0.7)})`}
          />
        )}
        {!up && now}
        <path className={styles.glass} d={glass} />
        {label({ y: higher - size * 0.62, text: down ? priceLabel.bought : up ? priceLabel.price : priceLabel.same, from: 0.5 })}
        {lines.map(label)}
        <Tag x={x} y={y - tall * 0.9} size={size} width={width} text={`평균 ${priceText(mixed ? mix(told.bought, result.average, eased) : told.bought, currency)}`} />
        {mixed ? <>{count(0, wallAt, `가진 ${sharesText(told.owned)}`)}{count(wallAt, width, `더 산 ${sharesText(told.more)}`)}</> : count(0, width, `가진 ${sharesText(told.owned)}`)}
      </>}
    />
  );
}
