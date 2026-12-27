import type { SiteLink } from '@/config/siteLinks';
import type { QnA, SourceLink } from '@/lib/publicCalendarCopy';

/** 이름과 값 한 쌍. 계산 그림의 한 칸이나 막대 하나에 쓴다. */
export type Term = [name: string, value: string];

export interface FormulaCase { label?: string; left: Term; sign: '×' | '÷'; right: Term; result: Term }
export interface BarPanel { label?: string; bars: { name: string; value: number; text: string }[]; note: string }
export interface OrderBook { sells: [price: string, count: number][]; buys: [price: string, count: number][] }
export type ChartKind = 'average' | 'candle' | 'rsi' | 'macd' | 'bollinger';

export type Picture = { title: string; lead?: string; note?: string } & (
  | { kind: 'steps'; steps: [string, string][] }
  | { kind: 'formula'; cases: FormulaCase[] }
  | { kind: 'bars'; panels: BarPanel[] }
  | { kind: 'book'; book: OrderBook }
  | { kind: 'chart'; chart: ChartKind }
  | { kind: 'dots'; levels: { rate: string; count: number }[] }
);

/** 비교표. 문장이 들어가는 표는 `stack`을 켜서 휴대폰에서 한 줄씩 펼친다. */
export interface WordTable { title: string; lead?: string; head: string[]; rows: string[][]; note?: string; stack?: boolean }

export interface WordPage {
  /** 주소. 한 번 정하면 바꾸지 않는다. */
  slug: string;
  /** 앱 사전의 같은 용어. 뜻을 따로 적지 않으면 첫 용어의 뜻을 그대로 쓴다. */
  ids: string[];
  name: string;
  /** 검색에서 함께 찾는 다른 이름 */
  aliases?: string[];
  /** 한 줄 뜻. 제목 아래와 검색 결과 제목에 쓴다. */
  summary: string;
  meaning?: string;
  example?: string;
  picture?: Picture;
  tables?: WordTable[];
  news: { phrase: string; meaning: string }[];
  mine: string;
  /** 날짜나 시각은 여기 적지 않고 일정 화면으로 보낸다. */
  seeAlso?: SiteLink[];
  compare: { name: string; text: string; slug?: string }[];
  faqs: QnA[];
  /** 주비 질문창에 미리 적어 둘 질문 */
  ask: string;
  sources: SourceLink[];
}

export interface WordGroup { id: string; title: string; note: string; words: WordPage[] }
