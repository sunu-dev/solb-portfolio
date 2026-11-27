import { expect, it } from 'vitest';
import { unsupportedRelativeCause } from '@/lib/assistantAttribution';
import type { AssistantEvidence, AssistantEvidencePacket } from '@/lib/assistantEvidence';

const story: AssistantEvidence = {
  id: 'A1', kind: 'article', scope: 'company', title: '시선AI, 신규 공급 계약 소식에 급등', publisher: '검수용 보도', url: 'https://example.com/story',
  publishedAt: '2026-11-26', checkedAt: '2026-11-26T07:00:00Z',
  text: '시선AI 주가는 신규 공급 계약 소식에 급등했다. 출입 인증 장비를 공급할 업체가 추가됐다는 소식이다. 공급 범위와 실제 납품 시기는 아직 공개되지 않았다. 계약 규모와 앞으로의 매출 증가액은 회사가 발표할 실적을 봐야 알 수 있다.',
};
const packet: AssistantEvidencePacket = {
  version: 1, symbol: '340810.KQ', period: '1d', checkedAt: story.checkedAt, comparisons: [], gaps: [], evidence: [story],
  price: { symbol: '340810.KQ', label: '시선AI', day: '2026-11-26', baselineDay: '2026-11-25', at: '2026-11-26T06:30:00Z', price: 112, changePercent: 12, currency: 'KRW' },
};
const ranking = '같은 날 코스닥 지수는 보합이라 시장 전체보다 회사 쪽 소식이 주가에 더 크게 작용한 것으로 보여요.';
const inverse = '회사 소식보다 시장 전체의 영향이 더 컸어요.';
it('rejects the actual first-generation Haiku inference even with a company catalyst', () => {
  expect(unsupportedRelativeCause({ currentStatus: ranking }, packet)).toBe(true);
  expect(unsupportedRelativeCause({ currentStatus: '검수 보도는 계약을 언급했어요.', keyAdvice: [inverse] }, packet)).toBe(true);
});
it.each([
  '시선AI는 코스닥 지수보다 크게 올랐어요. 보도는 계약 소식을 상승 요인으로 꼽았어요.',
  '회사 소식이 시장 전체보다 더 크게 작용했는지는 확인할 수 없어요.',
  '시장 흐름보다 회사 소식이 더 크게 작용했다고 볼 수는 없어요.',
  '회사 소식이 주가에 영향을 줄 수 있어요.',
])('retains a measured comparison or explicit uncertainty: %s', currentStatus => {
  expect(unsupportedRelativeCause({ currentStatus }, packet)).toBe(false);
});
it('accepts only the direction a relevant primary passage explicitly compares', () => {
  const declared = { ...story, text: story.text + ' 시선AI에 대해서는 시장 전체보다 회사 쪽 소식이 주가에 더 크게 작용했다고 분석했다.' };
  expect(unsupportedRelativeCause({ currentStatus: ranking }, { ...packet, evidence:[declared] })).toBe(false);
  expect(unsupportedRelativeCause({ currentStatus: inverse }, { ...packet, evidence:[declared] })).toBe(true);
  expect(unsupportedRelativeCause({ currentStatus: ranking }, { ...packet, evidence:[{ ...declared, publishedAt: '2026-11-25' }] })).toBe(true);
});
it('does not borrow another issuer’s ranking from a market wrap', () => {
  const wrap = { ...story, scope: 'market' as const, title: '장 마감 시황',
    text: story.text + ' 다른 반도체 기업은 시장 전체보다 회사 쪽 소식이 더 크게 작용했다.' };
  expect(unsupportedRelativeCause({ currentStatus: ranking }, { ...packet, evidence: [wrap] })).toBe(true);
});
