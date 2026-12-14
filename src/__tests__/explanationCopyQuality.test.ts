import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import ContextExploration from '@/components/explore/ContextExploration';
import { FUNDS, fundComparisonReason, fundDailyExplanation, fundNextQuestions, fundQuestions, fundScenarioCaption, fundSummary, relatedFunds, type FundQuestionId } from '@/lib/fundExploration';
import { EXPLORATION_TOPICS, explorationFollowupReason, explorationTopic } from '@/lib/contextExploration';
import { SECTORS, classifiedSectors } from '@/lib/sectorExploration';
import { withoutRepeatedGlosses } from '@/utils/repeatedGloss';
import { koreanCompanyNames } from '@/lib/companyBusiness/delivery';

/**
 * 조각을 이어 붙이는 설명에서 생긴 어색함을 막는다(2026-12-13 실기기 지적):
 * 'TSLA 보통주는 보통주는'처럼 겹친 낱말, 한 화면 안에서 같은 문장 반복, 가리킬 말이 없는 '그 하루 변화',
 * 주어가 없는 '나눠봐요', 추천처럼 읽히는 '○○부터 살펴보세요'.
 */
const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(Boolean);
const repeatedWord = (text: string) => text.match(/(?:^|\s)(\S{2,})\s+\1(?=\s|$)/)?.[1];
// '나눠봐요'만 막았더니 '나눠 보세요·나누어 봐요·…을 나눠요'가 남았다(2026-12-13 현대자동차 걷기) — 같은 부류를 함께 막는다.
const BANNED = [/(나눠|나누어) ?(봐요|보세요|봐야|보고)/, /(나눠|나누어)요/, /먼저 볼까요/, /부터 (살펴보세요|살펴봐요|볼까요)/, /그 하루 변화/];
/** 설명 문장을 담은 원본 파일. 화면 조립을 거치지 않는 문장(회사 이야기·근거·시장 안내)도 같은 규칙으로 본다. */
const CONTENT_FILES = ['src/lib/companyStories.ts', 'src/lib/guideCompanyEvidence.ts', 'src/lib/guideConnections.ts', 'src/lib/sectorExploration.ts',
  'src/lib/businessSubsectors.ts', 'src/lib/contextExploration.ts', 'src/lib/fundExploration.ts', 'src/lib/fundLearning.ts',
  'src/config/marketGuides.ts', 'src/config/marketWatch.ts', 'src/components/analysis/StockReturnBrief.tsx'];

