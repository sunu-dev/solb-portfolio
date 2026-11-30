import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import JoobiAnswerBody from '@/components/learning/JoobiAnswerBody';
import type { AssistantEvidence, AssistantEvidencePacket } from '@/lib/assistantEvidence';
import { reportedMoveForDisplay } from '@/lib/assistantNewsAssessment';
import { historyAnswer, parseHistoryTurn } from '@/lib/conversationHistory';
import { pricePreviewFromEvidence } from '@/lib/joobiProgress';
import { sourceDay } from '@/lib/joobiCitation';
import { ASSISTANT_SOURCE_NOTE, type ConversationAnswer } from '@/lib/joobiConversation';

vi.mock('@/components/common/FinancialText', () => ({ default: ({ children }: { children: string }) => <span>{children}</span> }));
const day = '2026-11-26';
const passage = '시선AI 주가는 신규 공급 계약 소식에 급등했다.';
const article: AssistantEvidence = {
  id: 'A1', kind: 'article', scope: 'company', title: '시선AI 공급 계약과 주가',
  text: `${passage}\n${'이번 계약의 규모와 납품 시점은 아직 공개되지 않았다. '.repeat(5)}`,
  url: 'https://example.org/article', publisher: '검수 매체', publishedAt: day, checkedAt: day,
};
function evidence(): AssistantEvidencePacket {
  return { symbol: '340810.KQ', version: 1, period: '1d', checkedAt: '2026-11-27T04:01:00Z',
    price: { symbol: '340810.KQ', label: '시선AI', day, baselineDay: '2026-11-25', at: '2026-11-26T06:30:00Z', price: 112, changePercent: 12, currency: 'KRW', sessionState: 'closed' },
    evidence: [article], comparisons: [], gaps: [] };
}
function response(packet?: AssistantEvidencePacket): ConversationAnswer {
  return { turnId: 1, question: '시선에이아이 전날엔 왜 뛰었어? 지금은 내리네', symbol: '340810.KQ', period: '1d',
    currentStatus: '전날은 올랐어요. 오늘 장중에 내린 원인은 확인하지 못했어요.', keyAdvice: [], conclusion: { desc: '' }, assistantEvidence: packet };
}
function html(answer: ConversationAnswer) { return renderToStaticMarkup(<JoobiAnswerBody answer={{ ...answer, pricePreview: answer.pricePreview ?? pricePreviewFromEvidence(answer.assistantEvidence) }} />); }
it('lists an article title once per URL, preserves each source note and keeps other titles on the same page', () => {
  const answer = response();
  const item = { name: '첫 기사', provider: '검수 매체', url: 'https://example.org', retrievedAt: day };
  answer._meta = { generatedAt: day, dataSources: [], sourceDetails: [
    { ...item, note: '첫째 메모' }, { ...item, url: 'https://EXAMPLE.ORG:443/', provider: '두 번째 제공처', note: '둘째 메모' },
    { ...item, name: '다른 항목' }, { ...item, url: 'https://example.org/another' },
  ] };
  const page = html(answer);
  expect(page).toContain('참고 자료 3개');
  expect(page.match(/>첫 기사</g)).toHaveLength(2);
  for (const text of ['첫째 메모', '둘째 메모', '두 번째 제공처', '다른 항목']) expect(page).toContain(text);
  expect(page.match(/href="https:\/\/example\.org\/"/g)).toHaveLength(2);
});
it('preserves source gaps and observation time, and omits an empty disclosure on older replies', () => {
  const archived = html(response());
  expect(archived).toContain('연결된 원문이 없어요');
  expect(archived).not.toContain('<details');
  const page = html(response({ ...evidence(), evidence: [], gaps: ['회사 공시 범위는 확인하지 못했어요.'] }));
  expect(page).toContain('자료 확인 범위');
  expect(page).toContain('회사 공시 범위는 확인하지 못했어요.');
  expect(page).toContain('자료를 받은 시각');
});
function accepted() {
  const packet = evidence();
  packet.reportedMove = reportedMoveForDisplay(packet);
  expect(packet.reportedMove?.passage).toBe(passage);
  return response({ ...packet, evidence: [{ ...article, text: '전체 내용은 원문에서 읽을 수 있어요.' }] });
}

