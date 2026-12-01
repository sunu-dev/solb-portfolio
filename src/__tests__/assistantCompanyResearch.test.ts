import { describe, it, expect } from 'vitest';
import { cleanAssistantAnswer } from '@/lib/assistantEvidence';
import type { ContentBlock } from '@anthropic-ai/sdk/resources/messages';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
import { companyResearchPacket, companyResearchCoverage, companyListingIssue, resolveCompanyResearch } from '@/lib/assistantCompanyResearch';
import { assistantNeedsArticles, assistantNeedsMarketEvidence, assistantQuestionPrompt, assistantContextIssue, parseAssistantQuestion } from '@/lib/assistantQuestion';
import { assistantArticleWindow, fetchedArticleEvidence, companyRetrievalInstruction, needsArticleSupplement } from '@/lib/assistantArticleSources';
const resolve = (text: string) => resolveAssistantSubject({ text, unclearTerms: [], market: 'kr', symbol: '340810.KQ' }).question;
const now = Date.parse('2026-11-17T08:00:00Z');
const packet = companyResearchPacket(resolve('앤스로픽이 상장하면 어떨거 같아'), now)!;
const body = 'Anthropic develops AI services for business customers. This article describes its products, revenue model and infrastructure costs. No IPO schedule was confirmed in the announcement. '.repeat(3);
function fetch(url: string, title: string, date = '', text = body): ContentBlock {
  return { type: 'web_fetch_tool_result', tool_use_id: 'tool', caller: { type: 'direct' }, content: { type: 'web_fetch_result', url, retrieved_at: packet.checkedAt,
    content: { type: 'document', title, citations: null, source: { type: 'text', media_type: 'text/plain', data: `${date ? 'Published '+date : ''}\n${text}` } } } };
}
describe('company-first research', () => {
  it('keeps issuer sources after a listing appears and distinguishes products tracking the issuer', () => {
    const question = { text: '앤트로픽 최근 소식', unclearTerms: [] };
    expect(resolveCompanyResearch(question, [{ symbol: 'ANT', label: '앤트로픽' }])?.domains).toContain('anthropic.com');
    expect(resolveCompanyResearch({ ...question, text: '그래닛셰어즈 앤트로픽(ANT) 2X 최근 소식' },
      [{ symbol: 'AIL', label: '그래닛셰어즈 앤트로픽(ANT) 2X' }])).toBeUndefined();
  });
  it.each(['앤스로픽이 상장하면 어떨거 같아', '앤트로픽 최근 소식', 'Anthropic IPO 전망'])('clears stale security/market context: %s', text => {
    const q = resolve(text);
    expect(q.companyResearch?.id).toBe('anthropic');
    expect(q.symbol).toBeUndefined(); expect(q.sessionReference).toBeUndefined();
    expect(assistantNeedsMarketEvidence(q)).toBe(false); expect(assistantNeedsArticles(q)).toBe(false);
  });
  it.each(['IPO가 뭐야', '시선AI 어제 왜 올랐어', '금리가 오르면 주가는 왜 내려?', '애플 요즘 주가 어때'])('preserves other question paths: %s', text => {
    expect(resolve(text).companyResearch).toBeUndefined();
  });
  it('derives research server-side and does not accept forged domains', () => {
    expect(parseAssistantQuestion({ questionConsent: true, questionText: '앤스로픽 상장 전망', companyResearch: { domains: ['evil.test'] } })?.companyResearch).toBeUndefined();
  });
  it('answers a company business question without instructing the writer to speculate about an IPO', () => {
    const company = resolve('앤스로픽은 어떤 회사야?');
    const prompt = assistantQuestionPrompt(company, { evidence: companyResearchPacket(company, now)! });
    expect(company.companyResearch?.topic).toBe('business');
    expect(prompt).not.toContain('그 뒤 상장한다면');
    expect(prompt).not.toContain('상장 상태와 보도 수준');
  });
  it('continues the company topic from a user question, not generated prose', () => {
    const q = resolveAssistantSubject({ text: '그럼 비용은 왜 많이 들어?', unclearTerms: [], history: [{ question: '앤스로픽 상장 전망', answer: 'Tesla 얘기', symbol: 'GENERAL', market: 'kr' }] }).question;
    expect(q.companyResearch?.id).toBe('anthropic');
  });
  it('uses a 90 day reporting window and public identity only', () => {
    expect(assistantArticleWindow(packet)).toMatchObject({ from: '2026-08-19', to: '2026-11-17' });
    const instruction = companyRetrievalInstruction(packet);
    expect(instruction).toContain('Anthropic IPO latest news');
    expect(instruction).not.toContain('340810');
  });
  it('accepts undated official background but never labels it new reporting', () => {
    const sources = fetchedArticleEvidence([fetch('https://www.anthropic.com/company', 'About Anthropic')], packet, now);
    expect(sources).toHaveLength(1); expect(sources[0]).toMatchObject({ kind: 'reference', publishedAt: '' });
    expect(needsArticleSupplement(packet, sources)).toBe(true);
  });
  it('rejects generic market wraps, old/future articles, unofficial undated pages and snippets', () => {
    const sources = fetchedArticleEvidence([
      fetch('https://newspim.com/a', '오늘 코스피 하락', '2026-11-17'),
      fetch('https://newspim.com/b', 'Anthropic IPO', '2025-11-17'),
      fetch('https://newspim.com/c', 'Anthropic IPO', '2026-11-18'),
      fetch('https://newspim.com/d', 'Anthropic IPO'),
      fetch('https://anthropic.com.evil.test/company', 'About Anthropic'),
      fetch('https://newspim.com/e', 'Anthropic IPO', '2026-11-17', 'snippet'),
    ], packet, now);
    expect(sources).toHaveLength(0);
  });
  it('keeps current company reporting plus official business context', () => {
    const sources = fetchedArticleEvidence([fetch('https://newspim.com/a', 'Anthropic IPO plans', '2026-11-17'), fetch('https://anthropic.com/company', 'About Anthropic')], packet, now);
    expect(sources).toHaveLength(2); expect(needsArticleSupplement(packet, sources)).toBe(false);
    const prompt = assistantQuestionPrompt(resolve('앤스로픽 상장 전망'), { evidence: {...packet, evidence: sources} });
    expect(prompt).toContain('공식 발표·추진 보도·추측'); expect(prompt).toContain('사업 성장과 비용 부담');
    expect(assistantContextIssue({currentStatus:'앤스로픽 상장이 오늘 증시 약세의 직접 원인이라고 단정할 수는 없어요.'}, resolve('앤스로픽 상장 전망'))).toBe('company_topic_drift');
  });
});

