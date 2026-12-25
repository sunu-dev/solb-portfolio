import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AssistantEvidence, AssistantEvidencePacket } from '@/lib/assistantEvidence';
import { assessAssistantNews, newsAnswerIssue, newsAssessmentPrompt, uniqueNews } from '@/lib/assistantNewsAssessment';
import { assistantQuestionPrompt } from '@/lib/assistantQuestion';
const m = vi.hoisted(() => ({ request: vi.fn(), cost: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  static APIError = class extends Error {};
  messages = { stream: (request: unknown) => {
    const result = Promise.resolve(m.request(request));
    return { abort() {}, finalMessage: () => result, async *[Symbol.asyncIterator]() {
      for (const content_block of (await result).content) yield { type: 'content_block_start', content_block };
    } };
  } };
} }));
vi.mock('@/lib/aiCostLedger', () => ({ recordAiCost: m.cost }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }));
const base: AssistantEvidencePacket = { version: 1, symbol: '340810.KQ', period: '1d', checkedAt: '2026-11-17T01:00:00Z', evidence: [], gaps: [], comparisons: [],
  price: { symbol: '340810.KQ', label: '시선AI', day: '2026-11-16', baselineDay: '2026-11-13', at: '2026-11-16T06:30:00Z', price: 3200, changePercent: 26.23, currency: 'KRW' } };
// Synthetic fixtures describe the evidence shape; they are not copies of press articles.
const source = (changes: Partial<AssistantEvidence> = {}): AssistantEvidence => ({ id: 'A1', kind: 'article', scope: 'company', title: '시선AI, 시험 보안 탐지 기술 관련 관심',
  text: '시선AI는 촬영기기 탐지 기술을 개발하고 있다고 설명했다. 시험 보안 수요에 관련된 기술이지만 실제 시험장 계약을 발표한 것은 아니다. 일반 안경과 구분하는 정확도를 높이는 과정이며 도입 결정은 기관의 검증에 달려 있다. '.repeat(3),
  url: 'https://www.newspim.com/news/view/fixture', publisher: '뉴스핌', publishedAt: '2026-11-16', checkedAt: base.checkedAt, ...changes });
const packet = (...sources: AssistantEvidence[]) => ({ ...base, evidence: sources });
const response = (sources: AssistantEvidence[]) => ({ model: 'fixture', usage: { input_tokens: 100, output_tokens: 5 }, content: sources.map(s => ({ type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: s.url,
  content: { title: s.title, source: { type: 'text', data: `기사입력 ${s.publishedAt}\n${s.text}` } } } })) });
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); vi.stubEnv('JOOBI_NEWS_ENGINE', 'adaptive'); vi.stubEnv('ANTHROPIC_API_KEY', 'fixture'); });
afterEach(() => vi.unstubAllEnvs());

