import { percentText, priceText, signText } from '@/lib/calculators/amounts';
import { returnsOf, type ReturnInput } from '@/lib/calculators/returns';
import { at, clamp, mix, Scene, smooth, Tag, textWidth, type SceneProps } from './sceneParts';
import styles from './Calculators.module.css';

const CLIP = 'hill-frame';

/** 수익률 그림. 깃발이 산 가격이고, 주비가 지금 가격까지 걸어간다. 점선은 본전 높이다. */
export default function HillScene({ shown, told, progress, currency, width, height, alt }: SceneProps<ReturnInput>) {
  const large = width > 400, size = large ? 15.5 : 13, tall = large ? 92 : 62;
  const drawn = returnsOf(shown), result = returnsOf(told);
  if (!drawn || !result) {
    const flat = height * 0.72;
    return <Scene width={width} height={height} alt={alt} back={<path className={styles.road} d={`M0 ${at(flat)}H${width}`} />} joobi={{ x: width * 0.6, y: flat + 2, size: tall }} front={null} />;
  }

  const { trend, ratio } = drawn, up = trend === 'up';
  const rise = trend === 'same' ? 0 : height * 0.4 * clamp(Math.sqrt(Math.abs(ratio)) * 1.4, 0.5, 1);
  // 깃발 위의 글자와 주비 위의 말풍선이 모두 들어가고 남은 높이를 위아래로 나눈다.
  const overFlag = tall * 0.8 + size * 3.1, overJoobi = tall * 1.02 + size * 2.05, above = Math.max(overFlag, up ? rise + overJoobi : overJoobi - rise);
  const base = above + (height - above - (up ? 0 : rise)) * 0.34, goal = up ? base - rise : base + rise;
  const start = width * 0.13, stop = width * 0.59, wayBack = width * 0.775;
  const road = (x: number) => mix(base, goal, smooth(start + width * 0.05, stop - width * 0.08, x));
  const line = Array.from({ length: 61 }, (_, index) => { const x = index * width / 60; return `${index ? 'L' : 'M'}${at(x)} ${at(road(x))}`; }).join('');

  const walked = smooth(0, 1, progress), x = mix(start + tall * 0.3, stop, walked), hop = progress < 1 ? Math.abs(Math.sin(progress * Math.PI * 5)) * tall * 0.09 : 0;
  const pole = tall * 0.8, flagLabel = Math.max(4, start - size * 2.4);
  const change = `${signText(result.ratio)}${percentText(result.ratio)}`, back = `${signText(result.back)}${percentText(result.back)}`;
  const changeX = up ? stop - width * 0.15 : 14, changeY = up ? (goal + base) / 2 : base + size * 2.6, room = up ? wayBack - changeX - 12 : width * 0.34;
  const from = goal + (up ? 5 : -5), to = base + (up ? -4 : 4), tip = up ? -7 : 7, middle = (from + to) / 2, big = large ? 25 : 20;

  return (
    <Scene
      width={width} height={height} alt={alt}
      joobi={{ x, y: road(x) + tall * 0.03 - hop, size: tall, tilt: progress < 1 ? Math.sin(progress * Math.PI * 10) * 4 : 0 }}
      back={<>
        <clipPath id={CLIP}><rect width={width} height={height} rx={large ? 20 : 14} /></clipPath>
        <g clipPath={`url(#${CLIP})`}>
          <path className={styles.hill} data-trend={trend} d={`${line}L${at(width)} ${at(height)}L0 ${at(height)}Z`} />
          <path className={styles.road} data-trend={trend} d={line} />
        </g>
        <path className={styles.nowLine} d={`M${at(start)} ${at(base)}H${at(width - 4)}`} />
        <path className={styles.pole} d={`M${at(start)} ${at(base + 1)}V${at(base - pole)}`} />
        <path className={styles.flag} d={`M${at(start)} ${at(base - pole)}h${at(pole * 0.62)}l${at(-pole * 0.2)} ${at(pole * 0.2)}l${at(pole * 0.2)} ${at(pole * 0.2)}H${at(start)}z`} />
      </>}
      front={<>
        <g opacity={smooth(0.38, 0.6, progress).toFixed(2)}>
          <text x={at(flagLabel)} y={at(base - pole - size * 1.95)} fontSize={size} className={styles.quiet}>산 가격</text>
          <text x={at(flagLabel)} y={at(base - pole - size * 0.6)} fontSize={size} className={styles.heavy}>{priceText(told.bought, currency)}</text>
        </g>
        <Tag x={x} y={road(x) - tall * 1.02} size={size} width={width} text={`지금 ${priceText(mix(told.bought, told.price, walked), currency)}`} />
        {result.trend !== 'same' && (
          <g opacity={smooth(0.75, 1, progress).toFixed(2)}>
            <text className={styles.onColor} x={at(changeX)} y={at(changeY - size * 0.5)} fontSize={at(size * 0.92)}>산 가격에서</text>
            <text className={styles.heavy} data-trend={result.trend} x={at(changeX)} y={at(changeY + big * 0.72)} fontSize={at(Math.min(big, room / textWidth(change, 1)))}>{change}</text>
            <path className={styles.wayBack} d={`M${at(wayBack)} ${at(from)}V${at(to)}M${at(wayBack - 5)} ${at(to + tip)}L${at(wayBack)} ${at(to)}L${at(wayBack + 5)} ${at(to + tip)}`} />
            <text className={styles.onColor} x={at(wayBack + 10)} y={at(middle - size * 0.25)} fontSize={at(size * 0.92)}>본전까지</text>
            <text className={styles.heavy} x={at(wayBack + 10)} y={at(middle + size * 1.05)} fontSize={at(Math.min(size * 1.2, (width - wayBack - 18) / textWidth(back, 1)))}>{back}</text>
          </g>
        )}
      </>}
    />
  );
}