it('an official offering announcement alone does not satisfy business coverage', () => {
  const source = fetchedArticleEvidence([fetch('https://anthropic.com/news/roadshow', 'Anthropic IPO roadshow', '2026-11-10',
    'Anthropic launched the roadshow for its initial public offering. The proposed offering consists of Class A common stock and the registration statement has not become effective. '.repeat(3))], packet, now);
  expect(companyResearchCoverage(source)).toEqual({ business: false, offering: true });
  expect(needsArticleSupplement(packet, source)).toBe(true);
  expect(companyRetrievalInstruction(packet, source)).toContain('products customers revenue business model');
});
it('accepts undated official product pages as background, never undated news', () => {
  const sources = fetchedArticleEvidence([fetch('https://anthropic.com/claude', 'Claude from Anthropic'), fetch('https://anthropic.com/news/unknown', 'Anthropic IPO')], packet, now);
  expect(sources).toHaveLength(1); expect(sources[0]).toMatchObject({kind: 'reference', publishedAt: ''});
});

describe('IPO evidence in the fetched document', () => {
  const research = resolve('앤스로픽이 상장하면 어떨거 같아');
  const intro = 'Anthropic develops AI services for business customers. Its products include tools for writing and coding. Customers pay subscription fees for access. ';
  const article = (sentence: string, headline = 'Anthropic IPO explained') => fetchedArticleEvidence([
    fetch('https://newspim.com/profile', headline, '2026-11-16', intro + sentence + ' The report also describes the product range and explains the monthly pricing for existing customers.'),
  ], packet, now);
  it.each([
    'The current products include coding tools and enterprise support.',
    'OpenAI has filed for its IPO and appointed the lead banks.',
    '다른 회사의 기업공개를 예로 들어 공모 절차를 설명한다.',
  ])('continues searching when the body lacks an offering update about the issuer: %s', sentence => {
    expect(needsArticleSupplement(packet, article(sentence))).toBe(true);
  });
  it('keeps company and authoritative stage separate in the assembled answer prompt', () => {
    const docs = article('Anthropic filed its registration statement for an initial public offering. Its shares are expected to begin trading next month.');
    expect(needsArticleSupplement(packet, docs)).toBe(false);
    const prompt = assistantQuestionPrompt(research, { evidence: { ...packet, evidence: docs } });
    expect(prompt).toContain('등록 서류 제출');
    expect(prompt).toContain('거래 개시 근거 없음');
  });
  it('requires a completed first trade for an assertion of trading, including when an expected date has passed', () => {
    const sources = article('Anthropic launched its IPO roadshow. Its shares are expected to begin trading tomorrow.');
    const docs = { ...packet, evidence: sources };
    expect(companyListingIssue({ currentStatus: '앤스로픽은 나스닥에서 거래를 시작했어요.' }, docs)).toBe(true);
    expect(companyListingIssue({ conclusion: { desc: '이 회사는 이미 상장한 상태예요.' } }, docs)).toBe(true);
    expect(companyListingIssue({ currentStatus: '거래를 시작했다는 뜻은 아니에요. 상장하면 일반 투자자도 주식을 거래할 수 있어요.' }, docs)).toBe(false);
    expect(companyListingIssue({ currentStatus: '엔비디아는 나스닥에서 거래되고 있어요. 앤스로픽은 공모를 준비해요.' }, docs)).toBe(false);
    const traded = article('Anthropic shares began trading on Nasdaq after its initial public offering.');
    expect(companyListingIssue({ currentStatus: '앤스로픽은 나스닥에서 거래를 시작했어요.' }, { ...packet, evidence: traded })).toBe(false);
  });
  it('distinguishes a confirmed exchange listing from the first trade', () => {
    const sources = article('Anthropic was listed on Nasdaq. Its shares have not yet started trading.');
    const docs = { ...packet, evidence: sources };
    expect(companyListingIssue({ currentStatus: '앤스로픽은 나스닥에 상장됐어요.' }, docs)).toBe(false);
    expect(companyListingIssue({ currentStatus: '앤스로픽은 나스닥에서 거래를 시작했어요.' }, docs)).toBe(true);
  });
  it('flags conflicting trade reports and respects a subsequent first trading day', () => {
    const [story] = article('Anthropic shares began trading on Nasdaq after its initial public offering.');
    const [official] = article('Anthropic has filed a registration statement. Its shares have not yet started trading.');
    const older = { ...story, id: 'A1', publishedAt: '2026-11-12' };
    const correction = { ...official, kind: 'publication' as const, id: 'A2', publishedAt: '2026-11-16' };
    const report = { currentStatus: '앤스로픽은 거래를 시작했어요.' };
    expect(companyListingIssue(report, { ...packet, evidence: [correction, older] })).toBe(true);
    expect(assistantQuestionPrompt(research, { evidence: { ...packet, evidence: [correction, older] } })).toContain('거래 개시 보도와 후속 자료가 상충');
    expect(companyListingIssue(report, { ...packet, evidence: [correction, { ...older, publishedAt: '2026-11-17' }] })).toBe(false);
  });
  it('compares the explicit observation date of a retrospective denial, not the day the article repeats it', () => {
    const [launch] = article('Anthropic shares began trading on Nasdaq.', 'Anthropic first trading day');
    const [profile] = article('As of 2026-11-01, Anthropic shares have not yet started trading.', 'Anthropic profile');
    const docs = { ...packet, evidence: [{ ...launch, publishedAt: '2026-11-13' }, { ...profile, publishedAt: '2026-11-16' }] };
    expect(companyListingIssue({ currentStatus: '앤스로픽은 나스닥에서 거래를 시작했어요.' }, docs)).toBe(false);
  });
  it('rejects a counterfactual and a first trade dated after the report', () => {
    for (const sentence of ['앤스로픽이 나스닥에서 거래를 시작했다면 고객도 주주가 될 수 있었을 것이다.',
      'Anthropic shares began trading on 2026-12-10.', 'Reports that Anthropic shares began trading were false.']) {
      expect(companyListingIssue({ currentStatus: '앤스로픽은 거래를 시작했어요.' }, { ...packet, evidence: article(sentence) })).toBe(true);
    }
  });
});

