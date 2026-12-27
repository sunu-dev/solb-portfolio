'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { TrendPoint } from '@/lib/publicCalendar';
import { trendGeometry } from '@/lib/trendGeometry';
import styles from './Calendar.module.css';

/**
 * 한 줄짜리 흐름 그림. 같은 숫자는 아래 표('숫자로 보기')에도 있어 그림을 못 봐도 읽을 수 있다.
 * 값은 그림 위 한 자리에만 적는다. 그림 안에 띄우면 선을 가리고, 휴대폰에서는 손가락에 가려진다.
 */
export default function TrendChart({ points, step, summary }: { points: TrendPoint[]; step: boolean; summary: string }) {
  const [active, setActive] = useState<number | null>(null);
  const { ticks, xs, ys, line } = trendGeometry(points.map(point => point.value), step);
  const last = points.findLastIndex(point => point.value !== null), end = points.length - 1;
  const digits = ticks.some(tick => tick.value % 1 !== 0) ? (ticks.some(tick => (tick.value * 10) % 1 !== 0) ? 2 : 1) : 0;
  // 폭 360에서도 이름이 겹치지 않게 두세 칸마다 적는다. 처음과 끝은 해까지 적어 기간을 알 수 있게 한다.
  const every = points.length > 9 ? 3 : points.length > 5 ? 2 : 1;
  const nearest = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(Math.max(0, Math.min(end, Math.round((event.clientX - box.left) / box.width * end))));
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = { ArrowLeft: (active ?? end + 1) - 1, ArrowRight: (active ?? -1) + 1, Home: 0, End: end }[event.key];
    if (event.key === 'Escape') setActive(null);
    if (target === undefined) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(end, target)));
  };
  const shown = points[active ?? last];
  return (
    <div className={styles.chart}>
      <p className={styles.readout} role="status"><strong>{shown.text}</strong> {shown.label}</p>
      <div className={styles.plotRow}>
        <div className={styles.yAxis} aria-hidden="true">
          {ticks.map(tick => <span key={tick.value} style={{ top: `${tick.y}%` }}>{tick.value.toFixed(digits)}%</span>)}
        </div>
        <div className={styles.plot} role="group" aria-label={`${summary} 좌우 화살표로 하나씩 볼 수 있어요.`} tabIndex={0}
          onPointerMove={nearest} onPointerDown={nearest} onPointerLeave={event => event.pointerType === 'mouse' && setActive(null)} onKeyDown={move} onBlur={() => setActive(null)}>
          {ticks.map(tick => <span key={tick.value} className={styles.gridline} style={{ top: `${tick.y}%` }} />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path d={line} className={styles.line} vectorEffect="non-scaling-stroke" />
          </svg>
          {active !== null && <span className={styles.crosshair} style={{ left: `${xs[active]}%` }} />}
          {ys[last] !== null && <span className={styles.dot} style={{ left: `${xs[last]}%`, top: `${ys[last]}%` }} />}
          {active !== null && active !== last && ys[active] !== null && <span className={styles.dot} style={{ left: `${xs[active]}%`, top: `${ys[active]}%` }} />}
        </div>
      </div>
      <div className={styles.xAxis} aria-hidden="true">
        {points.map((point, index) => (index === end || (index % every === 0 && end - index >= every)) &&
          <span key={point.label} style={{ left: `${xs[index]}%` }} data-edge={index === 0 ? 'start' : index === end ? 'end' : undefined}>
            {index === 0 || index === end ? point.label.replace(/^20/, '').replace(/ \d+일$/, '') : point.short}
          </span>)}
      </div>
    </div>
  );
}
