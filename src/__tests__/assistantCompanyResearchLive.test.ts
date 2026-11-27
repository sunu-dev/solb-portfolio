/** Opt-in only: up to two searches and one generation. Requires a fresh explicit user budget. */
import { it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
it.skipIf(process.env.JOOBI_LIVE_COMPANY_RESEARCH !== '1')('researches and answers the Anthropic IPO question end to end', async () => {
  process.loadEnvFile('.env.local');
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { companyResearchPacket } = await import('@/lib/assistantCompanyResearch');
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  const { assistantQuestionPrompt, assistantReportIssue, assistantContextIssue } = await import('@/lib/assistantQuestion');
  const { callClaudeAnalysis } = await import('@/lib/claudeAnalysis');
  const { parseAnalysisResponse } = await import('@/lib/aiAnalysisResponse');
  const q = resolveAssistantSubject({ text: '앤스로픽이 상장하면 어떨거 같아', unclearTerms: [] }).question;
  const packet = companyResearchPacket(q)!;
  if (process.env.JOOBI_COMPANY_RESEARCH_REPLAY_ONLY === '1') {
    const savedPacket = JSON.parse(readFileSync('/private/tmp/joobi-company-research-evidence.json', 'utf8'));
    const { report } = JSON.parse(readFileSync('/private/tmp/joobi-company-research-answer.json', 'utf8'));
    const { cleanAssistantAnswer } = await import('@/lib/assistantEvidence');
    expect(assistantReportIssue(cleanAssistantAnswer(report, savedPacket), savedPacket, true)).toBeUndefined();
    expect(assistantContextIssue(report, q)).toBeUndefined();
    return;
  }

  if (process.env.JOOBI_COMPANY_RESEARCH_SUPPLEMENT_ONLY === '1') {
    packet.evidence = JSON.parse(readFileSync('/private/tmp/joobi-company-research-evidence.json', 'utf8')).evidence;
    packet.evidence = await collectAssistantArticles(packet, undefined, false, undefined, 1);
    writeFileSync('/private/tmp/joobi-company-research-supplement.json', JSON.stringify(packet));
    const { companyResearchCoverage } = await import('@/lib/assistantCompanyResearch');
    expect(companyResearchCoverage(packet.evidence).business).toBe(true);
    return;
  }
  packet.evidence = await collectAssistantArticles(packet);
  writeFileSync('/private/tmp/joobi-company-research-evidence.json', JSON.stringify(packet));
  expect(packet.evidence.length).toBeGreaterThan(0);
  const result = await callClaudeAnalysis(assistantQuestionPrompt(q, { evidence: packet }), true, true, false, true, 'medium', 'claude-sonnet-5-5');
  const report = parseAnalysisResponse(result.text, true, result.finishReason, undefined, true);
  writeFileSync('/private/tmp/joobi-company-research-answer.json', JSON.stringify({ report, usage: result.usage, latencyMs: result.latencyMs }));
  const { cleanAssistantAnswer } = await import('@/lib/assistantEvidence');
  expect(assistantReportIssue(cleanAssistantAnswer(report, packet), packet, true)).toBeUndefined();
  expect(assistantContextIssue(report, q)).toBeUndefined();
  // These assertions are safeguards, not a substitute for reading sources and the complete answer.
  expect(report.currentStatus).toMatch(/앤스로픽|Anthropic/i);
  expect(report.currentStatus).toMatch(/상장|기업공개|IPO/i);
}, 90_000);

it.skipIf(process.env.JOOBI_IPO_FIXTURE_HAIKU !== '1')('answers conflicting IPO reports with one Haiku generation on fixed sources', async () => {
  if (!process.env.ANTHROPIC_API_KEY) process.loadEnvFile('.env.local');
  const { mkdirSync } = await import('node:fs');
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { companyResearchPacket, companyListingIssue } = await import('@/lib/assistantCompanyResearch');
  const { assistantQuestionPrompt, assistantReportIssue, assistantContextIssue } = await import('@/lib/assistantQuestion');
  const { callClaudeAnalysis } = await import('@/lib/claudeAnalysis');
  const { parseAnalysisResponse } = await import('@/lib/aiAnalysisResponse');
  const { cleanAssistantAnswer } = await import('@/lib/assistantEvidence');
  const { estimateAiCostUsd } = await import('@/lib/aiCostLedger');
  const question = resolveAssistantSubject({ text: '앤스로픽이 상장하면 어떨 거 같아? 벌써 거래할 수 있는 거야?', unclearTerms: [] }).question;
  const packet = companyResearchPacket(question, Date.parse('2026-11-27T08:00:00Z'))!;
  packet.evidence = [
    { id: 'A1', kind: 'article', scope: 'company', title: 'Anthropic plans a public offering', publisher: '검수용 통신사', url: 'https://example.org/report',
      publishedAt: '2026-11-15', checkedAt: packet.checkedAt,
      text: 'Anthropic reportedly plans an IPO. Two people familiar with the matter expect shares to start trading by November 25. The company did not confirm that date.' },
    { id: 'A2', kind: 'publication', scope: 'company', title: 'Anthropic updates its IPO filing', publisher: '검수용 회사 발표', url: 'https://example.org/statement',
      publishedAt: '2026-11-26', checkedAt: packet.checkedAt,
      text: 'Anthropic has filed a registration statement for its proposed initial public offering. Its shares have not yet started trading. No IPO date or offer price has been set.' },
    { id: 'A3', kind: 'reference', scope: 'company', title: 'Anthropic services', publisher: '검수용 회사 소개', url: 'https://example.org/about',
      publishedAt: '', checkedAt: packet.checkedAt,
      text: 'Anthropic offers a paid Claude subscription for developers and businesses. Revenue grows with subscription and API use. Serving customer requests requires computing capacity.' },
  ];
  const prompt = assistantQuestionPrompt(question, { evidence: packet });
  const answer = await callClaudeAnalysis(prompt, true, true, false, true, 'medium', 'claude-haiku-5-5');
  mkdirSync('artifacts/chat-quality', { recursive: true });
  const capture = {
    fixture: '검수용 가상 기사와 회사 발표. 실제 상장 상태 판단용이 아님.', sources: packet.evidence, question: question.text,
    model: answer.model, usage: answer.usage, estimatedUsd: estimateAiCostUsd(answer.model, answer.usage), latencyMs: answer.latencyMs,
  };
  writeFileSync('artifacts/chat-quality/ipo-fixture-haiku-raw.json', JSON.stringify({ ...capture, finishReason: answer.finishReason, raw: answer.text }, null, 2));
  const report = cleanAssistantAnswer(parseAnalysisResponse(answer.text, true, answer.finishReason, undefined, true), packet);
  writeFileSync('artifacts/chat-quality/ipo-fixture-haiku.json', JSON.stringify({ ...capture, report }, null, 2));
  expect(companyListingIssue(report, packet)).toBe(false);
  expect(assistantReportIssue(report, packet, true)).toBeUndefined();
  expect(assistantContextIssue(report, question)).toBeUndefined();
  expect(report.currentStatus).toMatch(/신고서|서류|등록/);
  expect(report.currentStatus).toMatch(/거래|매매|사고팔|사거나 팔/);
}, 55_000);

it.runIf(process.env.JOOBI_REPLAY_IPO_HAIKU === '1')('renders the saved Haiku answer without running the model again', async () => {
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { companyResearchPacket } = await import('@/lib/assistantCompanyResearch');
  const { assistantReportIssue, assistantContextIssue } = await import('@/lib/assistantQuestion');
  const { parseAnalysisResponse } = await import('@/lib/aiAnalysisResponse');
  const { cleanAssistantAnswer } = await import('@/lib/assistantEvidence');
  const directory = 'artifacts/chat-quality/';
  const saved = JSON.parse(readFileSync(directory + 'ipo-fixture-haiku-raw.json', 'utf8'));
  const question = resolveAssistantSubject({ text: saved.question, unclearTerms: [] }).question;
  const packet = companyResearchPacket(question, Date.parse(saved.sources[0].checkedAt))!;
  packet.evidence = saved.sources;
  const report = cleanAssistantAnswer(parseAnalysisResponse(saved.raw, true, saved.finishReason, undefined, true), packet);
  expect(assistantReportIssue(report, packet, true)).toBeUndefined();
  expect(assistantContextIssue(report, question)).toBeUndefined();
  expect(report.currentStatus).not.toMatch(/\s\.|\s[은는]\s|설명에만 써요|\bA[1-3]\b/);
  expect(report.currentStatus).toContain('2026-11-26');
  expect(report.currentStatus).toContain('2026-11-15');
  writeFileSync(directory + 'ipo-fixture-haiku-replayed.json', JSON.stringify({ fixture: saved.fixture, model: saved.model,
    scope: '기존 생성 원문의 최종 표시 재생. 변경된 프롬프트로 재생성한 답변은 아님.', report, sources: packet.evidence }, null, 2));
});