describe('reported excerpts and the exact source of each claim', () => {
  it('places the short reported sentence before prices and keeps the separate uncertainty about today', () => {
    const page = html(accepted());
    expect(page).toContain('<blockquote cite="https://example.org/article"');
    expect(page.indexOf(passage)).toBeLessThan(page.indexOf('<section aria-label="시선AI 주가"'));
    expect(page).toContain('오늘 장중에 내린 원인은 확인하지 못했어요.');
    expect(page).toContain('근거 기사');
    expect(page).toContain('2026.11.26');
    expect(page).not.toContain(article.text);
    const exact = accepted();
    exact.currentStatus = passage + ' 오늘 하락 이유는 아직 확인되지 않았어요.';
    expect(html(exact).split(passage)).toHaveLength(2);
  });
  it('does not pick a company story without a reported driver or choose between competing accounts', () => {
    const packet = evidence();
    expect(reportedMoveForDisplay({ ...packet, evidence: [{ ...article, text: '시선AI는 이날 신규 공급 계약을 체결했다. '.repeat(6) }] })).toBeUndefined();
    expect(reportedMoveForDisplay({ ...packet, evidence: [article, { ...article, id: 'A2' }] })).toBeUndefined();
    expect(html(response(packet))).not.toContain('<blockquote');
  });
  it('leads with the attributed reply and puts its matching original behind the source disclosure', () => {
    const answer = accepted();
    const lead = '보도는 시선AI 주가가 신규 공급 계약 소식에 급등했다고 전했어요.';
    answer.currentStatus = lead;
    const page = html(answer);
    const disclosure = page.indexOf('<details');
    expect(page.indexOf(lead)).toBeGreaterThan(-1);
    expect(page.indexOf(lead)).toBeLessThan(disclosure);
    expect(page.indexOf('<blockquote')).toBeGreaterThan(disclosure);
    expect(page.indexOf('</details>')).toBeGreaterThan(page.indexOf(passage));
    answer.currentStatus = passage;
    expect(html(answer).indexOf('<blockquote')).toBeLessThan(html(answer).indexOf('<details'));
  });
  it('aligns timestamped sources with the exchange and retains a date-only publication day', () => {
    const packet = evidence();
    packet.evidence = [{ ...article, publishedAt: '2026-11-25T23:30:00.000Z' }];
    expect(reportedMoveForDisplay(packet)?.day).toBe(day);
    expect(sourceDay('2026-11-27T03:10:00Z', 'MSFT')).toBe(day);
    expect(sourceDay(day, 'MSFT')).toBe(day);
    expect(sourceDay('2026-02-30T00:00:00Z', 'MSFT')).toBeUndefined();
    expect(sourceDay('2026-11-26T08:00:00', 'MSFT')).toBeUndefined();
  });
  it('shows the original, date-specific later-session limit immediately after prices', () => {
    const answer = accepted();
    answer.assistantEvidence!.latestPrice = { ...answer.assistantEvidence!.price!, day: '2026-11-27' };
    answer.currentStatus = '전날 오른 채 마감했어요. 계약 규모는 공개되지 않았어요. 11월 27일 장중 하락은 이 자료로 설명할 수 없어요.';
    const page = html(answer);
    expect(page.indexOf('<section aria-label="시선AI 주가"')).toBeLessThan(page.indexOf('11월 27일 장중 하락'));
    expect(page.indexOf('11월 27일 장중 하락')).toBeLessThan(page.indexOf('계약 규모는 공개되지'));
    expect(page.split('장중 하락은')).toHaveLength(2);
  });
  it('omits the inline reference when source, address, instrument, or day do not match, while still rendering the reply', () => {
    for (const changed of [{ id: 'A3' }, { url: 'javascript:void(0)' }, { url: 'https://user@example.org' }, { publishedAt: '2026-11-25' }, { scope: 'industry' as const }, { timing: 'after-price' as const }]) {
      const answer = accepted();
      answer.assistantEvidence!.evidence = [{ ...article, ...changed }];
      expect(html(answer)).not.toContain('<blockquote');
      expect(html(answer)).toContain('오늘 장중에 내린 원인');
    }
    expect(html({ ...accepted(), symbol: 'MSFT' })).not.toContain('<blockquote');
  });
  it('renders only the explicitly linked observation next to its reference and keeps independent interpretation separate', () => {
    const answer = response(evidence());
    answer.assistantInsights = [{ kind: 'observation', text: '전날은 올랐어요.', evidenceIds: ['A1'] },
      { kind: 'interpretation', text: '매출은 앞으로 달라질 수 있어요.', evidenceIds: ['missing', 'A1'] }];
    const page = html(answer);
    expect(page.match(/근거 기사/g)).toHaveLength(1);
    expect(page.indexOf('근거 기사')).toBeLessThan(page.indexOf('오늘 장중'));
    expect(page).toContain('매출은 앞으로 달라질 수 있어요.');
    expect(html({ ...answer, symbol: 'MSFT' })).not.toContain('근거 기사');
  });
  it('round trips a bounded quote with its saved URL and date, leaving older or malformed rows readable', () => {
    const stored = historyAnswer(accepted());
    expect(stored.savedReportedMove?.passage).toBe(passage);
    expect(JSON.stringify(stored)).not.toContain('전체 내용은 원문');
    const read = (payload: ConversationAnswer) => parseHistoryTurn({ id: crypto.randomUUID(), seq: 1, context: '340810.KQ:kr:1d', created_at: '2026-11-27T04:00:00Z', answer: payload })!.answer;
    expect(html(read(stored))).toContain('<blockquote');
    for (const payload of [{ ...stored, savedSources: [] }, { ...stored, savedReportedMove: undefined },
      { ...stored, savedReportedMove: { ...stored.savedReportedMove!, url: 'https://example.org/different' } },
      { ...stored, savedReportedMove: { ...stored.savedReportedMove!, passage: 'a'.repeat(161) } }]) {
      const restored = read(payload);
      expect(html(restored)).not.toContain('<blockquote');
      expect(html(restored)).toContain('오늘 장중에 내린 원인');
    }
  });
});

