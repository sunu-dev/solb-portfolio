import { expect, it } from 'vitest';
import { answerParagraphs, withoutQuestionHeading } from '@/lib/answerParagraphs';

it('preserves prices, dates, qualifications and every original word while separating a long answer', () => {
  const text = '2026-11-09 가격은 78.32달러였어요. 가격이 올랐다는 사실만으로 특정 뉴스가 원인이라고 단정할 수는 없어요. '.repeat(5);
  const result = answerParagraphs(text);
  expect(result.length).toBeGreaterThan(1);
  expect(result.join('')).toBe(text);
  expect(result.every(p => !p.endsWith('78.'))).toBe(true);
});
it('keeps brief answers and explicit paragraphs intact', () => {
  expect(answerParagraphs('짧은 설명이에요.')).toEqual(['짧은 설명이에요.']);
  expect(answerParagraphs('첫 설명.\n\n다음 설명.')).toEqual(['첫 설명.', '다음 설명.']);
  expect(answerParagraphs('')).toEqual([]);
});

it('strips only a leading copy of the submitted question from a new or saved answer', () => {
  const question = 'ETF가 뭐야?';
  const explanation = '여러 자산을 묶어 주식처럼 거래하는 펀드예요.';
  expect(withoutQuestionHeading(`## **${question}**\n\n질문: ${question}\n${explanation}`, question)).toBe(explanation);
  expect(withoutQuestionHeading(`${question} ${explanation}`, question)).toBe(explanation);
  expect(withoutQuestionHeading(question, question)).toBe('');
  for (const original of ['ETF가 왜 내려? 다른 질문이에요.', '“ETF가 뭐야?”는 자주 나오는 질문이에요.', explanation + ' ' + question]) {
    expect(withoutQuestionHeading(original, question)).toBe(original);
  }
  expect(withoutQuestionHeading('수익률이 -3%야?\n전날 대비예요.', '수익률이 +3%야?')).toContain('-3%');
});
