import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ContextExploration from '@/components/explore/ContextExploration';
import { FUNDS, fundComparisonReason, fundDailyExplanation, fundNextQuestions, fundQuestions, fundScenarioCaption, fundSummary, relatedFunds, type FundQuestionId } from '@/lib/fundExploration';
import { EXPLORATION_TOPICS, explorationTopic } from '@/lib/contextExploration';
import { SECTORS } from '@/lib/sectorExploration';
import { withoutRepeatedGlosses } from '@/utils/repeatedGloss';
import { koreanCompanyNames } from '@/lib/companyBusiness/delivery';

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
      const summary = fundSummary(fund);
      expect(summary.startsWith(fund.symbol), fund.symbol).toBe(true);
      expect(summary, fund.symbol).toContain('하루 1% 오르면');
    }
  });

  it('상품 이해를 차례로 눌러 읽어도 바로 앞 화면의 문장을 되풀이하지 않는다', () => {
    for (const fund of FUNDS) {
      const questions = fundQuestions(fund);
      const daily = fundDailyExplanation(fund);
      const screens: { id: string; text: string[] }[] = [{ id: 'overview', text: [fundSummary(fund), ...(daily ? [daily.period] : [])] }];
      const visited: FundQuestionId[] = [];
      for (let next = fundNextQuestions(fund, undefined, visited)[0]; next; next = fundNextQuestions(fund, next, visited)[0]) {
        visited.push(next);
        screens.push({ id: next, text: questions[next].paragraphs });
      }
      for (let i = 1; i < screens.length; i++) {
        const before = new Set(screens[i - 1].text.flatMap(sentences));
        const repeated = screens[i].text.flatMap(sentences).filter(sentence => before.has(sentence));
        expect(repeated, `${fund.symbol} ${screens[i - 1].id} → ${screens[i].id}`).toEqual([]);
      }
    }
  });

  it('한 회사 주가를 따르는 상품은 지수라고 부르지 않고, 조사도 바꾼 낱말에 맞춘다', () => {
    for (const fund of FUNDS.filter(item => item.underlyingSymbol)) {
      for (const question of Object.values(fundQuestions(fund))) {
        for (const paragraph of question.paragraphs) expect(paragraph, `${fund.symbol}/${question.id}`).not.toMatch(/기초지수|이 지수/);
      }
      expect(fundScenarioCaption('지수가 이틀 연속 +5%: 100 → 105 → 110.25', fund)).toMatch(/^\S+ 주가가 이틀 연속/);
      expect(fundScenarioCaption('지수 +10% 뒤 약 −9.09%', fund)).toMatch(/^\S+ 주가 \+10%/);
    }
  });

  it('비교 이유는 상품마다 다르게 쓴다', () => {
    for (const fund of FUNDS.filter(item => item.multiple)) {
      const reasons = relatedFunds(fund).map(other => fundComparisonReason(fund, other));
      expect(new Set(reasons).size, fund.symbol).toBe(reasons.length);
    }
  });

  it('산업 이야기: 첫 화면 → 수익 질문 → 연결 질문으로 이어 읽어도 같은 문장이 다시 나오지 않는다', () => {
    for (const sector of SECTORS.filter(item => item.id !== 'semiconductors' && EXPLORATION_TOPICS.some(topic => topic.id === `sector:${item.id}:driver`))) {
      const screen = (id: string) => { const topic = explorationTopic(id as never); return [topic.summary, topic.watch, ...topic.steps.map(step => step.body)].filter(Boolean).flatMap(sentences); };
      const intro = sentences(sector.intro);
      const driver = screen(`sector:${sector.id}:driver`), check = screen(`sector:${sector.id}:check`);
      expect(driver.filter(sentence => intro.includes(sentence)), sector.id).toEqual([]);
      expect(check.filter(sentence => driver.includes(sentence)), sector.id).toEqual([]);
      expect(explorationTopic(`sector:${sector.id}:check` as never).steps.length, sector.id).toBe(sector.checks.length);
    }
  });

  it('산업 이야기: 첫 화면 제목은 순서를 권하지 않고, 이미 읽은 질문을 다음으로 띄우지 않는다', () => {
    const questionsOf = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*><span[^>]*aria-hidden="true">(?:다음|함께)/g)].map(match => match[1]);
    const first = renderToStaticMarkup(createElement(ContextExploration, { symbol: 'TSLA', context: '자동차', topics: ['sector:automotive'], industryOnly: true }));
    expect(first).toContain('자동차 분야에는 어떤 회사들이 있나요?');
    expect(first).not.toMatch(/부터 볼까요|먼저 알아둘/);
    expect(questionsOf(first)).not.toContain('자동차 분야에는 어떤 회사들이 있나요?');
    const third = renderToStaticMarkup(createElement(ContextExploration, { symbol: 'TSLA', context: '자동차', topics: ['sector:automotive'], industryOnly: true,
      initialReadingState: { trail: [{ topic: 'sector:automotive:driver' }, { topic: 'sector:automotive:check' }], expanded: true, catalogDismissed: false } }));
    expect(third).toContain('차량에서 배터리로');
    expect(questionsOf(third).length).toBeGreaterThan(0);
    expect(questionsOf(third)).not.toContain(explorationTopic('sector:automotive:driver').title);
  });

  it('산업·시장 설명: 겹친 낱말과 주어 없는 권유가 없다', () => {
    for (const topic of EXPLORATION_TOPICS) {
      const texts = [topic.title, topic.summary, topic.watch, ...topic.steps.flatMap(step => [step.title, step.body])].filter(Boolean);
      for (const text of texts) {
        expect(repeatedWord(text), `${topic.id}: ${text}`).toBeUndefined();
        for (const banned of BANNED) expect(text, topic.id).not.toMatch(banned);
      }
    }
  });

  it('회사 설명: 같은 화면에서 같은 용어 풀이는 처음 한 번만, 굳은 한국어 회사명은 한국어로', () => {
    const [lead, watch] = withoutRepeatedGlosses(['FSD(운전자 감독형 자율주행 기능)와 로보택시(자율주행 차량 호출 서비스)에 집중해요.', 'FSD(운전자 감독형 자율주행 기능) 구독과 로보택시(자율주행 차량 호출 서비스) 이용을 봐요.']);
    expect(lead).toContain('FSD(운전자 감독형');
    expect(watch).toBe('FSD 구독과 로보택시 이용을 봐요.');
    const [a, b] = withoutRepeatedGlosses(['기반 모델(여러 AI 서비스의 바탕 모델)', '대규모 언어 모델(LLM, 대화형 AI의 바탕 모델)']);
    expect(b).toContain('(LLM'); expect(a).toContain('(여러');
    expect(koreanCompanyNames('TSMC·Samsung 같은 위탁 생산 회사')).toBe('TSMC·삼성전자 같은 위탁 생산 회사');
    expect(koreanCompanyNames('Samsung Biologics')).toBe('Samsung Biologics');
  });
});