describe('one heading and one copy of each statement in a reply', () => {
  it('explains an archived question-only answer once and preserves a matching local greeting', () => {
    const answer = response();
    answer.currentStatus = answer.question;
    const archived = html(historyAnswer(answer));
    expect(archived).not.toContain(answer.question);
    expect(archived.split('이 답변에는 질문에 대한 설명이 없어요.')).toHaveLength(2);
    expect(html({ ...answer, keyAdvice: ['거래일을 확인했어요.'] })).not.toContain('설명이 없어요');
    const greeting = html({ ...answer, local: true, question: '안녕하세요!', currentStatus: '안녕하세요!' });
    expect(greeting).toContain('안녕하세요!');
    expect(greeting).not.toContain('설명이 없어요');
  });
  it('renders one heading per type of insight while preserving every distinct observation and condition', () => {
    const answer = response(evidence());
    const observations = ['계약 규모는 공개되지 않았어요.', '납품 시기도 공개되지 않았어요.'];
    const interpretations = ['규모에 따라 매출 기여도가 달라질 수 있어요.', '일정에 따라 매출 인식 시기도 달라질 수 있어요.'];
    answer.assistantInsights = [
      { kind: 'observation', text: observations[0], evidenceIds: ['A1'] },
      { kind: 'interpretation', text: interpretations[0], evidenceIds: ['A1'] },
      { kind: 'observation', text: observations[1], evidenceIds: [] },
      { kind: 'interpretation', text: interpretations[1], evidenceIds: [] },
    ];
    const page = html(answer);
    expect(page.match(/자료에서 살펴본 내용/g)).toHaveLength(1);
    expect(page.match(/이런 영향으로 이어질 수 있어요/g)).toHaveLength(1);
    for (const text of [...observations, ...interpretations]) expect(page.split(text)).toHaveLength(2);
  });
  it('keeps independent references on a repeated statement and preserves the new part of the conclusion in live and restored replies', () => {
    const packet = evidence();
    packet.evidence.push({ ...article, id: 'A2', url: 'https://example.org/second', title: '추가 보도' });
    const answer = response(packet);
    const repeated = '공급 규모는 공개되지 않았어요.';
    const qualification = '2026년 매출 전망은 아직 바뀌지 않았어요.';
    answer.currentStatus = repeated;
    answer.keyAdvice = [repeated];
    answer.assistantInsights = ['A1', 'A2', 'A2'].map(id => ({ text: repeated, kind: 'observation', evidenceIds: [id] }));
    answer.followUps = ['납품 시기는 언제 공개돼요?'];
    answer.conclusion.desc = repeated + ' ' + qualification + ' ' + ASSISTANT_SOURCE_NOTE;
    const page = html(answer);
    expect(page.match(/근거 기사/g)).toHaveLength(2);
    for (const markup of [page, html(historyAnswer(answer))]) {
      expect(markup.split(repeated)).toHaveLength(2);
      expect(markup.split(qualification)).toHaveLength(2);
      expect(markup).not.toContain(ASSISTANT_SOURCE_NOTE);
    }
  });
  it('shows one reported lead and keeps independent attribution and numbers in the answer', () => {
    const answer = accepted();
    const duplicate = '보도는 시선AI 주가가 신규 공급 계약 소식에 급등했다고 전했어요.';
    const changed = '보도는 시선AI 주가가 신규 공급 계약 소식에 12% 급등했다고 전했어요.';
    const attributed = '다른 매체는 시선AI 주가가 신규 공급 계약 소식에 급등했다고 전했어요.';
    answer.currentStatus = [duplicate, changed, attributed].join(' ');
    const page = html(answer);
    expect(page.split('검수 매체')).toHaveLength(2);
    expect(page.split(passage)).toHaveLength(2);
    expect(page.split(duplicate)).toHaveLength(2);
    expect(page.indexOf(duplicate)).toBeLessThan(page.indexOf('<details'));
    expect(page.indexOf(passage)).toBeGreaterThan(page.indexOf('<summary'));
    expect(page.indexOf(passage)).toBeLessThan(page.indexOf('</details>'));
    expect(page).toContain(changed);
    expect(page).toContain(attributed);
  });
});

