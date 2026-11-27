/** Opt-in, one public regression query; no account API, quota change or database writes. */
import { expect, it, vi } from 'vitest';
import type { AssistantEvidencePacket } from '@/lib/assistantEvidence';
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }));
const searchUsage = vi.hoisted(() => [] as import('@/lib/aiCostLedger').AiCostEntry[]);
vi.mock('@/lib/aiCostLedger', async original => ({ ...await original<typeof import('@/lib/aiCostLedger')>(),
  recordAiCost: async (entry: import('@/lib/aiCostLedger').AiCostEntry) => { searchUsage.push(entry); } }));

it.skipIf(process.env.JOOBI_LIVE_NEWS !== '1')('retrieves and explains a public company event with the actual provider', async () => {
  process.loadEnvFile('.env.local');
  const model = process.env.JOOBI_LIVE_NEWS_MODEL ?? 'claude-sonnet-5-5';
  expect(['claude-haiku-5-5', 'claude-sonnet-5-5']).toContain(model);
  vi.stubEnv('JOOBI_ASSISTANT_REASONING_MODEL', model);
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  const { assessAssistantNews, newsAnswerIssue } = await import('@/lib/assistantNewsAssessment');
  const { assistantQuestionPrompt, assistantReportIssue, assistantContextIssue, assistantReasoningEffort, assistantGenerationModel } = await import('@/lib/assistantQuestion');
  const { callClaudeAnalysis } = await import('@/lib/claudeAnalysis');
  const { cleanAssistantAnswer } = await import('@/lib/assistantEvidence');
  const { governAiAnalysisReport } = await import('@/lib/aiAnalysisGuard');
  const { estimateAiCostUsd } = await import('@/lib/aiCostLedger');
  const { mkdirSync, writeFileSync } = await import('node:fs');

  // Verify both historical closes rather than treating the old regression price fixture as public data.
  const url = new URL('https://query1.finance.yahoo.com/v8/finance/chart/340810.KQ');
  url.search = new URLSearchParams({ period1: String(Date.parse('2026-11-13T00:00:00+09:00') / 1000),
    period2: String(Date.parse('2026-11-17T00:00:00+09:00') / 1000), interval: '1d', events: 'splits' }).toString();
  const quote = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) });
  expect(quote.ok).toBe(true);
  const data = (await quote.json()).chart.result[0];
  const days = (data.timestamp as number[]).map(time => new Date((time + 9*3600)*1000).toISOString().slice(0,10));
  expect(days).toEqual(['2026-11-13','2026-11-16']);
  const closes = data.indicators.quote[0].close as number[];
  expect(closes).toHaveLength(2);
  expect(closes.every(close => Number.isFinite(close) && close > 0)).toBe(true);
  expect(Object.keys(data.events?.splits ?? {})).toHaveLength(0);
  expect(data.meta.currency).toBe('KRW');
  const checkedAt = new Date().toISOString();
  const changePercent = Number(((closes[1] / closes[0] - 1) * 100).toFixed(2));
  const packet: AssistantEvidencePacket = { version: 1, symbol: '340810.KQ', period: '1d', checkedAt, comparisons: [], gaps: [],
    price: { symbol: '340810.KQ', label: '시선AI', day: days[1], baselineDay: days[0], at: '2026-11-16T06:30:00Z', price: closes[1], changePercent, currency: 'KRW', sessionState: 'closed' },
    evidence: [{ id: 'P1', kind: 'price', title: '시선AI', text: days[0] + ' 종가 ' + closes[0] + '원 대비 ' + days[1] + ' 종가 ' + closes[1] + '원. 종가 등락률 ' + changePercent + '%.',
      publisher:'Yahoo Finance', url:'https://finance.yahoo.com/quote/340810.KQ/history/', publishedAt:'2026-11-16', checkedAt }] };
  const started = Date.now();
  const directory = 'artifacts/chat-quality';
  mkdirSync(directory, { recursive: true });
  const output = directory + '/siseon-public-' + model + '.json';
  const record: Record<string, unknown> = { model, price: packet.price, priceUrl: url.toString(), checkedAt };
  const save = () => writeFileSync(output, JSON.stringify(record, null, 2));
  searchUsage.length = 0;
  try {
    // Wait for provider usage to settle even when the evidence becomes available early.
    let writes: Promise<unknown> | undefined;
    const articles = await collectAssistantArticles(packet, undefined, false, work => { writes = work; });
    await writes;
    packet.evidence.push(...articles);
    const assessment = assessAssistantNews(packet);
    const searches = searchUsage.map(entry => ({ model: entry.model, inputTokens: entry.inputTokens, outputTokens: entry.outputTokens,
      webSearchRequests: entry.webSearchRequests, latencyMs: entry.latencyMs, success: entry.success, estimatedUsd: estimateAiCostUsd(entry.model, entry) }));
    const searchUsd = searches.reduce((sum, item) => sum + item.estimatedUsd, 0);
    Object.assign(record, { searches, searchElapsedMs: Date.now() - started, estimatedUsd: searchUsd, state: assessment.state, sourceIds: assessment.sourceIds,
      sources: articles.map(({ id, url, title, publisher, scope, publishedAt, text }) => ({ id, url, title, publisher, scope, publishedAt, passageLength: text.length })) });
    save();
    expect(assessment.sourceIds.length).toBeGreaterThan(0);
    const question = { text: '시선AI는 11월 16일에 왜 그렇게 오른 거야?', symbol: packet.symbol, period: '1d' as const, market: 'kr' as const, unclearTerms: [] };
    const selectedModel = assistantGenerationModel(question);
    expect(selectedModel).toBe(model);
    const result = await callClaudeAnalysis(assistantQuestionPrompt(question, { evidence: packet }), true, true, false, true, assistantReasoningEffort(question), selectedModel);
    const generationUsd = estimateAiCostUsd(result.model, result.usage);
    Object.assign(record, { question: question.text, finishReason: result.finishReason, model: result.model, rawReport: result.text, usage: result.usage,
      generationMs: result.latencyMs, generationUsd, estimatedUsd: searchUsd + generationUsd });
    save();
    const { parseAnalysisResponse } = await import('@/lib/aiAnalysisResponse');
    const report = cleanAssistantAnswer(parseAnalysisResponse(result.text, true, result.finishReason, undefined, true), packet);
    const guard = governAiAnalysisReport(report, { educationalQuestion: true });
    const issues = [assistantReportIssue(report, packet, true), assistantContextIssue(report, question), newsAnswerIssue(report, packet)].filter(Boolean);
    Object.assign(record, { report: guard.report, blockedFields: guard.blockedFields, issues, elapsedMs: Date.now() - started });
    save();
    expect(issues).toEqual([]);
    expect(guard.blockedCount).toBe(0);
  } finally { vi.unstubAllEnvs(); }
}, 95_000);