it('removes pure internal source notes and keeps mixed sentences, dates, evidence IDs and paragraphs intact', () => {
  const docs = { ...packet, evidence: [
    { id: 'A2', kind: 'publication' as const, title: '공개 발표', text: '', url: 'https://example.org/a', publisher: '검수용 회사', publishedAt: '2026-11-26', checkedAt: packet.checkedAt },
    { id: 'A3', kind: 'reference' as const, title: '회사 소개', text: '', url: 'https://example.org/b', publisher: '검수용 회사', publishedAt: '', checkedAt: packet.checkedAt },
  ] };
  const report = cleanAssistantAnswer({
    currentStatus: '컴퓨팅 자원이 필요해요 [A3]. A3은 날짜가 없는 회사 소개라 사업 설명에만 써요.\n\n[A2]에 따르면 11월 26일에 서류를 냈어요 (A2).',
    keyAdvice: ['A3은 날짜가 없는 회사 소개지만 유료 고객을 명시했어요. 회사[A2]는 신고서를 냈어요.'],
    assistantInsights: [{ text: '여러 보도가 일치해요 [A2, A3].', evidenceIds: ['A2', 'A3'] }],
    followUps: ['발표일을 어떻게 확인해요?'],
  }, docs);
  expect(report.currentStatus).toBe('컴퓨팅 자원이 필요해요.\n\n공개 발표에 따르면 11월 26일에 서류를 냈어요.');
  expect(report.keyAdvice).toEqual(['참고 자료는 날짜가 없는 회사 소개지만 유료 고객을 명시했어요. 회사는 신고서를 냈어요.']);
  expect(report.assistantInsights).toEqual([{ text: '여러 보도가 일치해요.', evidenceIds: ['A2', 'A3'] }]);
});