describe('reading a sector outlook', () => {
  const lead = '반도체 업종에서는 실제 주문이 늘어나는지 볼 필요가 있어요.';
  const limit = '오늘의 시연만으로는 주문 증가를 확인하기 어려워요.';
  const detail = '고객사가 제품을 주문하면 제조사의 수주 내역에 잡힐 수 있어요.';
  const cashFlow = '보도에 따르면 외국인은 코스피에서 순매수했어요.';
  function outlook(): ConversationAnswer {
    const packet = evidence();
    packet.symbol = '^KS11';
    packet.price = { ...packet.price!, symbol: '^KS11', label: '코스피' };
    packet.evidence = [{ ...article, title: '코스피 수급 동향', scope: 'market', text: cashFlow }];
    return { ...response(packet), question: '반도체는 어떨거 같아?', symbol: 'GENERAL', market: 'kr',
      currentStatus: lead + ' ' + limit, keyAdvice: [detail],
      assistantInsights: [{ kind: 'observation', text: cashFlow, evidenceIds: ['A1'] }] };
  }
  const detailQuestion = '실제 주문이 늘었는지는 어떻게 알 수 있어요?';
  const observed = '11월 1~20일 한국 반도체 수출액은 지난해 같은 기간보다 늘었어요.';
  function sourcedOutlook(): ConversationAnswer {
    const answer = outlook();
    const packet = answer.assistantEvidence!;
    packet.sectorOutlook = true;
    packet.industryFocus = ['semiconductors'];
    packet.evidence = [{ ...article, kind: 'publication', scope: 'industry', title: '11월 1~20일 반도체 수출', text: observed }];
    answer.currentStatus = observed + ' ' + limit;
    answer.assistantInsights = [{ kind: 'observation', text: observed, evidenceIds: ['A1'] }];
    answer.outlookDetailQuestion = detailQuestion;
    return answer;
  }
  function restoreOutlook(saved: ConversationAnswer) {
    return parseHistoryTurn({ id: crypto.randomUUID(), seq: 1, context: 'GENERAL:kr:1d',
      created_at: '2026-11-27T00:00:00Z', answer: saved })!.answer;
  }
  it('shows a reported share comparison once while preserving its publisher and distinct observations', () => {
    const answer = sourcedOutlook();
    const packet = answer.assistantEvidence!;
    packet.evidence = [
      { ...packet.evidence[0], kind: 'article', publisher: '한국경제', publishedAt: '2026-11-23' },
      { ...article, id: 'A2', publisher: '뉴스핌', publishedAt: '2026-11-19', url: 'https://example.org/exports', title: '10월 누적 반도체 수출 비중' },
    ];
    const fact = '올해 10월까지 누적 기준 반도체는 전체 수출의 42.2%로, 지난해 24.4%에서 커졌어요.';
    const explanation = '한 품목에 기대는 정도가 커져 반도체 가격의 영향도 커질 수 있어요.';
    const reported = '뉴스핌은 올해 10월까지 반도체 수출 비중이 42.2%로 지난해 24.4%보다 커졌다고 전했어요.';
    answer.keyAdvice = [fact + ' ' + explanation];
    const claim = { kind: 'observation' as const, text: reported, evidenceIds: ['A2'] };
    answer.assistantInsights!.push(claim);
    const saved = historyAnswer(answer);
    expect(saved.keyAdvice).toEqual([fact + ' ' + explanation]);
    const restored = restoreOutlook(saved);
    expect(restored.savedOutlookDetails).toEqual([{ text: fact, sources: [{
      title: '10월 누적 반도체 수출 비중', kind: 'article', publisher: '뉴스핌', day: '2026-11-19', url: 'https://example.org/exports',
    }] }]);
    expect(historyAnswer(restored).savedOutlookDetails).toEqual(restored.savedOutlookDetails);
    for (const turn of [answer, restored]) {
      const page = html(turn);
      expect(page.match(/42\.2%/g)).toHaveLength(1);
      expect(page.match(/24\.4%/g)).toHaveLength(1);
      expect(page).not.toContain('자료에서 살펴본 내용');
      expect(page).toContain(fact);
      expect(page).not.toContain(reported);
      expect(page).toContain(explanation);
      expect(page).toContain('뉴스핌');
      expect(page).toContain('href="https://example.org/exports"');
      expect(page).toContain('2026.11.23');
      expect(page).toMatch(/2026\.11\.23<\/time><\/span><svg/);
      expect(page).toContain('2026.11.19');
    }
    const legacy = restoreOutlook({ ...saved, savedOutlookDetails: undefined, keyAdvice: [...saved.keyAdvice, observed, reported] });
    const legacyPage = html(legacy);
    expect(legacyPage).toContain(fact);
    expect(legacyPage).not.toContain(reported);
    expect(legacyPage).toContain('href="https://example.org/exports"');
    expect(legacyPage).not.toContain('2026.11.19');
    const savedClaim = saved.savedOutlookDetails![0];
    for (const other of [{ ...savedClaim, text: '다른 설명이에요.' }, { ...savedClaim, sources: [{ ...savedClaim.sources[0], url: 'https://example.org/unrelated' }] }]) {
      expect(restoreOutlook({ ...saved, savedOutlookDetails: [other] }).savedOutlookDetails).toBeUndefined();
    }
    for (const changed of [reported.replace('42.2%', '42.7%'), reported.replace('10월까지', '9월까지'), reported.replace('반도체', '자동차'),
      reported.replace('커졌다고', '작아졌다고'), reported.replace('커졌다고', '커지지 않았다고'),
      reported.replace('비중이', '영업이익률이'), reported.replace('뉴스핌은', '다른 매체는')]) {
      const turn = { ...answer, assistantInsights: [answer.assistantInsights![0], { ...claim, text: changed }] };
      expect(html(turn)).toContain('자료에서 살펴본 내용');
      expect(html(turn)).toContain(changed);
    }
  });
  it('opens a verified source in one click and describes the hidden explanation on live and restored turns', () => {
    const answer = sourcedOutlook();
    const saved = historyAnswer(answer);
    expect(saved.assistantEvidence).toBeUndefined();
    expect(saved.industryFocus).toEqual(['semiconductors']);
    for (const turn of [answer, restoreOutlook(saved)]) {
      const page = html(turn);
      const split = page.indexOf('data-answer-background');
      const opening = page.slice(0, split), background = page.slice(split);
      expect(opening).toContain(observed);
      expect(opening).toContain(limit);
      expect(opening).not.toContain('<sup');
      expect(opening).toMatch(/<a href="https:\/\/example.org\/article"[^>]*data-answer-source/);
      expect(opening).toContain('발표 원문');
      expect(opening).toContain('검수 매체');
      expect(opening).toContain('2026.11.26');
      expect(opening).not.toContain(detail);
      expect(background.slice(0, background.indexOf('</summary>'))).toContain(detailQuestion);
      expect(background).toContain(detail);
      expect(page.match(/href="https:\/\/example.org\/article"/g)).toHaveLength(1);
    }
  });
  it('keeps all original publishers when one observation cites more than one and preserves distinct source notes', () => {
    const answer = sourcedOutlook();
    answer.assistantEvidence!.evidence.push({ ...article, id: 'A2', url: 'https://example.org/second', publisher: '다른 매체' });
    answer.assistantInsights![0].evidenceIds.push('A2');
    answer._meta = { generatedAt: day, dataSources: [], sourceDetails: [{ name: '11월 1~20일 반도체 수출',
      url: article.url, provider: article.publisher, retrievedAt: day, note: '통관일 기준 잠정치' }] };
    const page = html(answer);
    expect(page.match(/data-answer-source/g)).toHaveLength(2);
    expect(page).toContain('통관일 기준 잠정치');
    expect(page.match(/href="https:\/\/example.org\/article"/g)).toHaveLength(1);
    const otherDay = html({ ...answer, assistantEvidence: { ...answer.assistantEvidence!,
      evidence: answer.assistantEvidence!.evidence.map(item => ({ ...item, publishedAt: '' })) } });
    expect(otherDay.slice(0, otherDay.indexOf('data-answer-background'))).not.toContain('dateTime=');
  });
  it('does not upgrade a partial or ambiguous citation, a headline, a detached saved link or a mismatched period', () => {
    const answer = sourcedOutlook();
    const packet = answer.assistantEvidence!;
    const saved = historyAnswer(answer);
    const mutations: ConversationAnswer[] = [
      { ...answer, assistantInsights: [{ kind: 'observation', text: observed.slice(0, -4), evidenceIds: ['A1'] }] },
      { ...answer, assistantInsights: [{ kind: 'interpretation', text: observed, evidenceIds: ['A1'] }] },
      { ...answer, assistantInsights: [{ kind: 'observation', text: observed, evidenceIds: ['A1', 'missing'] }] },
      { ...answer, assistantEvidence: { ...packet, evidence: [...packet.evidence, ...packet.evidence] } },
      { ...answer, assistantEvidence: { ...packet, evidence: [{ ...article, kind: 'headline' }] } },
      { ...answer, assistantEvidence: { ...packet, evidence: [{ ...article, url: 'javascript:void(0)' }] } },
      { ...answer, market: 'us' },
      restoreOutlook({ ...saved, savedSources: [{ title: '다른 발표', url: article.url }] }),
      restoreOutlook({ ...saved, currentStatus: limit }),
      restoreOutlook({ ...saved, pricePreview: { ...saved.pricePreview!, otherWindow: { ...saved.pricePreview!.prices[0], day: '2026-11-27', baselineDay: day, period: '1d' } } }),
    ];
    for (const turn of mutations) expect(html(turn)).not.toContain('data-answer-source');
  });
  it('omits an empty disclosure and drops invalid detail titles without hiding the available source', () => {
    const answer = sourcedOutlook();
    answer.keyAdvice = [];
    answer.assistantEvidence!.checkedAt = '';
    answer.assistantEvidence!.price = undefined;
    for (const turn of [answer, restoreOutlook(historyAnswer(answer))]) {
      const page = html(turn);
      expect(page).toContain('data-answer-source');
      expect(page).not.toContain('<details');
      expect(page).not.toContain(detailQuestion);
    }
    const invalid = html({ ...sourcedOutlook(), outlookDetailQuestion: '자료ID A1을 봤나요?' });
    expect(invalid).not.toContain('자료ID');
    expect(invalid).toContain(detail);
  });
  it('keeps both authored opening sentences above the market price and its separately sourced cash-flow observation, also after restoring history', () => {
    const answer = outlook();
    for (const turn of [answer, historyAnswer(answer)]) {
      const page = html(turn);
      const at = page.indexOf('data-answer-background');
      expect(at).toBeGreaterThan(page.indexOf('data-answer-opening'));
      const opening = page.slice(0, at), notes = page.slice(at);
      expect(opening).toContain(lead);
      expect(opening).toContain(limit);
      expect(opening).not.toMatch(/근거 기사|검수 매체|코스피 등락률|순매수|수주 내역/);
      expect(notes).toContain('설명과 자료 보기');
      expect(notes).toContain('코스피 등락률');
      for (const text of [cashFlow, detail]) expect(notes.split(text)).toHaveLength(2);
      const byline = notes.slice(0, notes.indexOf('</summary>'));
      if (turn.assistantEvidence) {
        expect(byline).toContain('검수 매체');
        expect(notes.indexOf('근거 기사')).toBeGreaterThan(notes.indexOf(cashFlow));
      } else expect(byline).toContain('참고 자료 1개');
    }
  });
  it('retains the original one-sentence opening for an older reply without an industry field', () => {
    const answer = historyAnswer(outlook());
    answer.currentStatus = '당일 반도체 대형주는 시장과 함께 강했어요.';
    const page = html(answer);
    const opening = page.slice(0, page.indexOf('data-answer-background'));
    expect(opening).toContain(answer.currentStatus);
    expect(opening).not.toContain(detail);
    expect(opening).not.toContain('코스피 등락률');
    expect(page).not.toContain(lead);
  });
  it('keeps a verified first sentence beside its condition and identifies its own source when the single disclosure opens', () => {
    const answer = outlook();
    answer.assistantInsights = [{ kind: 'interpretation', text: lead, evidenceIds: ['A1'] }];
    const page = html(answer);
    const at = page.indexOf('data-answer-background');
    const opening = page.slice(0, at), notes = page.slice(at);
    expect(opening).toMatch(/<sup[^>]*>.*?참고 자료 .*?1<\/sup>/);
    expect(opening.indexOf('</sup>')).toBeLessThan(opening.indexOf(limit));
    expect(opening).not.toContain('<summary');
    expect(notes).toContain('해석에 참고한 자료');
    expect(notes).toContain('2026.11.26');
    expect(notes.match(/href="https:\/\/example.org\/article"/g)).toHaveLength(1);
    expect(notes.indexOf('코스피 수급 동향')).toBeLessThan(notes.indexOf(detail));
  });
  it('keeps single-stock and broad-market price questions, paired periods and short definitions in their existing layout', () => {
    const answer = outlook();
    const turn = historyAnswer(answer);
    const first = turn.pricePreview!;
    const short = { ...response(), question: 'ETF 분배금은 어디서 나와요?', symbol: 'GENERAL',
      currentStatus: 'ETF가 받은 배당금이 재원이 돼요.', keyAdvice: ['채권 이자도 포함돼요.'], conclusion: { desc: '분배 주기는 상품마다 달라요.' } };
    for (const item of [{ ...answer, symbol: 'MSFT' }, { ...answer, question: '코스피 전망은 어때?' },
      { ...answer, question: '반도체는 왜 올랐어?' }, { ...turn, pricePreview: { ...first, otherWindow: { ...first.prices[0], day: '2026-11-27', baselineDay: day, period: '1d' as const } } },
      short, { ...answer, local: true }]) expect(html(item)).not.toContain('data-answer-background');
    expect(html(short)).toContain('분배 주기는 상품마다 달라요.');
  });
});

