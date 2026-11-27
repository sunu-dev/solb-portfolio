import { expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
import { assistantAsksAboutPriceMove, assistantNeedsArticles, assistantQuestionPrompt, assistantGenerationModel, assistantReasoningEffort, assistantReportIssue, assistantContextIssue } from '@/lib/assistantQuestion';
import { cleanAssistantAnswer, type AssistantEvidencePacket } from '@/lib/assistantEvidence';
import { callClaudeAnalysis } from '@/lib/claudeAnalysis';
import { parseAnalysisResponse } from '@/lib/aiAnalysisResponse';
import { estimateAiCostUsd } from '@/lib/aiCostLedger';

const question = resolveAssistantSubject({ text: '그럼 국내는?', unclearTerms: [], market: 'us', history: [{
  question: '어제 미국 반도체주는 왜 떨어졌어?', answer: '미국 반도체주는 수출 규제 발표 후 하락했어요.',
  symbol: 'GENERAL', industryFocus: ['semiconductors'], market: 'us', period: '1d', sessionReference: 'previous',
}] }).question;
// Synthetic market snapshot, never an actual quote or news report.
const evidence: AssistantEvidencePacket = { version: 1, symbol: '^KS11', period: '1d', checkedAt: '2026-11-27T04:00:00Z',
  industryFocus: ['semiconductors'], comparisons: [], gaps: ['국내 업종 원문 미확보'],
  price: { symbol: '091160.KS', label: 'KODEX 반도체 ETF', price: 10200, currency: 'KRW', changePercent: 2,
    day: '2026-11-26', baselineDay: '2026-11-25', at: '2026-11-26T06:30:00Z', sessionState: 'closed' },
  evidence: [{ id: 'P1', kind: 'price', title: 'KODEX 반도체 ETF', text: '11월 25일 종가 대비 26일 종가 2% 상승',
    url: 'https://example.com/fixture', publisher: '검수 자료', publishedAt: '2026-11-26', checkedAt: '2026-11-27T04:00:00Z' }] };

it('keeps the US catalyst out of the evidence instructions for Korea', () => {
  expect(question.market).toBe('kr');
  expect(assistantQuestionPrompt(question, { evidence })).toContain('직전 답변의 기사와 원인은 새 시장의 근거가 아니에요');
});

it('refreshes the country price and uses only price evidence for the next period comparison', () => {
  expect(assistantAsksAboutPriceMove(question)).toBe(true);
  expect(assistantNeedsArticles(question)).toBe(true);
  const history = [...question.history!, { question: question.text, answer: '직전 답변', market: question.market }];
  const weekly = { ...question, text: '최근 일주일도 그래?', history };
  expect(assistantAsksAboutPriceMove(weekly)).toBe(true);
  expect(assistantNeedsArticles(weekly)).toBe(false);
  expect(assistantAsksAboutPriceMove({ ...weekly, history: [...history, { question: 'ETF는 무슨 뜻이야?', answer: '용어 설명' }] })).toBe(false);
});

it.skipIf(process.env.JOOBI_COUNTRY_REVIEW !== '1')('reviews one real generated answer on fixed evidence', async () => {
  process.loadEnvFile('.env.local');
  const model = assistantGenerationModel(question);
  const result = await callClaudeAnalysis(assistantQuestionPrompt(question, { evidence }), false, true, false, true, assistantReasoningEffort(question), model);
  const report = cleanAssistantAnswer(parseAnalysisResponse(result.text, true, result.finishReason, undefined, true), evidence);
  mkdirSync('artifacts/chat-quality', { recursive: true });
  writeFileSync('artifacts/chat-quality/country-switch.json', JSON.stringify({ model, estimatedUsd: estimateAiCostUsd(model, result.usage), answer: report.currentStatus, advice: report.keyAdvice, insights: report.assistantInsights, conclusion: report.conclusion }, null, 2));
  expect(assistantReportIssue(report, evidence, true)).toBeUndefined();
  expect(assistantContextIssue(report, question)).toBeUndefined();
}, 55000);
