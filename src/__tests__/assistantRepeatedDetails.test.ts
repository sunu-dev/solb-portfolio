import { describe, expect, it } from 'vitest';
import { cleanAssistantAnswer, type AssistantEvidencePacket } from '@/lib/assistantEvidence';

const source = { id: 'A2', kind: 'article' as const, scope: 'industry' as const,
  title: '국내 반도체주, 최근 닷새 수출 규제 우려로 하락', publisher: '검수용 보도', url: 'https://example.com/A2',
  text: '지난 다섯 거래일 동안 해외 판매 제한 우려가 국내 반도체주에 부담이 됐다.', checkedAt: '2026-11-27', publishedAt: '2026-11-27' };
const packet: AssistantEvidencePacket = { version: 1, symbol: '^KS11', period: '5d', checkedAt: source.checkedAt,
  comparisons: [], gaps: [], evidence: [source] };
const currentStatus = "최근 다섯 거래일로 보면 내렸지만 오늘 장중에는 전날 종가보다 올랐어요. 11월 27일 게시된 '검수용 보도'는 지난 다섯 거래일 동안 해외 판매가 제한될 수 있다는 우려가 국내 반도체주에 부담이 됐다고 전했어요. 구매자가 줄면 매출에 영향을 줄 수 있다는 점이 우려를 키웠지만, 규제 내용과 실제 수출 감소는 아직 확인되지 않았다고 함께 밝혔어요.";
const repeated = '보도는 수출 규제 우려를 반도체주 하락과 연결했지만, 규제 내용과 실제 수출 감소는 확인되지 않았다고 밝혔어요.';
const advice = '원인을 하나로 단정하기보다 규제 내용이나 실제 수출 자료가 새로 나오는지 함께 살펴보는 것이 좋아요.';
const limit = '이 자료만으로는 수출 규제 우려가 하락의 유일한 원인이라고 말하기 어려워요.';
const insight = (text: string, id = 'A2') => ({ kind: 'observation', text, evidenceIds: [id] });
const report = (details: string[], adviceLines = [advice]) => ({ currentStatus, keyAdvice: adviceLines, assistantInsights: details.map(text => insight(text)), followUps: ['규제는 언제 결정되나요?'] });

describe('redundant supplementary details', () => {
  it('drops the reported caveat and generic reminder already covered by the main answer', () => {
    const input = report([repeated, limit]);
    const result = cleanAssistantAnswer(input, packet);
    expect(result).toEqual({ ...input, assistantInsights: [insight(limit)], keyAdvice: [] });
    expect(cleanAssistantAnswer(result, packet)).toEqual(result);
  });

  it('keeps the whole item when another event, direction, qualification or concrete check adds information', () => {
    for (const extra of [
      repeated + ' 12월에 적용 국가가 발표될 예정이에요.',
      repeated.replace('반도체주 하락', '반도체주 상승'),
      repeated.replace('수출 규제 우려', '환율 상승'),
      repeated.replace('규제 내용과 실제 수출 감소', '규제 내용과 12월 수출 감소'),
    ]) {
      const input = report([extra], ['다음 주 관세청의 12월 지역별 수출 자료가 새로 나오는지 함께 살펴보는 것이 좋아요.']);
      expect(cleanAssistantAnswer(input, packet)).toEqual(input);
    }
  });

  it('preserves new technical detail, adoption conditions, and citations in a company answer', () => {
    const input = {
      currentStatus: '시험 부정행위 우려가 커지면서 시선AI의 촬영기기 탐지 기술이 주목받았어요. 실제 도입은 아직 확인되지 않았어요.',
      keyAdvice: [], assistantInsights: [
        insight('AI 안경과 일반 안경의 구분 정확도를 높이고 있다는 내용도 전했어요.'),
        insight('도입 여부와 적용 범위는 각 기관의 보안 기준과 검증 절차에 따라 정해질 전망이에요.'),
      ],
    };
    const result = cleanAssistantAnswer(input, packet);
    expect(result.assistantInsights).toEqual(input.assistantInsights);
  });

  it('keeps unrecognized citations for the normal validator', () => {
    const input = { ...report([], []), assistantInsights: [insight(repeated, 'A9')] };
    expect(cleanAssistantAnswer(input, packet)).toEqual(input);
  });

  it('handles a different industry, reordered facts and reporting verbs', () => {
    const evidence = { ...packet, evidence: [{ ...source, title: '보조금 축소 우려로 전기차주 하락', publisher: '자동차신문' }] };
    const status = '자동차신문은 보조금 축소 우려가 전기차주에 부담이 됐다고 전했어요. 보조금 조건과 실제 판매량은 아직 확인되지 않았어요.';
    const summary = '기사에서는 전기차주 하락의 배경으로 보조금 축소 우려를 꼽았지만, 실제 판매량과 보조금 조건은 확인되지 않았어요.';
    const input = { ...report([summary], ['실제 판매량이나 보조금 조건이 발표되는지 확인하는 게 좋아요.']), currentStatus: status };
    expect(cleanAssistantAnswer(input, evidence)).toEqual({ ...input, assistantInsights: [], keyAdvice: [] });
    for (const different of [summary.replace('보조금 축소', '전날 보조금 축소'), summary.replace('전기차주', '배터리주')]) {
      expect(cleanAssistantAnswer({ ...input, assistantInsights: [insight(different)] }, evidence).assistantInsights).toEqual([insight(different)]);
    }
    const secondReport = { ...source, id: 'A5', publisher: '자동차신문', title: '전기차 보조금 관련 후속 보도' };
    expect(cleanAssistantAnswer(input, { ...evidence, evidence: [...evidence.evidence, secondReport] }).assistantInsights).toEqual(input.assistantInsights);
  });

  it('retains the sole causal caveat when it only occurs in advice', () => {
    expect(cleanAssistantAnswer(report([repeated]), packet).keyAdvice).toEqual([advice]);
  });
});
