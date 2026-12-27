import { calcBollingerBands, calcEMA, calcMACD, calcRSI, calcSMA } from '@/utils/technical';
import type { ChartKind } from './types';

/** 차트 용어 다섯 개가 함께 쓰는 지어낸 종가. 앞의 38일은 평균을 낼 때만 쓰고 뒤의 50일을 그린다. */
export const MADE_UP_PRICES = [
  10110, 10100, 9960, 9870, 9850, 10010, 10150, 10200, 10250, 10050, 10070, 10020, 9970, 10020, 10070, 9960, 10070, 10030, 9910, 9820, 9980, 9880,
  9760, 9730, 9750, 9670, 9870, 9870, 9750, 9940, 10090, 10040, 10120, 10010, 10040, 9940, 9970, 10070, 10060, 10000, 10040, 10040, 10050, 10010,
  10010, 9920, 10030, 9960, 10080, 10180, 10110, 10360, 10270, 10550, 10800, 10700, 10930, 11000, 10940, 11120, 11230, 11330, 11490, 11320, 11330,
  11200, 11330, 11330, 11060, 11110, 10880, 10780, 10710, 10580, 10570, 10580, 10580, 10320, 10050, 9960, 9830, 9670, 9690, 9650, 9800, 9750, 9920, 10000,
];
const SHOWN = 50;
/** 이름표끼리 겹치지 않는 가장 좁은 간격(그림 높이에 대한 %). */
const LABEL_GAP = 13;

export interface ChartLine { name: string; path: string; main: boolean; labelY: number }
export interface ChartBar { x: number; y: number; height: number }
export interface ChartPanel { lines: ChartLine[]; band?: string; bars: ChartBar[]; barWidth: number; guides: { y: number; name: string }[]; zones: { from: number; to: number }[] }

type Series = [name: string, values: number[], main?: boolean];
const round = (value: number) => Math.round(value * 100) / 100;

/** 위에서부터 차례로, 앞 이름표와 겹치면 아래로 민다. 바닥을 넘으면 거꾸로 올린다. */
export function spreadLabels(ys: number[], gap = LABEL_GAP): number[] {
  const order = ys.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y);
  order.forEach((item, i) => { if (i) item.y = Math.max(item.y, order[i - 1].y + gap); });
  order.reverse().forEach((item, i) => { item.y = Math.min(item.y, i ? order[i - 1].y - gap : 100); });
  const placed: number[] = [];
  for (const { y, index } of order) placed[index] = round(y);
  return placed;
}

function panel(series: Series[], { low, high, guides = [], zones = [], histogram, band }: {
  low?: number; high?: number; guides?: [string, number][]; zones?: [number, number][]; histogram?: number[]; band?: [upper: number[], lower: number[]];
}): ChartPanel {
  const all = [...series.flatMap(([, values]) => values), ...(band?.flat() ?? []), ...(histogram ?? [])];
  const bottom = low ?? Math.min(...all), top = high ?? Math.max(...all);
  const x = (index: number) => round(index / (SHOWN - 1) * 100), y = (value: number) => round((top - value) / (top - bottom) * 100);
  const trace = (values: number[]) => values.map((value, index) => `${index ? 'L' : 'M'}${x(index)} ${y(value)}`).join('');
  const labels = spreadLabels([...series.map(([, values]) => y(values.at(-1)!)), ...guides.map(([, value]) => y(value))]);
  return {
    lines: series.map(([name, values, main = false], index) => ({ name, path: trace(values), main, labelY: labels[index] })),
    ...(band ? { band: `${trace(band[0])}${band[1].map((value, index) => `L${x(index)} ${y(value)}`).reverse().join('')}Z` } : {}),
    bars: (histogram ?? []).map((value, index) => ({ x: x(index), y: Math.min(y(value), y(0)), height: round(Math.abs(y(value) - y(0))) })),
    barWidth: round(100 / SHOWN * 0.55),
    guides: guides.map(([name, value]) => ({ name, y: y(value) })),
    zones: zones.map(([from, to]) => ({ from: y(to), to: y(from) })),
  };
}

const shown = (values: number[]) => values.slice(-SHOWN);

export function chartPanels(chart: Exclude<ChartKind, 'candle'>): ChartPanel[] {
  const price = shown(MADE_UP_PRICES);
  if (chart === 'average') return [panel([['가격', price], ['20일 평균', shown(calcSMA(MADE_UP_PRICES, 20)), true]], {})];
  if (chart === 'rsi') return [
    panel([['가격', price]], {}),
    panel([['RSI', shown(calcRSI(MADE_UP_PRICES)), true]], { low: 0, high: 100, guides: [['70 과매수', 70], ['30 과매도', 30]], zones: [[70, 100], [0, 30]] }),
  ];
  if (chart === 'macd') {
    const { macd, signal, histogram } = calcMACD(MADE_UP_PRICES);
    return [
      panel([['12일 평균', shown(calcEMA(MADE_UP_PRICES, 12)), true], ['26일 평균', shown(calcEMA(MADE_UP_PRICES, 26))]], {}),
      panel([['MACD', shown(macd), true], ['시그널선', shown(signal)]], { guides: [['0', 0]], histogram: shown(histogram) }),
    ];
  }
  const bands = calcBollingerBands(MADE_UP_PRICES).slice(-SHOWN), upper = bands.map(point => point.upper), lower = bands.map(point => point.lower);
  return [panel([['위쪽 선', upper], ['20일 평균', bands.map(point => point.middle)], ['가격', price, true], ['아래쪽 선', lower]], { band: [upper, lower] })];
}

export interface Candle { name: string; rising: boolean; note: string; prices: { name: string; value: number; y: number }[]; body: { top: number; height: number }; wick: { top: number; height: number } }

/** 오른 날과 내린 날을 같은 눈금으로 나란히 그린다. */
export function candles(): Candle[] {
  const low = 9400, high = 10900, y = (value: number) => round((high - value) / (high - low) * 100);
  const day = (name: string, note: string, open: number, close: number, top: number, bottom: number): Candle => {
    const prices: [string, number][] = [['고가', top], ['시가', open], ['종가', close], ['저가', bottom]];
    return {
      name, note, rising: close > open, prices: prices.sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ name: label, value, y: y(value) })),
      body: { top: y(Math.max(open, close)), height: round(Math.abs(y(open) - y(close))) }, wick: { top: y(top), height: round(y(bottom) - y(top)) },
    };
  };
  return [day('오른 날', '양봉', 10000, 10500, 10800, 9700), day('내린 날', '음봉', 10300, 9800, 10600, 9500)];
}