it('keeps relevant technology news distinct from a reported price catalyst', () => {
  expect(assessAssistantNews(packet(source()))).toMatchObject({ state: 'relevant_event', sourceIds: ['A1'] });
  expect(newsAssessmentPrompt(packet(source()))).toContain('실제 주가를 움직인 원인으로 입증된 것은 아니라는');
});
it('does not let a market wrap satisfy a company question', () => {
  const p = packet(source({ scope: 'market', title: '코스닥 하락', text: '코스닥은 반도체 수요와 정책 우려로 하락했다. '.repeat(10) }));
  expect(assessAssistantNews(p).state).toBe('context_only');
  expect(newsAnswerIssue({ currentStatus: '새 계약이 있는지 확인해 보세요.', keyAdvice: [] }, p)).toBe('unsupported_news_task');
  const prompt = assistantQuestionPrompt({ text: '시선AI는 어제 왜 올랐어?', symbol: base.symbol, unclearTerms: [], period: '1d', market: 'kr' }, { evidence: p });
  expect(prompt).toContain('상태: context_only'); expect(prompt).toContain('keyAdvice와 assistantInsights는 []');
});
it.each(['headline', 'reference', 'price'] as const)('does not promote %s to event evidence', kind => {
  expect(assessAssistantNews(packet(source({ kind }))).state).toBe('unavailable');
});
it.each(['2026-11-12', '2026-11-18', 'not-a-date'])('rejects unusable publication day %s', publishedAt => {
  expect(assessAssistantNews(packet(source({ publishedAt }))).state).toBe('unavailable');
});
it('keeps prior-day events as background for a daily move', () => {
  expect(assessAssistantNews(packet(source({ publishedAt: '2026-11-13' })))).toMatchObject({ state: 'context_only', sourceIds: [], contextIds: ['A1'] });
});
it('does not promote another issuer mentioned in a wrap', () => {
  expect(assessAssistantNews(packet(source({ title: '다른회사, 탐지 기술 출시' }))).state).toBe('context_only');
});
it('requires matching direction and attributes the reported driver', () => {
  const s = source({ title: '시선AI, 보안 수요 기대에 상승' });
  expect(assessAssistantNews(packet(s)).state).toBe('reported_driver');
  expect(assessAssistantNews({ ...packet(s), price: { ...base.price!, changePercent: -5 } }).state).toBe('relevant_event');
  expect(assessAssistantNews(packet({ ...s, timing: 'after-price' })).state).toBe('relevant_event');
});
it('deduplicates syndication and tracking links without dropping different facts', () => {
  const s = source();
  expect(uniqueNews([s, { ...s, url: s.url + '?utm_source=test' }, { ...s, url: 'https://www.mk.co.kr/news/fixture' },
    { ...s, title: '시선AI, 도입 확정 부인', text: '별도 반론과 확인 사실', url: s.url + '2' }])).toHaveLength(2);
});
it('stops after one successful company search and coalesces concurrent requests', async () => {
  m.request.mockResolvedValue(response([source()]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  const [a, b] = await Promise.all([collectAssistantArticles(base), collectAssistantArticles(base)]);
  expect(a).toHaveLength(1); expect(b).toEqual(a); expect(m.request).toHaveBeenCalledTimes(1);
  expect(m.request.mock.calls[0][0].tools[0]).toMatchObject({ max_uses: 1 });
  expect(m.request.mock.calls[0][0].tools[1]).toMatchObject({ max_uses: 2 });
});
it('searches for a US company by the names the server found for it', async () => {
  m.request.mockResolvedValue(response([]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  const { usCompanyNames } = await import('@/lib/companyNewsRule');
  await collectAssistantArticles({ ...base, symbol: 'KO', subjectName: 'The Coca-Cola Company', companyNames: usCompanyNames('KO'), price: { ...base.price!, symbol: 'KO', label: 'The Coca-Cola Company', currency: 'USD' } });
  expect(m.request.mock.calls[0][0].messages[0].content).toContain('코카콜라');
});
it('uses the second search for missing company evidence, never a mandatory market wrap', async () => {
  m.request.mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([source()]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  expect(await collectAssistantArticles(base)).toHaveLength(1);
  expect(m.request).toHaveBeenCalledTimes(2);
  expect(m.request.mock.calls[1][0].messages[0].content).toContain('recovery search');
});
it('never exceeds two searches even with only irrelevant articles', async () => {
  m.request.mockResolvedValue(response([source({ title: '코스닥 시장 정책', scope: 'market', text: '코스닥 시장은 정책과 투자 수요 변화에 따라 움직였다. '.repeat(8) })]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  expect(await collectAssistantArticles(base)).toHaveLength(0); expect(m.request).toHaveBeenCalledTimes(2);
});
it('records rejection reasons without logging question text', async () => {
  const { fetchedArticleEvidence } = await import('@/lib/assistantArticleSources');
  const reasons: string[] = [];
  const blocks = response([source({ url: 'https://newspim.com.evil.test/fixture' }), source({ publishedAt: '2026-11-01' })]).content;
  fetchedArticleEvidence(blocks as Parameters<typeof fetchedArticleEvidence>[0], base, Date.now(), r => reasons.push(r));
  expect(reasons).toEqual(['domain_excluded', 'date_rejected']);
});

it('retains company identity during a price outage', () => {
  expect(assessAssistantNews({ ...packet(source()), price: undefined, subjectName: '시선AI', session: { reference: 'previous', throughDay: '2026-11-16', description: '직전 거래일' } }).state).toBe('relevant_event');
});
it('uses the underlying company for leveraged funds', () => {
  const s = source({ title: 'Micron memory demand and production', text: 'Micron reported changes in memory demand and production. Actual orders and revenue remain uncertain. '.repeat(3) });
  expect(assessAssistantNews({ ...packet(s), symbol: 'MUU', comparisons: [{ ...base.price!, symbol: 'MU', label: 'Micron' }] }).state).toBe('relevant_event');
});
it('handles multi-day events without requiring publication on the last day', () => {
  expect(assessAssistantNews({ ...packet(source({ publishedAt: '2026-11-13' })), period: '5d' }).state).toBe('relevant_event');
});
it('treats a market article as primary only for a market question', () => {
  const p = packet(source({ scope: 'market', title: '코스닥 정책 영향', text: '국내 코스닥 시장에 정책과 금리 변화가 영향을 줄 수 있다는 보도이며 실제 주문 감소가 확인된 것은 아니다. '.repeat(3) }));
  expect(assessAssistantNews({ ...p, symbol: '^KQ11' }).state).toBe('relevant_event');
});
it('does not add news restrictions to a definition question', () => {
  expect(assistantQuestionPrompt({ text: 'ETF가 뭐야?', unclearTerms: [] }, { evidence: packet() })).not.toContain('[질문별 근거 계약 v1]');
});
it('preserves a nearby caveat while extracting an event', async () => {
  const { articlePassages } = await import('@/lib/assistantArticleSources');
  const caveat = '실제 계약 체결 여부는 아직 확인되지 않았으며 시험장 도입도 각 기관의 검증 절차를 거쳐야 한다.';
  expect(articlePassages('시선AI는 시험 보안을 위한 촬영기기 탐지 기능을 개발하고 정확도 개선을 추진한다고 설명했다.\n' + caveat, '보안 기술')).toContain(caveat);
});
it('keeps retries within the shared wall-clock budget', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T01:00:00Z'));
  m.request.mockImplementation(async () => { vi.setSystemTime(new Date('2026-11-17T01:00:28Z')); return response([]); });
  try {
    const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
    expect(await collectAssistantArticles(base)).toEqual([]);
    expect(m.request).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});
it('does not cache failed searches as complete coverage for five minutes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T01:00:01Z'));
  m.request.mockResolvedValue(response([]));
  try {
    const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
    await collectAssistantArticles(base);
    vi.setSystemTime(new Date('2026-11-17T01:00:30Z')); await collectAssistantArticles(base);
    expect(m.request).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date('2026-11-17T01:01:02Z')); await collectAssistantArticles(base);
    expect(m.request).toHaveBeenCalledTimes(4);
  } finally { vi.useRealTimers(); }
});
it('does not treat a denied headline as a confirmed reported driver', () => {
  expect(assessAssistantNews(packet(source({ title: '시선AI, 계약 기대에 상승 보도 부인' }))).state).toBe('relevant_event');
});
it('retains a precise Korean after-close publication time', async () => {
  const { fetchedArticleEvidence } = await import('@/lib/assistantArticleSources');
  const blocks = response([source()]).content;
  blocks[0].content.content.source.data = '기사입력 2026년11월16일 17:02\n' + source().text;
  expect(fetchedArticleEvidence(blocks as Parameters<typeof fetchedArticleEvidence>[0], base)[0].timing).toBe('after-price');
});
it('rejects a provider configuration error once, without disguising it as empty news or caching it', async () => {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const error = Object.assign(Object.create(Anthropic.APIError.prototype), { status: 400 });
  m.request.mockRejectedValue(error);
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  await expect(collectAssistantArticles(base)).rejects.toThrow('assistant_news_provider_unavailable');
  expect(m.request).toHaveBeenCalledTimes(1);
  await expect(collectAssistantArticles(base)).rejects.toThrow('assistant_news_provider_unavailable');
  expect(m.request).toHaveBeenCalledTimes(2);
});
it('never sends a known crawler-blocked domain to either provider tool', async () => {
  m.request.mockResolvedValue(response([source()]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  await collectAssistantArticles(base);
  for (const tool of m.request.mock.calls[0][0].tools) {
    expect(tool.allowed_domains).not.toContain('mk.co.kr');
    expect(tool.allowed_domains).toContain('newspim.com');
  }
});

it('retains a thematic report that explicitly lists the target among movers in its body',()=>{
 const report=source({title:'시험 보안 우려에 전파탐지 테마주 급등',text:'시험 보안에 대한 우려로 탐지 수요에 관심이 모였다.\n시선AI(340810)와 다른 보안 관련주가 상승했다.\n관련 기술 개발에 대한 관심이며 계약 확정은 아니다.'.repeat(2)});
 expect(assessAssistantNews(packet(report)).state).toBe('relevant_event');
 expect(assessAssistantNews(packet({...report,text:report.text.replaceAll('시선AI','다른회사')})).state).toBe('context_only');
});
it('recognizes verified Korean and spaced issuer names in article bodies',async()=>{
 const {companyNewsIdentity}=await import('@/lib/companyNewsIdentity');
 const identity=companyNewsIdentity('340810.KQ','시선AI');
 for(const name of ['시선AI','시선 AI','시선에이아이','시선 에이아이'])expect(identity.matches(`${name}는 탐지 기술을 개발했다.`)).toBe(true);
 expect(identity.matches('다른시선AI는 개발했다.')).toBe(false);
});
it('passes rejected public candidates into the recovery search',async()=>{
 m.request.mockResolvedValueOnce(response([source({title:'다른회사 기술 개발',text:'다른회사는 보안 기술을 개발했다. '.repeat(20)})])).mockResolvedValueOnce(response([source()]));
 const {collectAssistantArticles}=await import('@/lib/assistantArticleSources');
 expect(await collectAssistantArticles(base)).toHaveLength(1);
 expect(m.request.mock.calls[1][0].messages[0].content).toContain('다른회사 기술 개발');
 expect(m.request.mock.calls[1][0].messages[0].content).toContain('do not fetch the same URLs again');
});
it('separates both dates in the answer contract and accepts only supplied latest percentages',async()=>{
 const {assistantPriceClaimIssue}=await import('@/lib/assistantEvidence');
 const p={...packet(source()),latestPrice:{...base.price!,day:'2026-11-17',baselineDay:'2026-11-16',price:3000,changePercent:-6.25,sessionState:'intraday' as const}};
 const prompt=assistantQuestionPrompt({text:'어제 왜 올랐어? 오늘은 떨어지네',symbol:base.symbol,unclearTerms:[],sessionReference:'previous'},{evidence:p});
 expect(prompt).toContain('[두 날짜를 함께 묻는 질문]');expect(prompt).toContain('latestPrice');
 expect(assistantPriceClaimIssue({currentStatus:'오늘은 6.25% 하락 중이에요.'},p)).toBeUndefined();
 expect(assistantPriceClaimIssue({currentStatus:'오늘은 9.99% 하락 중이에요.'},p)).toBe('unverified_percentage');
});
it('does not turn yesterday rise into a decline premise because today falls',async()=>{
 const {assistantPricePremise}=await import('@/lib/assistantQuestion');
 expect(assistantPricePremise({text:'어제 시선ai는 왜오른거야?? 오늘은 떨어지네',unclearTerms:[]})).toBe('up');
 expect(assistantPricePremise({text:'오늘은 떨어지네. 어제는 왜 오른거야?',unclearTerms:[]})).toBe('up');
});
it('spends the recovery search on company detail after a theme-only report',async()=>{
 const theme=source({title:'시험 보안 관련주 급등',text:'시험 보안 수요로 탐지 기술에 관심이 모였다.\n시선AI와 다른 회사의 주가가 상승했다.\n'.repeat(6)});
 m.request.mockResolvedValueOnce(response([theme])).mockResolvedValueOnce(response([source({url:'https://www.newspim.com/news/view/company-detail'})]));
 const {collectAssistantArticles}=await import('@/lib/assistantArticleSources');
 expect(await collectAssistantArticles(base)).toHaveLength(2);
 expect(m.request).toHaveBeenCalledTimes(2);
 const content=m.request.mock.calls[1][0].messages[0].content;
 expect(content).toContain('company-specific');expect(content).toContain('"from":"2026-11-16"');
});
it('does not deny an intraday decline merely because price remains above the prior close',async()=>{
 const {assistantPriceClaimIssue}=await import('@/lib/assistantEvidence');
 const p={...base,latestPrice:{...base.price!,day:'2026-11-17',changePercent:1,intradayHighChangePercent:10,sessionState:'intraday' as const}};
 expect(assistantPriceClaimIssue({currentStatus:'현재 내리고 있지 않아요.'},p)).toBe('unsupported_intraday_denial');
 expect(assistantPriceClaimIssue({currentStatus:'어제 종가보다 높지만 오늘 고점보다 낮아요.'},p)).toBeUndefined();
});

it('attributes opposite sector moves to each ETF and only its own reporting', () => {
  const semiconductor = { ...base.price!, symbol: 'SOXX', changePercent: -3 };
  const technology = { ...base.price!, symbol: 'XLK', changePercent: 2 };
  const techNews = source({ scope: 'industry', title: 'Technology stocks rise after earnings',
    text: 'US technology stocks rose after companies reported stronger earnings than analysts expected. '.repeat(2) });
  const mixed: AssistantEvidencePacket = { ...base, symbol: '^GSPC', industryFocus: ['semiconductors', 'technology'],
    price: semiconductor, comparisons: [technology], evidence: [techNews] };
  expect(newsAssessmentPrompt(mixed)).toContain('기술주 (XLK): reported_driver [A1]');
  expect(newsAssessmentPrompt(mixed)).toContain('반도체 (SOXX): context_only []');
  expect(assessAssistantNews(mixed).state).not.toBe('reported_driver');
  expect(newsAssessmentPrompt({ ...mixed, comparisons: [] })).toContain('기술주 (XLK): relevant_event [A1]');
});

it('searches for the uncovered sector on the second attempt', async () => {
  const techNews = source({ title: 'Technology stocks rise after earnings', text:
    'Technology stocks on Nasdaq rose after several companies reported stronger earnings and raised their sales forecasts. '.repeat(3) });
  m.request.mockResolvedValueOnce(response([techNews])).mockResolvedValueOnce(response([]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  await collectAssistantArticles({ ...base, symbol: '^GSPC', industryFocus: ['semiconductors', 'technology'],
    price: { ...base.price!, symbol: 'SOXX', changePercent: -3 },
    comparisons: [{ ...base.price!, symbol: 'XLK', changePercent: 2 }] });
  expect(m.request).toHaveBeenCalledTimes(2);
  const instruction = m.request.mock.calls[1][0].messages[0].content;
  expect(instruction).toContain('"US semiconductor stocks 2026-11-16"');
  expect(instruction).toContain('"symbol":"XLK","direction":"up"');
});

const closingWrap = (text: string) => source({
  title: '코스닥 마감, 종목별 희비 엇갈려', scope: 'market',
  text: '코스닥 시장의 주요 종목은 이날 각각 다른 흐름으로 거래를 마쳤다. 거래소는 오후 장 마감 수치와 거래량을 공개했다. '.repeat(4) + '\n' + text,
});
const directMove = '시선AI 주가는 신규 공급 계약 소식에 급등했다.';

it('recovers the named issuer and its exact attribution from a market wrap', async () => {
  const wrap = closingWrap(directMove);
  m.request.mockResolvedValue(response([wrap]));
  const { collectAssistantArticles } = await import('@/lib/assistantArticleSources');
  const articles = await collectAssistantArticles(base);
  expect(articles.map(item => item.title)).toEqual([wrap.title]);
  expect(articles[0].scope).toBe('market');
  expect(assessAssistantNews(packet(...articles))).toMatchObject({ state: 'reported_driver', sourceIds: ['A1'] });
  expect(newsAssessmentPrompt(packet(...articles))).toContain(directMove);
  expect(m.request).toHaveBeenCalledTimes(1);
});

it.each([
  '시선AI의 경쟁사 주가는 신규 공급 계약 소식에 급등했다.',
  '시선AI를 인수한 회사의 주가는 신규 공급 계약 소식에 급등했다.',
  '시선AI 주가는 보합으로 마감했다. 다른회사 주가는 대규모 공급 계약 소식에 급등했다.',
  '전날 시선AI 주가는 신규 공급 계약 소식에 급등했다.',
  '지난 13일 시선AI 주가는 신규 공급 계약 소식에 급등했다.',
  '시선AI 주가는 신규 공급 계약 소식에 급락했다.',
  '시선AI 주가는 신규 공급 계약 소식에 급등할 가능성이 있다고 전망했다.',
  '시선AI 주가는 신규 공급 계약 소식에 급등할 수도 있다.',
])('keeps mismatched or hypothetical market-wrap evidence out of the attribution: %s', sentence => {
  expect(assessAssistantNews(packet(closingWrap(sentence)))).toMatchObject({ state: 'context_only', sourceIds: [] });
});

it('uses a daily report as an event inside a week and reserves weekly attribution for a weekly move', () => {
  const day = source({ title: '시선AI, 공급 계약 소식에 급등', text: closingWrap(directMove).text });
  expect(assessAssistantNews({ ...packet(day), period: '5d' }).state).toBe('relevant_event');
});

it('extracts a sector attribution from a market wrap without promoting a different sector', () => {
  const wrap = closingWrap('국내 반도체주는 수출 규제 우려에 하락했다.');
  const market = { ...base, symbol: '^KS11', price: { ...base.price!, symbol: '091160.KS', changePercent: -2 }, evidence: [wrap] };
  expect(assessAssistantNews({ ...market, industryFocus: ['semiconductors'] }).state).toBe('reported_driver');
  expect(assessAssistantNews({ ...market, industryFocus: ['technology'] }).state).toBe('context_only');
});

it('recovers the target attribution and its qualification late in a long market report', async () => {
  const qualification = '다만 이 계약이 전체 매출에 미칠 영향은 아직 공개되지 않았다.';
  const noise = Array.from({ length: 50 }, (_, i) => (i+1) + '번째 종목의 주가는 향후 수요와 정책 변화에 따른 시장 전망에 따라 움직였으며 실제 수주 규모는 다음 실적 발표에서 구체적으로 드러날 예정이다. '.repeat(2)).join('\n');
  const wrap = closingWrap(noise + '\n' + directMove + '\n' + qualification);
  const { fetchedArticleEvidence } = await import('@/lib/assistantArticleSources');
  const [item] = fetchedArticleEvidence(response([wrap]).content as Parameters<typeof fetchedArticleEvidence>[0], base);
  expect(item.text).toContain(directMove);
  expect(item.text).toContain(qualification);
  expect(item.text.length).toBeLessThanOrEqual(7000);
});

it('requires each market wrap to name the same sector and market in its attribution', () => {
  const wrap = closingWrap('U.S. chip stocks fell after export restrictions were announced.');
  const sector = { ...base, industryFocus: ['semiconductors' as const], evidence: [wrap] };
  expect(assessAssistantNews({ ...sector, symbol: '^KS11', price: { ...base.price!, symbol: '091160.KS', changePercent: -3 } }).state).toBe('context_only');
  const foreignHeadline = { ...wrap, title: '미국 반도체주, 수출 규제 우려에 하락' };
  expect(assessAssistantNews({ ...sector, evidence: [foreignHeadline], symbol: '^KS11', price: { ...base.price!, symbol: '091160.KS', changePercent: -3 } }).state).toBe('context_only');
  expect(assessAssistantNews({ ...sector, symbol: '^GSPC', price: { ...base.price!, symbol: 'SOXX', changePercent: -3 } }).state).toBe('reported_driver');
});

it('uses the underlying share price when attributing a leveraged fund underlying move', () => {
  const article = source({ title: 'Micron shares fall after earnings', text: 'Micron shares fell after earnings missed expectations. '.repeat(3) });
  const p = { ...packet(article), symbol: 'MUU', comparisons: [{ ...base.price!, symbol: 'MU', changePercent: -5, label: 'Micron' }] };
  expect(assessAssistantNews(p).state).toBe('reported_driver');
  expect(assessAssistantNews({ ...p, comparisons: [] }).state).toBe('relevant_event');
});

it('confirms a five-day headline against the named sector and trading-session count in its body', () => {
  const article = source({ scope: 'industry', title: '국내 반도체주, 최근 닷새 수출 규제 우려로 하락',
    text: '지난 다섯 거래일 동안 국내 반도체주에는 해외 판매가 제한될 수 있다는 우려가 부담이 됐다. ' + '실제 매출이 감소했는지는 아직 확인되지 않았다. '.repeat(3) });
  const p: AssistantEvidencePacket = { ...base, symbol: '^KS11', period: '5d', industryFocus: ['semiconductors'],
    price: { ...base.price!, symbol: '091160.KS', changePercent: -3 }, evidence: [article] };
  expect(assessAssistantNews(p).state).toBe('reported_driver');
  expect(assessAssistantNews({ ...p, evidence: [{ ...article, text: article.text.replace('다섯 거래일', '사흘') }] }).state).toBe('relevant_event');
  expect(assessAssistantNews({ ...p, evidence: [{ ...article, publishedAt: base.price!.baselineDay }] }).state).toBe('relevant_event');
});