it.skipIf(process.env.JOOBI_REPLAY_NEWS !== '1')('replays the captured real response through the production normalizer without API calls', async () => {
  const { readFileSync } = await import('node:fs');
  const lines = readFileSync('/private/tmp/joobi-provider-live-2.log', 'utf8').split('\n');
  const answer = JSON.parse(lines.find(l => l.startsWith('[live-answer] '))!.slice('[live-answer] '.length));
  const captured = JSON.parse(lines.find(l => l.startsWith('[live-evidence] '))!.slice('[live-evidence] '.length));
  const { parseAnalysisResponse } = await import('@/lib/aiAnalysisResponse');
  const { assistantReportIssue, assistantContextIssue } = await import('@/lib/assistantQuestion');
  const { estimateAiCostUsd } = await import('@/lib/aiCostLedger');
  const report = parseAnalysisResponse(JSON.stringify(answer.report), true, 'STOP', undefined, true);
  // Metadata-only replay validates schema/IDs; it does not recreate or invent article bodies.
  const evidence: AssistantEvidencePacket = {version:1,symbol:'340810.KQ',period:'1d',checkedAt:'2026-11-17',comparisons:[],gaps:[],evidence:captured.sources.map((s: {url:string;title:string;date:string},i:number)=>({id:`A${i+1}`,kind:'article',scope:'company',text:'',url:s.url,title:s.title,publisher:'뉴스핌',publishedAt:s.date,checkedAt:'2026-11-17'}))};
  expect(assistantReportIssue(report,evidence,true)).toBeUndefined();
  expect(assistantContextIssue(report,{text:'시선AI는 어제 왜 그렇게 오른거야?',symbol:'340810.KQ',unclearTerms:[],market:'kr',period:'1d'})).toBeUndefined();
  console.info('[replay-cost-usd]',estimateAiCostUsd('claude-haiku-5-5',{inputTokens:43877,outputTokens:675,webSearchRequests:1})+estimateAiCostUsd('claude-sonnet-5-5',answer.usage));
});
