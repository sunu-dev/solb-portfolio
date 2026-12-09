import { expect, it } from 'vitest';
import { assistantFollowUps, withoutUnaskedDataNote } from '@/lib/assistantEvidence';
import { assistantQuestionPrompt } from '@/lib/assistantQuestion';
import { mentionedAssistantStocks } from '@/lib/assistantSubject';

// From the 2026-12-09 live quality run: a term question got a note about missing company sales data.
it('drops an unasked missing-data note from a term answer', () => {
  const answer = 'HBM은 메모리 칩을 쌓아 데이터를 빠르게 주고받게 만든 메모리예요.\nAI 연산에 중요한 부품이에요.\n다만 이 질문에 대한 현재 자료에는 회사별 매출이나 계약 내용이 없어서, 특정 회사가 HBM을 얼마나 팔고 있는지는 말할 수 없어요.';
  expect(withoutUnaskedDataNote(answer, 'HBM이 뭐야?')).toBe('HBM은 메모리 칩을 쌓아 데이터를 빠르게 주고받게 만든 메모리예요.\nAI 연산에 중요한 부품이에요.');
  const company = '엔비디아는 데이터센터용 반도체를 팔아 돈을 벌어요. 다만 이번 공개 자료에는 이 기간의 가격 움직임 원인이 담겨 있지 않아서, 오늘 움직임의 이유는 확인할 수 없어요.';
  expect(withoutUnaskedDataNote(company, '엔비디아는 뭘로 돈 벌어?')).toBe('엔비디아는 데이터센터용 반도체를 팔아 돈을 벌어요.');
  const provided = 'HBM은 칩을 쌓아 만든 고성능 메모리예요.\n이번 자료에는 특정 회사의 사업 설명이나 가격 움직임이 제공되지 않아서, 어느 회사가 얼마나 팔고 있는지는 말할 수 없어요.';
  expect(withoutUnaskedDataNote(provided, 'HBM이 뭐야?')).toBe('HBM은 칩을 쌓아 만든 고성능 메모리예요.');
});

it('keeps the note when the reader asked about a move, and never empties an answer', () => {
  const cause = '오늘은 전날보다 내렸어요. 다만 이번 자료에는 원인 기사가 없어서 이유는 확인할 수 없어요.';
  expect(withoutUnaskedDataNote(cause, '마이크론 왜 떨어졌어?')).toBe(cause);
  const only = '이번 자료에는 관련 내용이 없어서 말할 수 없어요.';
  expect(withoutUnaskedDataNote(only, 'HBM이 뭐야?')).toBe(only);
});

it('drops suggestions that ask the reader back or question Joobi itself', () => {
  const kept = assistantFollowUps([
    'HBM이 일반 메모리와 어떻게 다른지 더 알고 싶나요?',
    '금리가 내릴 때 어떤 업종이 특히 유리한지 궁금해요?',
    '주가가 내린 이유를 뉴스만으로 단정하기 어려운 까닭은?',
    'HBM이 일반 메모리(DRAM)와 어떻게 다른지 궁금하신가요?',
    'AI 데이터센터에서 HBM이 실제로 어떻게 쓰이는지 알고 싶으신가요?',
    'HBM과 일반 D램은 어떻게 달라?',
  ]);
  expect(kept[0]).toBe('HBM과 일반 D램은 어떻게 달라?');
  expect(kept.join(' ')).not.toMatch(/싶나요|싶으신가요|궁금하신가요|궁금해요\?|단정/);
});

it('tells the example rewrite to keep the company role and direction', () => {
  const prompt = assistantQuestionPrompt({ text: '예를 들어 설명해 줘', symbol: 'MU', market: 'us', period: '1d', unclearTerms: [],
    history: [{ question: '마이크론 왜 떨어졌어?', answer: '메모리 가격이 꺾일 수 있다는 전망이 나왔어요.' }] }, {});
  expect(prompt).toContain('[예시 규칙]');
  expect(prompt).toContain('사과를 파는 과수원');
  expect(prompt).toContain('같은 방향');
  const simpler = assistantQuestionPrompt({ text: '더 쉽게 설명해 줘', symbol: 'MU', market: 'us', period: '1d', unclearTerms: [],
    history: [{ question: '마이크론 왜 떨어졌어?', answer: '메모리 가격이 꺾일 수 있다는 전망이 나왔어요.' }] }, {});
  expect(simpler).not.toContain('[예시 규칙]');
});

it('reads SK하이닉스 as the company, not the US ticker SK hidden in its name', () => {
  expect(mentionedAssistantStocks('SK하이닉스 지금 사면 오를까?')).toEqual([{ symbol: '000660.KS', label: 'SK하이닉스' }]);
  expect(mentionedAssistantStocks('NVDA는 왜 올랐어?').map(hit => hit.symbol)).toEqual(['NVDA']);
  expect(mentionedAssistantStocks('SK 사도 될까?').map(hit => hit.symbol)).toContain('SK');
});
