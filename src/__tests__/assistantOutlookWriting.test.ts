import { describe, expect, it } from 'vitest';
import { cleanAssistantAnswer, outlookOpeningIssue, type AssistantEvidence, type AssistantEvidencePacket } from '@/lib/assistantEvidence';
import { analysisResponseSchema } from '@/lib/aiAnalysisResponse';
import { assistantReportIssue } from '@/lib/assistantQuestion';
import { assistantRepairPrompt } from '@/lib/assistantRepair';
import { isOutlookDetailQuestion } from '@/lib/assistantSectorOutlook';

const at = '2026-11-23T06:00:00Z';
const release: AssistantEvidence = { kind: 'publication', id: 'D1', scope: 'industry', title: '11월 반도체 수출',
  text: '11월 1~20일 반도체 수출액은 전년 동기 대비 294.4% 늘어 385억 달러를 기록했다.',
  publishedAt: at, checkedAt: at, url: 'https://example.com/exports', publisher: '통계 발표' };
const background: AssistantEvidence = { ...release, id: 'A2', kind: 'article', title: '반도체 가격 동향', text: '10월까지 반도체 가격이 올랐다.' };
const packet: AssistantEvidencePacket = { version: 1, sectorOutlook: true, period: '1d', symbol: '^KS11',
  industryFocus: ['semiconductors'], checkedAt: at, comparisons: [], evidence: [release, background], gaps: [] };
const lead = '11월 1~20일 반도체 수출액은 지난해 같은 기간보다 294.4% 늘었어요.';
const condition = '더 많이 팔린 건지 보려면 같은 기간의 수출 물량도 함께 봐야 해요.';
const title = '수출액이 늘면 판매량도 늘어난 건가요?';
const detail = '수출액에는 팔린 수량과 한 개당 가격이 함께 반영돼요.';
const question = '반도체는 어떨 것 같아?';
const report = (opening = lead, id = 'D1') => ({
  currentStatus: opening + ' ' + condition, assistantInsights: [{ kind: 'observation', evidenceIds: [id], text: opening }],
  outlookDetailQuestion: title, keyAdvice: [detail], followUps: ['수출 물량은 어떤 뜻인가요?', '단가는 어떻게 구하나요?'],
  conclusion: { signal: 'neutral', desc: '' },
});

describe('업종 전망 생성 결과', () => {
  it('preserves a dated, attributed observation, its comparison and the question its detail answers', () => {
    const cleaned = cleanAssistantAnswer(report(), packet, question);
    expect(cleaned).toMatchObject(report());
    expect(assistantReportIssue(cleaned, packet, true)).toBeUndefined();
    expect(analysisResponseSchema(true, true, false, true, true).properties).toHaveProperty('outlookDetailQuestion');
    expect(analysisResponseSchema(true, true, false, true).properties).not.toHaveProperty('outlookDetailQuestion');
  });

  it('checks decimal percentages and amounts against the cited business source, even without a price quote', () => {
    expect(outlookOpeningIssue(report(lead, 'A2'), packet)).toBe('outlook_source');
    expect(outlookOpeningIssue(report('11월 1~20일 반도체 수출액은 385억 달러였어요.', 'A2'), packet)).toBe('outlook_source');
    expect(outlookOpeningIssue(report(lead.replace('294.4', '29.4')), packet)).toBe('outlook_source');
  });

  it('requests one targeted repair for a missing or incorrect comparison, an unrelated quote or a dense opening', () => {
    expect(outlookOpeningIssue(report(lead.replace('지난해 같은 기간보다 ', '')), packet)).toBe('outlook_comparison');
    expect(outlookOpeningIssue(report(lead.replace('지난해 같은 기간보다', '지난달보다')), packet)).toBe('outlook_comparison');
    const line = report();
    expect(outlookOpeningIssue({ ...line, assistantInsights: [{ ...line.assistantInsights[0], text: release.text }] }, packet)).toBe('outlook_source');
    expect(outlookOpeningIssue({ ...line, currentStatus: line.currentStatus + ' 하루 ETF 가격도 있어요.' }, packet)).toBe('outlook_opening');
    expect(assistantRepairPrompt('', 'outlook_comparison', true)).toContain('비교한 기간');
  });

  it('also accepts qualitative technology reporting in English and leaves a price-only answer usable', () => {
    const source: AssistantEvidence = { ...background, title: 'US technology companies', text: 'Technology companies presented a new chip prototype.' };
    const usPacket: AssistantEvidencePacket = { ...packet, symbol: '^GSPC', industryFocus: ['technology'], evidence: [source] };
    expect(outlookOpeningIssue(report('미국 기술 기업들이 새 칩 시제품을 선보였어요.', source.id), usPacket)).toBeUndefined();
    const priceOnly = { currentStatus: '최근 거래일 기술주 ETF는 올랐어요. 하루 가격으로 다음 분기 매출을 알기는 어려워요.', assistantInsights: [] };
    expect(outlookOpeningIssue(priceOnly, { ...usPacket, evidence: [] })).toBeUndefined();
  });

  it('only exposes a valid disclosure when its own, non-repeating explanation remains', () => {
    for (const value of ['A1 수출 물량?', '자세히 읽어요', title + '\n', '<b>질문</b>?', '뉴스 https://example.com?'])
      expect(isOutlookDetailQuestion(value)).toBe(false);
    expect(cleanAssistantAnswer({ ...report(), keyAdvice: [lead] }, packet, question)).not.toHaveProperty('outlookDetailQuestion');
    expect(cleanAssistantAnswer(report(), packet, '반도체는 왜 올랐어?')).not.toHaveProperty('outlookDetailQuestion');
  });
});