describe('dated reading in a new and a restored reply', () => {
  function paired() {
    const answer = accepted();
    const packet = answer.assistantEvidence!;
    packet.otherWindow = { reference: 'latest', period: '1d', price: {
      ...packet.price!, day: '2026-11-27', baselineDay: day, changePercent: -5.36,
      at: '2026-11-27T04:00:00Z', sessionState: 'intraday',
    } };
    answer.pricePreview = pricePreviewFromEvidence(packet);
    return answer;
  }
  function rows(page: string) {
    const start = page.indexOf('<section aria-label="시선AI 주가"');
    return page.slice(start, page.indexOf('</section>', start)).split(/<div\b[^>]*\bdata-price-day="[^"]+"[^>]*>/).slice(1);
  }
  function restore(answer: ConversationAnswer) {
    return parseHistoryTurn({ id: crypto.randomUUID(), seq: 1, context: '340810.KQ:kr:1d', created_at: '2026-11-27T04:01:00Z', answer: historyAnswer(answer) })!.answer;
  }
  it('keeps the reported cause and the later gap on their own rows after a reload', () => {
    const answer = paired();
    const gap = '오늘 장중 하락은 이 자료로 설명할 수 없어요.';
    const context = '납품 규모는 공개되지 않았어요.';
    answer.currentStatus = '보도는 시선AI 주가가 신규 공급 계약 소식에 급등했다고 전했어요. ' + context + ' ' + gap;
    for (const turn of [answer, restore(answer)]) {
      const page = html(turn);
      const [previous, latest] = rows(page);
      expect(previous).toContain('시선AI 주가가 신규 공급 계약 소식에 급등했다는 보도가 있었어요.');
      expect(previous).toContain('cite="https://example.org/article"');
      expect(previous).not.toContain(gap);
      expect(latest).toContain(gap);
      expect(latest).not.toContain('검수 매체');
      expect(page.split(gap)).toHaveLength(2);
      expect(page.split(context)).toHaveLength(2);
      const citation = previous.match(/<summary[^>]*>(?:(?!<\/summary>)[\s\S])*?근거 기사(?:(?!<\/summary>)[\s\S])*?<\/summary>/)?.[0];
      expect(citation).toContain('검수 매체');
      expect(citation).not.toContain('2026.11.26');
      expect(previous).toContain('기사 발행일 · <time dateTime="2026-11-26">2026.11.26</time>');
      const notes = page.slice(page.indexOf('배경과 참고 자료'), page.lastIndexOf('</details>'));
      expect(notes).toContain(context);
      expect(notes).toContain('참고 자료 1개');
      expect(notes).toContain('href="https://example.org/article"');
      expect(page).toContain('11월 27일 오후 1시 가격은 11월 26일 종가보다 5.36% 낮았어요.');
    }
  });
  it('supports a verified report only on the second date and independent reports on both', () => {
    const answer = paired();
    const packet = answer.assistantEvidence!;
    const nextDay = packet.otherWindow!.price.day;
    const nextQuote = '시선AI 주가는 실적 우려로 하락했다.';
    packet.otherReportedMove = { symbol: answer.symbol, day: nextDay, passage: nextQuote, sourceId: 'A2' };
    packet.evidence.push({ ...article, id: 'A2', title: '당일 실적 보도', url: 'https://example.org/later', publishedAt: nextDay + 'T02:30:00Z' });
    answer.currentStatus = '계약과 실적은 별개의 소식이에요.';
    for (const both of [true, false]) {
      if (!both) packet.reportedMove = undefined;
      for (const turn of [answer, restore(answer)]) {
        const [previous, latest] = rows(html(turn));
        expect(previous.includes('cite="https://example.org/article"')).toBe(both);
        expect(previous).not.toContain(nextQuote);
        expect(latest).toContain(nextQuote);
        expect(latest).not.toContain(passage);
      }
    }
  });
  it('keeps two explicitly dated limits on their rows even when neither has a verified article', () => {
    const answer = paired();
    answer.assistantEvidence!.reportedMove = undefined;
    const yesterday = '11월 26일 상승 원인은 확인하지 못했어요.';
    const today = '2026년 11월 27일 장중 하락 이유는 알 수 없어요.';
    answer.currentStatus = yesterday + ' ' + today;
    const [previous, latest] = rows(html(answer));
    expect(previous).toContain(yesterday);
    expect(previous).not.toContain(today);
    expect(latest).toContain(today);
    expect(latest).not.toContain(yesterday);
  });
  it('keeps other dates, subjects, multi-date statements and opposite moves in the original text', () => {
    const answer = paired();
    answer.pricePreview!.answerDay = '2026-11-30';
    const limits = ['어제 하락 이유는 알 수 없어요.', '오늘 상승 이유는 확인하지 못했어요.',
      '11월 27일 코스피 상승 이유는 알 수 없어요.', '11월 27일 상승 이유는 알 수 없어요.',
      '11월 26일 상승과 11월 27일 하락의 원인은 확인하지 못했어요.', '2025년 11월 26일 하락 이유는 알 수 없어요.'];
    answer.currentStatus = limits.join(' ');
    const page = html(answer);
    for (const limit of limits) {
      expect(page.split(limit)).toHaveLength(2);
      for (const row of rows(page)) expect(row).not.toContain(limit);
    }
  });
});
