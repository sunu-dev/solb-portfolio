import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
import { assistantNeedsArticles, assistantNeedsMarketEvidence, assistantPricePremise, assistantQuestionPrompt, assistantReportIssue, assistantContextIssue, assistantUnsourcedCauseIssue, assistantAsksForCause, type AssistantTurn } from '@/lib/assistantQuestion';
import { collectAssistantQuestionEvidence } from '@/lib/assistantEvidenceSource';
import { assessAssistantNews, newsAnswerIssue } from '@/lib/assistantNewsAssessment';
import { companyResearchCoverage } from '@/lib/assistantCompanyResearch';
import { cleanAssistantAnswer, type AssistantEvidence, type PriceComparison } from '@/lib/assistantEvidence';
import { parseAnalysisResponse } from '@/lib/aiAnalysisResponse';
import { callClaudeAnalysis } from '@/lib/claudeAnalysis';
import { estimateAiCostUsd } from '@/lib/aiCostLedger';
import { pricePreviewFromEvidence } from '@/lib/joobiProgress';

const asOf = '2026-11-27T04:01:00Z';
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: async () => ({ servedAt: asOf, events: [] }) }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: async () => ({ cards: [] }) }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: async () => ({ cards: [] }) }));

// Same contrarian daily/monthly series in both versions, allowing comparison even after markets close.
const sessions = Array.from({ length: 33 }, (_, i) => new Date(Date.parse('2026-10-26T00:00:00Z') + i * 86400000))
  .filter(date => ![0, 6].includes(date.getUTCDay())).map(date => date.toISOString().slice(0, 10));
async function chartFixture(input: string | URL | Request) {
  const url = new URL(String(input));
  if (url.hostname === 'news.google.com') return new Response('<rss><channel></channel></rss>');
  if (url.hostname !== 'query1.finance.yahoo.com') throw Error('Unexpected fixture endpoint: ' + url.hostname);
  const symbol = decodeURIComponent(url.pathname.split('/').at(-1)!);
  const us = !(/\.K[SQ]$/.test(symbol) || symbol === '^KS11' || symbol === '^KQ11');
  const days = us ? sessions.filter(day => day <= '2026-11-25') : sessions;
  const special: Record<string, number> = symbol === '340810.KQ' ? { '2026-11-26': 112, '2026-11-27': 106 }
    : symbol === '091160.KS' ? { '2026-11-20': 110, '2026-11-27': 102 }
      : symbol === '266370.KS' ? { '2026-11-20': 90, '2026-11-26': 105, '2026-11-27': 100 }
      : symbol === 'SOXX' ? { '2026-11-25': 97 } : { '2026-11-27': 99 };
  const timestamp = days.map(day => Date.parse(day + (us ? 'T14:30:00Z' : 'T00:00:00Z')) / 1000);
  return Response.json({ chart: { result: [{ timestamp, indicators: { quote: [{ close: days.map(day => special[day] ?? 100) }] },
    meta: { currency: us ? 'USD' : 'KRW', exchangeTimezoneName: us ? 'America/New_York' : 'Asia/Seoul',
      regularMarketTime: Date.parse(us ? '2026-11-25T21:00:00Z' : '2026-11-27T04:00:00Z') / 1000 } }] } });
}
const article = (id: string, title: string, text: string, publishedAt: string, scope: AssistantEvidence['scope']): AssistantEvidence => ({
  id, kind: 'article', scope, title, text, publishedAt, checkedAt: asOf, publisher: '검수용 보도', url: 'https://example.com/' + id,
});
const issuerWrap = article('A1', '코스닥 장 마감, 업종별 희비', '시선AI 주가는 신규 공급 계약 소식에 급등했다. 계약으로 출입 인증 장비를 공급할 고객이 추가된다는 보도다. 공급 규모와 납품 시기는 공개되지 않았으며, 계약에 따른 실제 매출은 아직 알려지지 않았다.', '2026-11-26', 'market');
const sectorStory = article('A2', '국내 반도체주, 최근 닷새 수출 규제 우려로 하락', '지난 다섯 거래일 동안 국내 반도체주에는 해외 판매가 제한될 수 있다는 우려가 부담이 됐다. 구매자가 줄면 매출에 영향을 줄 수 있지만 규제 내용과 실제 수출 감소는 아직 확인되지 않았다.', '2026-11-27', 'industry');
const broadStory = article('A3', '국내 증시 마감', '대형 보험주가 실적 발표 후 하락했다. 시장 전체에서는 종목별 움직임이 엇갈렸다. 지수가 내렸지만 이날 모든 업종이 함께 내린 것은 아니며 개별 종목에 영향을 준 사건은 따로 살펴야 한다.', '2026-11-26', 'market');
const sourceCorpus = [issuerWrap, sectorStory, broadStory];
const prior: AssistantTurn = { question: '어제 미국 반도체는 왜 떨어졌어?', answer: '직전 미국 업종 설명', market: 'us', industryFocus: ['semiconductors'], symbol:'GENERAL', period:'1d', sessionReference:'previous' };
function question(text: string, history?: AssistantTurn[]) {
  return resolveAssistantSubject({ text, history, market: 'kr', period:'1d', unclearTerms: [] }).question;
}
async function collect(text: string, history?: AssistantTurn[]) {
  const q = question(text, history);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(asOf));
  vi.stubGlobal('fetch', chartFixture);
  try {
    const raw = await collectAssistantQuestionEvidence(q);
    return { q, packet: { ...raw, evidence: [...raw.evidence, ...(assistantNeedsArticles(q) ? sourceCorpus : [])] } };
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
}

