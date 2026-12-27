import type { Trend } from './amounts';

/** 계산한 결과를 말로 적은 것. 화면은 이 모양만 보고 그린다(src/components/public/calculators). */
export interface AnswerPart { text: string; strong?: true; tone?: Trend }
export interface AnswerRow { label: string; before?: string; value: string; change: string }
export interface CalculatorAnswer {
  lead: string;
  parts: AnswerPart[];
  rows: AnswerRow[];
  /** 그림 아래에 적는 설명 */ caption: string;
  /** 그림을 대신하는 글 */ alt: string;
}

export const strong = (text: string, tone?: Trend): AnswerPart => ({ text, strong: true, ...(tone ? { tone } : {}) });

export const EMPTY_ANSWER: Omit<CalculatorAnswer, 'caption'> = { lead: '빈칸을 채우면 바로 계산해 드려요.', parts: [], rows: [], alt: '아직 적은 숫자가 없어요' };
export const NOT_YET = '위 칸을 채우면 여기도 함께 바뀌어요.';
