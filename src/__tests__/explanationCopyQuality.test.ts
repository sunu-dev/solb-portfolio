import { describe, expect, it } from 'vitest';
import { FUNDS, fundQuestions } from '@/lib/fundExploration';
import { EXPLORATION_TOPICS } from '@/lib/contextExploration';

/**
 * 조각을 이어 붙이는 설명에서 생긴 어색함을 막는다(2026-12-13 실기기 지적):
 * 'TSLA 보통주는 보통주는'처럼 겹친 낱말, 한 화면 안에서 같은 문장 반복, 가리킬 말이 없는 '그 하루 변화',
 * 주어가 없는 '나눠봐요', 추천처럼 읽히는 '○○부터 살펴보세요'.
 */
const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(Boolean);
const repeatedWord = (text: string) => text.match(/(?:^|\s)(\S{2,})\s+\1(?=\s|$)/)?.[1];
const BANNED = [/나눠 ?봐요/, /먼저 볼까요/, /부터 살펴보세요/, /그 하루 변화/];

describe('설명 문장 품질', () => {
  it('검사 자체가 실제 결함을 잡는다(음성 확인)', () => {
    expect(repeatedWord('TSLA 보통주는 보통주는 회사의 일부를 소유하는 권리예요.')).toBe('보통주는');
    expect(BANNED.some(rule => rule.test('테슬라부터 살펴보세요.'))).toBe(true);
    expect(repeatedWord('테슬라 주가가 오르면 TSLL도 올라요.')).toBeUndefined();
  });
  it('ETF 설명: 겹친 낱말·같은 문장 반복·가리킬 말 없는 표현이 없다', () => {
    for (const fund of FUNDS) {
      for (const question of Object.values(fundQuestions(fund))) {
        const all = question.paragraphs.flatMap(sentences);
        for (const paragraph of question.paragraphs) {
          expect(repeatedWord(paragraph), `${fund.symbol}/${question.id}: ${paragraph}`).toBeUndefined();
          for (const banned of BANNED) expect(paragraph, `${fund.symbol}/${question.id}`).not.toMatch(banned);
        }
        expect(all.length - new Set(all).size, `${fund.symbol}/${question.id} 같은 문장 반복`).toBe(0);
      }
    }
  });

  it('레버리지·인버스 상품의 첫 설명은 이 상품 이름과 하루 1% 예시로 시작한다', () => {
    for (const fund of FUNDS.filter(item => item.multiple)) {
      const [first] = fundQuestions(fund).target.paragraphs;
      expect(first.startsWith(fund.symbol), fund.symbol).toBe(true);
      expect(first, fund.symbol).toContain('하루 1% 오르면');
    }
  });

  it('산업·시장 설명: 겹친 낱말과 주어 없는 권유가 없다', () => {
    for (const topic of EXPLORATION_TOPICS) {
      const texts = [topic.title, topic.summary, topic.watch, ...topic.steps.flatMap(step => [step.title, step.body])];
      for (const text of texts) {
        expect(repeatedWord(text), `${topic.id}: ${text}`).toBeUndefined();
        for (const banned of BANNED) expect(text, topic.id).not.toMatch(banned);
      }
    }
  });
});
