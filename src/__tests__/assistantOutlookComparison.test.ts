import { describe, expect, it } from 'vitest';
import { outlookOpeningIssue, type AssistantEvidence, type AssistantEvidencePacket } from '@/lib/assistantEvidence';

const release: AssistantEvidence = { id: 'D1', kind: 'publication', scope: 'industry', publisher: '검수 발표처',
  title: '반도체 수출 통계', text: '11월 1∼20일 반도체 수출액은 전년 동기보다 294.4% 늘어 385억 달러였다.',
  publishedAt: '2026-11-23', checkedAt: '2026-11-30', url: 'https://example.org/exports' };
const price: AssistantEvidence = { ...release, id: 'A2', kind: 'article', title: '반도체 가격 동향',
  text: '10월까지 D램 가격 상승이 반도체 수출액 증가에 영향을 미쳤다.', url: 'https://example.org/prices' };
const evidence: AssistantEvidencePacket = { version: 1, sectorOutlook: true, period: '1d', symbol: '^KS11',
  industryFocus: ['semiconductors'], checkedAt: release.checkedAt, comparisons: [], evidence: [release, price], gaps: [] };
const lead = '11월 1~20일 반도체 수출액은 지난해 같은 기간의 약 네 배였어요.';
const normalDetails = '10월까지는 메모리 가격 상승이 수출액 증가에 영향을 줬어요. 11월 1~20일 수출 물량도 늘었는지는 수출액만으로 알 수 없어요.';
const report = (first = lead, detail = normalDetails) => ({
  currentStatus: first + ' 같은 기간 수출 물량도 늘었는지 살펴봐야 해요.',
  assistantInsights: [{ kind: 'observation', text: first, evidenceIds: ['D1'] }], keyAdvice: [detail],
});

describe('업종 원문에 적힌 집계 기간과 배수', () => {
  it('keeps the November provisional exports separate from October memory pricing', () => {
    expect(outlookOpeningIssue(report(), evidence)).toBeUndefined();
    for (const advice of ['11월 1~20일 메모리 가격이 올라서 반도체 수출액이 늘었어요.', '11월 반도체 가격 상승이 수출액 증가에 영향을 줬어요.']) {
      expect(outlookOpeningIssue(report(lead, advice), evidence)).toBe('outlook_comparison');
    }
    // A newly published November article, an exchange rate, or a different commodity does not date memory prices.
    const oil = { ...release, id: 'A3', title: '반도체 운송비', text: '11월 1~20일 반도체 운송 비용과 원유 가격, 환율이 상승했다.' };
    expect(outlookOpeningIssue(report(lead, '11월 메모리 가격이 올라서 반도체 수출액이 늘었어요.'),
      { ...evidence, evidence: [...evidence.evidence, oil] })).toBe('outlook_comparison');
    const current = { ...price, text: '11월 1~20일에는 D램 가격 상승이 반도체 수출 증가에 영향을 줬다.' };
    expect(outlookOpeningIssue(report(lead, '11월 1~20일 메모리 가격이 올라서 반도체 수출액이 늘었어요.'),
      { ...evidence, evidence: [release, current] })).toBeUndefined();
  });

  it('checks the observation window and converts percentage growth to the resulting multiple', () => {
    for (const line of [lead.replace('11월', '10월'), lead.replace('20일', '25일'), lead.replace('네 배', '세 배')]) {
      expect(outlookOpeningIssue(report(line), evidence)).toBe('outlook_comparison');
    }
    expect(outlookOpeningIssue(report(lead.replace('네 배', '3.94배')), evidence)).toBeUndefined();
    const sales = { ...release, text: '9월 1~15일 반도체 기업 매출은 전년 같은 기간보다 50% 감소했다.' };
    const halves = '9월 1~15일 반도체 기업 매출은 전년 같은 기간의 0.5배였어요.';
    expect(outlookOpeningIssue(report(halves), { ...evidence, evidence: [sales] })).toBeUndefined();
    expect(outlookOpeningIssue(report(halves.replace('0.5배', '1.5배')), { ...evidence, evidence: [sales] })).toBe('outlook_comparison');
  });

  it('keeps conditional explanations and the reviewed 11/30 report, and leaves general questions alone', () => {
    for (const details of ['11월 1~20일 메모리 가격이 올라서 수출이 늘었는지는 확인되지 않았어요.',
      '가령 11월 1~20일 반도체 가격 상승으로 같은 물량의 수출액이 늘었다고 가정해 봐요.']) {
      expect(outlookOpeningIssue(report(lead, details), evidence)).toBeUndefined();
    }
    const live = '관세청은 11월 1~20일 반도체 수출이 385억달러로 지난해 같은 기간보다 294.4% 늘었다고 밝혔어요.';
    const background = '올해 10월까지 누적 기준 반도체는 전체 수출의 42.2%로, 지난해 24.4%에서 커졌어요. 한 품목에 기대는 정도가 커져 반도체 가격과 AI 투자 흐름의 영향도 커질 수 있다는 분석이 나왔어요.';
    expect(outlookOpeningIssue(report(live, background), evidence)).toBeUndefined();
    expect(outlookOpeningIssue(report(lead.replace('네 배', '세 배')), { ...evidence, sectorOutlook: undefined })).toBeUndefined();
  });
});