const heldoutSector = '반도체가 왜 이렇게 밀리는 거야?';
const heldoutCompany = '시선에이아이 전날엔 왜 뛰었어? 지금은 내리네';
const reportPath = process.env.JOOBI_BENCH_SCORE;
const rows: { name: string; question: string; expected: unknown; actual: unknown }[] = [];
function check(name: string, text: string, expected: unknown, actual: unknown) {
  rows.push({ name, question: text, expected, actual });
  if (reportPath) {
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(rows, null, 2));
  }
  expect(actual).toEqual(expected);
}

it.each([
  ['사용자 원문 · 전일 급등과 오늘 하락', '어제 시선ai는 왜오른거야?? 오늘은 떨어지네'],
  ['바꿔 묻기 · 전날과 지금', heldoutCompany],
])('%s', async (name, text) => {
  const { q, packet } = await collect(text);
  check(name, text, ['340810.KQ','2026-11-25','2026-11-26',1,'2026-11-27',-1,'up'],
    [packet.price?.symbol, packet.price?.baselineDay, packet.price?.day, Math.sign(packet.price?.changePercent ?? 0),
      packet.latestPrice?.day, Math.sign(packet.latestPrice?.changePercent ?? 0), assistantPricePremise(q)]);
});
it.each([
  ['사용자 원문 · 시장 지수와 반도체', '반도체는 왜이렇게 떨어지는거야?'],
  ['바꿔 묻기 · 반도체가 밀리는 이유', heldoutSector],
])('%s', async (name, text) => {
  const { packet } = await collect(text);
  const otherWindow = (packet as { otherWindow?: { period: string; price: PriceComparison } }).otherWindow;
  check(name, text, ['091160.KS','5d',-1,'2026-11-20','^KS11','1d',1,'2026-11-26'],
    [packet.price?.symbol,packet.period,Math.sign(packet.price?.changePercent ?? 0),packet.price?.baselineDay,
      packet.comparisons[0]?.symbol,otherWindow?.period,Math.sign(otherWindow?.price.changePercent ?? 0),otherWindow?.price.baselineDay]);
});
it('명시한 오늘과 맞지 않는 하락 전제를 주간 하락으로 대체하지 않는다', async () => {
  const text='오늘 국내 반도체는 왜 떨어졌어?';
  const { packet }=await collect(text);
  check('오늘이라고 명시한 질문',text,['091160.KS','1d',1,'2026-11-26','2026-11-27'],
    [packet.price?.symbol,packet.period, Math.sign(packet.price?.changePercent ?? 0),packet.price?.baselineDay,packet.price?.day]);
});
it('같은 원칙을 일간 하락·주간 상승에도 적용한다',async () => {
  const text='국내 기술주는 왜 오르는 거야?';
  const { packet }=await collect(text);
  const otherWindow = (packet as { otherWindow?: { period: string; price: PriceComparison } }).otherWindow;
  check('반대 방향 가격',text,['266370.KS','5d',1,'1d',-1],
    [packet.price?.symbol,packet.period,Math.sign(packet.price?.changePercent ?? 0),otherWindow?.period,Math.sign(otherWindow?.price.changePercent ?? 0)]);
});
it('바꿔 묻기 · 방향을 정하지 않은 한 달 업종 질문', async () => {
  const text = '최근 한 달 반도체 어때?';
  const { packet } = await collect(text);
  check('최근 한 달 업종', text, ['091160.KS','2026-10-30','2026-11-27'], [packet.price?.symbol, packet.price?.baselineDay,packet.price?.day]);
});
it.each([
  ['기존 대화 · 미국에서 국내로', '그럼 국내는?', [prior], '2026-11-25','2026-11-26'],
  ['기존 대화 · 한국에서 최근 일주일로', '최근 일주일도 그래?', [prior, { ...prior, market:'kr', question:'그럼 국내는?' }], '2026-11-20','2026-11-27'],
] as const)('%s', async (name, text, history, start, end) => {
  const { packet } = await collect(text, [...history]);
  check(name,text,['091160.KS', start, end], [packet.price?.symbol, packet.price?.baselineDay, packet.price?.day]);
});
it('기사 본문이 명시한 종목별 원인과 무관한 시황을 나눈다', async () => {
  const text = '시선AI는 어제 왜 오른 거야?';
  const { packet } = await collect(text);
  const result = assessAssistantNews(packet);
  check('시황 본문 속 회사 원인',text,['reported_driver',['A1']], [result.state,result.sourceIds]);
});
it('회사 소식이 없는 시장 보도만으로는 원인을 정하지 않는다', async () => {
  const text = '어제 시선AI 왜 올랐어?';
  const { packet } = await collect(text);
  const result = assessAssistantNews({ ...packet, evidence: [broadStory] });
  check('시장 보도 음성 대조',text,['context_only',[]],[result.state,result.sourceIds]);
});
it('한 거래일 공급 계약 보도로 주간 전체 원인을 확정하지 않는다', async () => {
  const text='시선AI 지난 5거래일은 왜 올랐어?';
  const { packet } = await collect(text);
  const singleDay = { ...issuerWrap, scope:'company' as const, title:'시선AI, 공급 계약 소식에 급등' };
  const result=assessAssistantNews({ ...packet, evidence: [singleDay] });
  check('원인 보도의 기간',text,['relevant_event',['A1']], [result.state,result.sourceIds]);
});
it.each([
  ['회사 상장 질문', '앤스로픽이 상장하면 어떨거 같아', 'anthropic', 'ipo'],
  ['회사 사업 질문', '시선 에이아이는 어떤 회사야?', '340810.KQ', 'business'],
])('%s', (name,text,id,topic) => {
  const q = question(text);
  check(name,text,[id,topic,false], [q.companyResearch?.id,q.companyResearch?.topic,assistantNeedsMarketEvidence(q)]);
});
it('일반 원리에는 시세나 유료 뉴스 조회가 필요하지 않다', () => {
  const text = '금리가 오르면 왜 채권 가격이 떨어져?';
  const q = question(text);
  check('개념 질문',text,[false,false],[assistantNeedsMarketEvidence(q),assistantNeedsArticles(q)]);
});
it('상장이라는 제목만 있고 본문은 제품 설명이면 상장 현황을 충족하지 않는다', () => {
  const text='앤스로픽 상장 소식 있어?';
  const productOnly = article('A1','Anthropic IPO: What to know','Anthropic sells AI services to business customers through subscriptions. Its products include access to language models.', '2026-11-26','company');
  const coverage = companyResearchCoverage([productOnly]);
  check('상장 상태와 사업 근거',text,[true,false],[coverage.business,coverage.offering]);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
beforeAll(() => { rows.length=0; });

async function prepareReview(text: string) {
  const { q, packet } = await collect(text);
  const assessment = assessAssistantNews(packet);
  const withoutReporting = assistantNeedsArticles(q) && ['unavailable', 'context_only'].includes(assessment.state);
  // Fixed projection used in both A/B runs; excluded sources cannot be cited by the model.
  const supplied = withoutReporting
    ? { ...packet, evidence: packet.evidence.filter(row => row.kind === 'price' || row.kind === 'reference') }
    : packet;
  const prompt = assistantQuestionPrompt(q, { evidence: supplied, withoutReporting });
  return { q, packet, assessment, withoutReporting, supplied, prompt };
}

type PreparedReview = Awaited<ReturnType<typeof prepareReview>>;

function reviewIssue(report: Record<string, unknown>, review: PreparedReview) {
  return assistantReportIssue(report, review.supplied, true) ?? assistantContextIssue(report, review.q)
    ?? (review.withoutReporting
      ? assistantUnsourcedCauseIssue(report, { asksWhy: assistantAsksForCause(review.q) })
      : newsAnswerIssue(report, review.packet));
}

it.runIf(process.env.JOOBI_BENCH_REPLAY)('replays saved synthetic generations through the current checks', async () => {
  const input = JSON.parse(readFileSync(process.env.JOOBI_BENCH_REPLAY!, 'utf8')) as {
    answers: { text: string; report: Record<string, unknown> }[];
  };
  const results = [];
  for (const answer of input.answers) {
    const review = await prepareReview(answer.text);
    results.push({ text: answer.text, issue: reviewIssue(answer.report, review) ?? null, preview: pricePreviewFromEvidence(review.supplied) });
  }
  const output = process.env.JOOBI_BENCH_OUT!;
  writeFileSync(output, JSON.stringify(results, null, 2));
  expect(results.length).toBeGreaterThan(0);
});

it.runIf(process.env.JOOBI_BENCH_LIVE === '1')('compares two frozen questions with the same Haiku', async () => {
  const output = process.env.JOOBI_BENCH_OUT;
  if (!output) throw Error('JOOBI_BENCH_OUT is required for preserving the review.');
  if (!process.env.ANTHROPIC_API_KEY) {
    const envFile = process.env.JOOBI_BENCH_ENV ?? '.env.local';
    const keyLine = readFileSync(envFile, 'utf8').split(/\r?\n/).find(line => line.startsWith('ANTHROPIC_API_KEY='));
    if (!keyLine) throw Error('Anthropic key unavailable');
    vi.stubEnv('ANTHROPIC_API_KEY', keyLine.slice('ANTHROPIC_API_KEY='.length).trim().replace(/^["']|["']$/g, ''));
  }
  const model = 'claude-haiku-5-5';
  const answers: unknown[] = [];
  let totalUsd = 0;
  const selected = process.env.JOOBI_BENCH_CASE;
  if (selected && selected !== 'sector' && selected !== 'company') throw Error('Unknown benchmark case');
  const cases = [heldoutSector, heldoutCompany].filter(text => !selected || text === (selected === 'sector' ? heldoutSector : heldoutCompany));
  for (const text of cases) {
    const review = await prepareReview(text);
    const maxInputTokens = Buffer.byteLength(review.prompt) + 5000;
    const ceiling = estimateAiCostUsd(model, {
      inputTokens: maxInputTokens, cacheWriteInputTokens: maxInputTokens, outputTokens: 6144,
    });
    if (totalUsd + ceiling > 0.03) throw Error('Benchmark run would exceed US$0.03');
    const response = await callClaudeAnalysis(review.prompt, true, true, false, true, 'medium', model);
    totalUsd += estimateAiCostUsd(model, response.usage);
    let report: Record<string, unknown> | undefined;
    let issue: string | undefined;
    try {
      report = cleanAssistantAnswer(parseAnalysisResponse(response.text, true, response.finishReason, undefined, true), review.supplied);
      issue = reviewIssue(report, review);
    } catch { issue = 'invalid_report'; }
    answers.push({ text, subject: review.q.symbol, industry: review.q.industryFocus, price: review.supplied.price,
      latestPrice: review.supplied.latestPrice, preview: pricePreviewFromEvidence(review.supplied),
      assessment: review.assessment, report, issue: issue ?? null, usage: response.usage });
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify({
      model, totalUsd, calls: answers.length, fixture: 'Fixed synthetic quotes and articles; first generation; not production traffic.', answers,
    }, null, 2));
  }
}, 120_000);
