import type { ReactNode } from 'react';
import type { Currency } from '@/lib/calculators/amounts';
import styles from './Calculators.module.css';

/** 그림 하나가 받는 것. 그림은 이 값만 보고 그려서, 서버에서도 움직이는 도중에도 같은 함수를 쓴다. */
export interface SceneProps<Input> {
  /** 지금 그릴 모양. 숫자가 바뀌는 동안에는 두 값의 사이다. */ shown: Input;
  /** 글자로 적을 숫자 */ told: Input;
  /** 이야기가 흘러간 정도. 0이면 시작, 1이면 끝 */ progress: number;
  currency: Currency;
  width: number;
  height: number;
  /** 그림을 대신하는 글 */ alt: string;
}

export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** from에서 to까지 부드럽게 0에서 1로 바뀐다. */
export function smooth(from: number, to: number, value: number): number {
  const amount = clamp((value - from) / (to - from), 0, 1);
  return amount * amount * (3 - 2 * amount);
}
/** 좌표는 소수 한 자리면 넉넉하다. 서버와 브라우저가 적는 값도 같아진다. */
export const at = (value: number) => Math.round(value * 10) / 10;

/** 앱 글꼴(굵기 760, 자간 −0.03em)에서 잰 글자 폭. 서버에서는 글자를 잴 수 없어 미리 재어 둔 값을 쓴다. */
export const textWidth = (text: string, size: number) =>
  [...text].reduce((width, letter) => width + (/[가-힣]/.test(letter) ? 0.84 : letter === '%' ? 0.95 : letter === '1' ? 0.45 : /[\d+−=?]/.test(letter) ? 0.63 : 0.27), 0) * size;

/** 뜻은 옅게, 숫자는 굵게 적는 한 줄. 색이 깔린 곳(on)에서는 뜻도 진하게 적어야 읽힌다. */
export function Label({ x, y, size, name, value, on }: { x: number; y: number; size: number; name: string; value: string; on?: 'light' | 'deep' }) {
  return (
    <text x={at(x)} y={at(y)} fontSize={size}>
      <tspan className={on === 'deep' ? undefined : on ? styles.onColor : styles.quiet}>{name}</tspan>
      <tspan className={styles.heavy} dx={at(size * 0.3)}>{value}</tspan>
    </text>
  );
}

/** 주비 머리 위의 말풍선. (x, y)는 꼬리 끝이고, 그림 밖으로 나가지 않는다. */
export function Tag({ x, y, size, text, width }: { x: number; y: number; size: number; text: string; width: number }) {
  const wide = textWidth(text, size) + size * 1.7, tall = size * 2.05, center = clamp(x, wide / 2 + 1, width - wide / 2 - 1);
  return (
    <>
      <rect className={styles.tag} x={at(center - wide / 2)} y={at(y - tall)} width={at(wide)} height={at(tall)} rx={at(tall / 2)} />
      <path className={styles.tag} d={`M${at(x - 5)} ${at(y - 1)}h10l-5 6z`} />
      <text className={styles.tagText} x={at(center)} y={at(y - tall / 2 + size * 0.36)} fontSize={size} textAnchor="middle">{text}</text>
    </>
  );
}

/** 뒤·주비·앞의 세 겹. 겹의 자리를 바꾸지 않아야 움직이는 동안 주비 그림이 깜박이지 않는다. */
export function Scene({ width, height, alt, back, front, joobi }: {
  width: number; height: number; alt: string; back: ReactNode; front: ReactNode;
  /** (x, y)는 발밑의 가운데, size는 키 */ joobi: { x: number; y: number; size: number; tilt?: number };
}) {
  return (
    <svg className={styles.scene} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt}>
      <g>{back}</g>
      <image
        href="/illustrations/joobi/sprout-rig-384.webp" width="384" height="384"
        transform={`translate(${at(joobi.x)} ${at(joobi.y)}) rotate(${at(joobi.tilt ?? 0)}) scale(${(joobi.size / 290).toFixed(3)}) translate(-184 -338)`}
      />
      <g>{front}</g>
    </svg>
  );
}
