import { describe, expect, it } from 'vitest';
import type { AssistantEvidence, AssistantEvidencePacket, PriceComparison } from '@/lib/assistantEvidence';
import { reportedMoveForDisplay } from '@/lib/assistantNewsAssessment';
import { historyAnswer, parseHistoryTurn } from '@/lib/conversationHistory';
import { answerReportedMoves, articleMatchesPriceTime } from '@/lib/joobiCitation';
import type { ConversationAnswer } from '@/lib/joobiConversation';

const primary: PriceComparison = { symbol: '340810.KQ', label: '시선AI', baselineDay: '2026-11-26', day: '2026-11-27',
  price: 120, changePercent: 12, currency: 'KRW', at: '2026-11-27T04:00:00Z', sessionState: 'intraday' };
const previous: PriceComparison = { ...primary, baselineDay: '2026-11-25', day: '2026-11-26', price: 107, changePercent: -3,
  at: '2026-11-27T04:02:00Z', sessionState: 'closed', timeBasis: 'retrieval' };
const article = (quote: PriceComparison, id: string, sentence: string): AssistantEvidence => ({
  kind: 'article', scope: 'company', id, title: `시선AI ${quote.day} 시황`, url: `https://example.org/${id}`, publisher: '검수 매체',
  text: sentence + '\n' + '납품 규모와 투자 일정이 달라질지는 추후 실적 발표에서 확인할 예정이다. '.repeat(3),
  publishedAt: quote.day, publishedInstant: quote.day + 'T01:15:00Z', checkedAt: previous.at, timing: 'before-price',
});
const todayNews = article(primary, 'A2', '시선AI 주가는 공급 계약 소식에 급등했다.');
const priorNews = article(previous, 'A1', '시선AI 주가는 공장 가동 지연 우려에 급락했다.');
const packet: AssistantEvidencePacket = { version: 1, symbol: primary.symbol, period: '1d', price: primary, checkedAt: previous.at,
  otherWindow: { period: '1d', reference: 'previous', price: previous }, evidence: [priorNews, todayNews], comparisons: [], gaps: [] };
function reply(p: AssistantEvidencePacket): ConversationAnswer {
  return { turnId: 1, symbol: p.symbol, question: '어제와 오늘은 왜 달라?', currentStatus: '두 거래일의 흐름이에요.', keyAdvice: [], conclusion: { desc: '' },
    assistantEvidence: { ...p, reportedMove: reportedMoveForDisplay(p), otherReportedMove: reportedMoveForDisplay(p, true),
      evidence: p.evidence.map(source => ({ ...source, text: '원문 비공개' })) } };
}
const restore = (answer: ConversationAnswer) => parseHistoryTurn({ id: crypto.randomUUID(), seq: 1, context: 'kr', created_at: previous.at, answer })!.answer;

describe('reported moves on two exchange dates', () => {
  it('retains each independent article with the matching date through a saved reply', () => {
    const live = reply(packet), saved = historyAnswer(live);
    const notes = answerReportedMoves(live);
    expect(notes.map(note => [note.day, note.sourceId, note.url])).toEqual([
      [primary.day, todayNews.id, todayNews.url], [previous.day, priorNews.id, priorNews.url],
    ]);
    expect(answerReportedMoves(restore(saved))).toEqual(notes);
    expect(JSON.stringify(saved)).not.toContain('원문 비공개');
    expect(answerReportedMoves(restore({ ...saved, savedOtherReportedMove: undefined }))).toEqual([notes[0]]);
    expect(answerReportedMoves(restore({ ...saved, savedSources: saved.savedSources!.filter(s => s.url !== priorNews.url) }))).toEqual([notes[0]]);
    expect(answerReportedMoves(restore({ ...saved, pricePreview: { ...saved.pricePreview!, otherWindow: undefined } }))).toEqual([notes[0]]);
    const changed = { ...saved.pricePreview!, otherWindow: { ...saved.pricePreview!.otherWindow!, changePercent: 3 } };
    expect(answerReportedMoves({ ...live, pricePreview: changed })).toEqual([notes[0]]);
    expect(answerReportedMoves(restore({ ...saved, pricePreview: changed }))).toEqual([notes[0]]);
    expect(answerReportedMoves(restore({ ...saved, savedOtherReportedMove: { ...saved.savedOtherReportedMove!, publishedInstant: previous.day + 'T07:00:00Z' } }))).toEqual([notes[0]]);
  });
  it('can attach just the previous session, and never borrows the primary direction or its timing flag', () => {
    expect(answerReportedMoves(reply({ ...packet, evidence: [priorNews] })).map(note => note.day)).toEqual([previous.day]);
    for (const source of [{ ...priorNews, publishedInstant: undefined }, { ...priorNews, publishedInstant: previous.day + 'T06:31:00Z' },
      { ...priorNews, publishedInstant: primary.day + 'T01:15:00Z' }, { ...priorNews, text: todayNews.text },
      { ...priorNews, text: priorNews.text.replace('공장 가동', '최근 5거래일 동안 공장 가동') }, { ...priorNews, scope: 'industry' as const }]) {
      expect(reportedMoveForDisplay({ ...packet, evidence: [source, todayNews] }, true)).toBeUndefined();
    }
    const later = { ...packet, price: previous, otherWindow: { period: '1d' as const, reference: 'latest' as const, price: primary },
      evidence: [{ ...todayNews, timing: 'after-price' as const }] };
    expect(reportedMoveForDisplay(later, true)?.sourceId).toBe(todayNews.id);
    expect(reportedMoveForDisplay({ ...later, evidence: [{ ...todayNews, publishedInstant: primary.day + 'T04:00:01Z' }] }, true)).toBeUndefined();
    expect(reportedMoveForDisplay({ ...packet, otherWindow: { ...packet.otherWindow!, period: '5d' } }, true)).toBeUndefined();
    expect(reportedMoveForDisplay({ ...packet, evidence: [...packet.evidence, { ...todayNews, id: priorNews.id }] }, true)).toBeUndefined();
  });
  it('uses the historical US early close and rejects retrieval times as intraday quotes', () => {
    const early = { ...previous, symbol: 'MSFT', currency: 'USD', day: '2026-11-27' };
    const report = { ...priorNews, publishedAt: early.day, publishedInstant: '2026-11-27T18:00:00Z' };
    expect(articleMatchesPriceTime(report, early, true)).toBe(true);
    expect(articleMatchesPriceTime({ ...report, publishedInstant: '2026-11-27T18:00:01Z' }, early, true)).toBe(false);
    expect(articleMatchesPriceTime(report, { ...early, sessionState: 'intraday' }, true)).toBe(false);
  });
});
