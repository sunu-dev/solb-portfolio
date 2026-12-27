/** 작은 흐름 그림의 자리 계산. 단위는 그림 칸에 대한 %라 화면 폭이 달라도 글자와 선 굵기는 그대로다. */
export interface TrendGeometry { ticks: { value: number; y: number }[]; xs: number[]; ys: (number | null)[]; line: string }

const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10];
const round = (value: number) => Math.round(value * 100) / 100;

/** 눈금 3~5개로 자료를 감싸는 깔끔한 범위. */
export function tickValues(values: readonly number[]): number[] {
  const low = Math.min(...values), high = Math.max(...values);
  const step = STEPS.find(size => Math.ceil(high / size) - Math.floor(low / size) <= 4) ?? 20;
  const from = Math.floor(low / step), to = Math.max(Math.ceil(high / step), from + 2);
  return Array.from({ length: to - from + 1 }, (_, i) => round((from + i) * step));
}

/** `step`: 정한 값이 다음 결정까지 그대로 이어지는 자료(기준금리)는 계단으로 그린다. 값이 없는 달에서는 선이 끊긴다. */
export function trendGeometry(values: readonly (number | null)[], step: boolean): TrendGeometry {
  const known = values.filter((value): value is number => value !== null);
  const ticks = tickValues(known), low = ticks[0], high = ticks.at(-1)!;
  const y = (value: number) => round((high - value) / (high - low) * 100);
  const xs = values.map((_, index) => values.length === 1 ? 100 : round(index / (values.length - 1) * 100));
  const ys = values.map(value => value === null ? null : y(value));
  const runs: number[][] = [];
  ys.forEach((value, index) => { if (value === null) return; if (index && ys[index - 1] !== null) runs.at(-1)!.push(index); else runs.push([index]); });
  const path = (run: number[]) => run.map((index, order) => !order ? `M${xs[index]} ${ys[index]}` : step ? `H${xs[index]}V${ys[index]}` : `L${xs[index]} ${ys[index]}`).join('');
  return { ticks: ticks.map(value => ({ value, y: y(value) })), xs, ys, line: runs.filter(run => run.length > 1).map(path).join('') };
}
