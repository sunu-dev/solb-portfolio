import { describe, expect, it } from 'vitest';
import { koreaAheadOfEasternHours, newsCheckQuestion, newsCheckResearch } from '@/lib/assistantCompanyResearch';
import { needsArticleSupplement } from '@/lib/assistantArticleSources';
import type { AssistantEvidence, AssistantEvidencePacket } from '@/lib/assistantEvidence';

/** Heard-news checks (2026-12-07): "나스닥은 23시간 거래가 된다고 하던데?" */
describe('heard-news check', () => {
  it('recognises hearsay endings and leaves price reasons and definitions alone', () => {
    for (const text of ['나스닥은 23시간 거래가 된다고 하던데?', '코스피 거래시간이 늘어난대?', '테슬라가 로보택시를 출시한다던데 사실이야?', '금투세 폐지됐다던데?', '공매도 재개된다는데 진짜야?'])
      expect(newsCheckQuestion(text), text).toBe(true);
    for (const text of ['마이크론은 왜 떨어졌대?', 'PER이 뭐라던데?', '찬성이야 반대?', '앱이 다운됐어', 'ETF가 뭐예요?'])
      expect(newsCheckQuestion(text), text).toBe(false);
  });

  it('never lists a domain the web tools refuse, so one blocked site cannot fail every search (400)', () => {
    for (const market of ['us', 'kr', undefined] as const) {
      const research = newsCheckResearch('나스닥은 23시간 거래가 된다고 하던데?', undefined, market)!;
      expect(research.domains).not.toContain('reuters.com');
      expect(new Set(research.domains).size).toBe(research.domains.length);
    }
  });

  it('keeps searching for a dated report when only an undated official explainer was found', () => {
    const packet = { version: 1, symbol: 'GENERAL', period: '1m', checkedAt: '2026-12-07T07:00:00Z', comparisons: [], evidence: [], gaps: [],
      companyResearch: newsCheckResearch('나스닥은 23시간 거래가 된다고 하던데?', undefined, 'us') } as AssistantEvidencePacket;
    const source = (kind: AssistantEvidence['kind']) => ({ id: 'A1', kind, scope: 'company', title: 't', text: 'x', url: 'https://www.nasdaq.com/a', publisher: 'Nasdaq', publishedAt: '', checkedAt: '' }) as AssistantEvidence;
    expect(needsArticleSupplement(packet, [source('reference')])).toBe(true);
    expect(needsArticleSupplement(packet, [source('reference'), source('publication')])).toBe(false);
  });

  it('gives the Korea–US Eastern gap for winter and summer', () => {
    expect(koreaAheadOfEasternHours(Date.parse('2026-12-07T05:00:00Z'))).toBe(14);
    expect(koreaAheadOfEasternHours(Date.parse('2026-07-07T05:00:00Z'))).toBe(13);
  });
});