describe('설명 문장 품질', () => {
  it('검사 자체가 실제 결함을 잡는다(음성 확인)', () => {
    expect(repeatedWord('TSLA 보통주는 보통주는 회사의 일부를 소유하는 권리예요.')).toBe('보통주는');
    expect(BANNED.some(rule => rule.test('테슬라부터 살펴보세요.'))).toBe(true);
    for (const probe of ['서버와 PC 판매를 나눠 보세요', '사업별 매출을 먼저 나누어 봐요.', '달러 가격과 환율을 나눠요', '역할이 분명한 기업부터 살펴봐요'])
      expect(BANNED.some(rule => rule.test(probe)), probe).toBe(true);
    expect(BANNED.some(rule => rule.test('주식을 여러 주로 나눠 발행해요.'))).toBe(false);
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

  it('비교 이유는 상품마다 다르게 쓴다 — 같은 문장을 모든 비교 상품에 붙이지 않는다', () => {
    for (const fund of FUNDS) {
      const reasons = relatedFunds(fund).map(other => fundComparisonReason(fund, other)).filter(Boolean);
      expect(new Set(reasons).size, fund.symbol).toBe(reasons.length);
    }
  });

  it('질문 제목은 답이 실제로 다루는 내용을 묻는다 — 무엇에 투자하나요에는 그 상품의 대상을 답한다', () => {
    for (const fund of FUNDS) {
      const target = fundQuestions(fund).target;
      if (target.title.includes('무엇에 투자하는')) expect(target.paragraphs.join(' '), fund.symbol).toContain(fund.symbol);
    }
  });

  it('같은 종류 안에서는 투자 대상이 겹치는 상품을 먼저 비교한다', () => {
    expect(relatedFunds(FUNDS.find(fund => fund.symbol === 'CIBR')!)[0].symbol).toBe('HACK');
  });

  it('배수가 없는 상품의 확인할 것에 배수 변경을 적지 않는다', () => {
    for (const fund of FUNDS.filter(item => !item.multiple)) expect(fundQuestions(fund).watch.paragraphs.join(' '), fund.symbol).not.toContain('배수 변경');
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

  it('설명 원본 파일 전체에 지시형 표현이 남아 있지 않다', () => {
    for (const file of CONTENT_FILES) {
      const source = readFileSync(file, 'utf8');
      for (const rule of BANNED) expect(source.match(rule)?.[0], `${file}: ${rule}`).toBeUndefined();
    }
  });

  it('국내 종목에는 미국 주식 환율 질문을, 다른 산업을 읽을 때는 반도체·AI 질문을 앞에 두지 않는다', () => {
    const questionsOf = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*><span[^>]*aria-hidden="true">(?:다음|함께)/g)].map(match => match[1]);
    const read = (symbol: string, trail: { topic: string }[]) => renderToStaticMarkup(createElement(ContextExploration, { symbol, context: '자동차', topics: ['sector:automotive'], industryOnly: true,
      initialReadingState: { trail, expanded: true, catalogDismissed: false } } as never));
    const currency = explorationTopic('currency').title;
    expect(questionsOf(read('005380.KS', [{ topic: 'compare' }]))).not.toContain(currency);
    expect(read('005380.KS', [{ topic: 'compare' }])).not.toContain(currency);
    expect(questionsOf(read('TSLA', [{ topic: 'compare' }]))).toContain(currency);
    // 남은 질문이 둘뿐인 화면(비교 → 실적, 금리)에서도 칩·AI 질문이 '함께' 자리에 오지 않아야 한다(운영 현대차 걷기에서 발견).
    for (const trail of [[{ topic: 'earnings' }], [{ topic: 'compare' }, { topic: 'earnings' }], [{ topic: 'compare' }, { topic: 'earnings' }, { topic: 'leaders' }, { topic: 'rates' }]])
      expect(questionsOf(read('005380.KS', trail)), JSON.stringify(trail)).not.toContain(explorationTopic('ai').title);
    expect(read('005380.KS', [{ topic: 'compare' }, { topic: 'earnings' }])).toContain(explorationTopic('ai').title);
  });

  it('산업을 읽다 일반 질문으로 넘어가도 연결되지 않은 산업이나 첫 화면 질문을 버튼으로 띄우지 않는다', () => {
    // 2026-12-14 삼성바이오로직스 걷기: 기업 비교 다음 버튼이 '산업용 가스 분야에는…', 첫 화면 질문도 '더 보기'에 다시 나왔다.
    const questionsOf = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*><span[^>]*aria-hidden="true">(?:다음|함께)/g)].map(match => match[1]);
    const byName = new Map(SECTORS.map(sector => [sector.name, sector]));
    for (const sector of SECTORS.filter(item => item.id !== 'semiconductors')) {
      const near = new Set<string>([sector.id, ...(sector.parent ? [sector.parent] : []), ...sector.connections, ...SECTORS.filter(item => item.parent === sector.id).map(item => item.id)]);
      for (const trail of [[{ topic: `sector:${sector.id}:driver` }, { topic: 'compare' }], [{ topic: `sector:${sector.id}:driver` }, { topic: `sector:${sector.id}:check` }, { topic: 'compare' }]]) {
        const html = renderToStaticMarkup(createElement(ContextExploration, { symbol: sector.companies[0], context: sector.name, topics: [`sector:${sector.id}`], industryOnly: true,
          initialReadingState: { trail, expanded: true, catalogDismissed: false } } as never));
        // 첫 화면(종목이 속한 산업의 회사 목록)으로 읽은 질문은 '더 보기'에도 다시 두지 않는다.
        const entry = classifiedSectors(sector.companies[0]).sectors[0];
        if (entry) expect(html, `${sector.id}`).not.toContain(`>${entry.name} 분야에는 어떤 회사들이 있나요? →<`);
        for (const title of questionsOf(html)) {
          const other = title.match(/^(.+) 분야에는 어떤 회사들이 있나요\?$/)?.[1];
          if (other) expect(near.has(byName.get(other)!.id), `${sector.id} → ${title}`).toBe(true);
        }
      }
    }
  }, 30_000);

  it('확인 질문에는 질문과 어긋나는 공통 안내 문장을 붙이지 않는다', () => {
    for (const sector of SECTORS.filter(item => item.id !== 'semiconductors'))
      expect(explorationFollowupReason(`sector:${sector.id}:driver`, `sector:${sector.id}:check`)).toBe('');
  });

  it('상품 종류마다 이어 읽는 두 질문(수익·함정)이 같은 질문으로 읽히지 않는다', () => {
    // 2026-12-14 운영 XLC 걷기: '이 산업이 잘되면 ETF도 오르나요?' 다음이 '산업이 성장하면 관련 ETF도 꼭 오르나요?'였다.
    const words = (text: string) => new Set(text.replace(/[^가-힣A-Za-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 2).map(w => w.replace(/(은|는|이|가|을|를|도|만|면|요)$/, '')));
    const seen = new Set<string>();
    for (const fund of FUNDS) {
      if (seen.has(fund.kind) || fund.multiple) continue; seen.add(fund.kind);
      const q = fundQuestions(fund); const a = words(q.returns.title); const b = words(q.pitfall.title);
      const shared = [...a].filter(w => b.has(w)).length;
      expect(shared / (a.size + b.size - shared), `${fund.kind}: ${q.returns.title} / ${q.pitfall.title}`).toBeLessThan(0.4); // 예전 산업 0.50·퀄리티 0.43, 모멘텀(무엇인지 / 늦었는지) 0.30
    }
  });

  it('기업 비교와 실적 읽기는 이어 읽을 때 같은 내용을 되풀이하지 않는다', () => {
    const compare = explorationTopic('compare').steps.map(step => step.body).join(' ');
    // 실적 읽기가 다루는 '전망을 바꾼 이유'·'비용이 더 늘면 이익이 준다'를 비교 화면에 다시 쓰지 않는다.
    expect(compare).not.toMatch(/전망을 바꾼|더 늘면/);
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
