import { describe, expect, it } from 'vitest';
import { koreaAheadOfEasternHours, newsCheckQuestion, newsCheckResearch, newsEventQuestion } from '@/lib/assistantCompanyResearch';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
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

describe('questions about a recent change (2026-12-07 production miss)', () => {
  it('sends "왜·언제·뭐가 바뀌어" about a rule or event to research, not to the price path', () => {
    for (const text of ['나스닥 거래시간은 왜늘어나는거야?', '코스피 거래시간 언제부터 바뀌어?', '테슬라 로보택시는 언제 시작돼?', '공매도 제도 뭐가 달라지는 거야?'])
      expect(newsEventQuestion(text), text).toBe(true);
    for (const text of ['마이크론 왜 떨어졌어?', '삼성전자 주가 왜 올랐어?', '금리 인하가 시작되면?', '상장폐지가 뭐야?', '거래시간이 늘어나면 좋은 거야?', '나스닥 오늘 얼마나 올랐어?'])
      expect(newsEventQuestion(text), text).toBe(false);
  });

  it('answers the production question from the Micron screen as a US market event', () => {
    const question = resolveAssistantSubject({ unclearTerms: [], market: 'us', period: '1d', symbol: 'MU', text: '나스닥 거래시간은 왜늘어나는거야?' }).question;
    expect(question.symbol).toBeUndefined();
    expect(question.companyResearch).toMatchObject({ topic: 'news', mode: 'event', name: '미국 증시 소식 확인' });
  });

  it('keeps a general concept question without a market or stock out of research', () => {
    expect(newsCheckResearch('제도가 왜 바뀌는 거야?', undefined, undefined)).toBeUndefined();
  });
});

describe('Joobi notices as a source for Korean-investor facts (2026-12-07)', () => {
  it('matches the US daytime-session notice only for US trading-hours questions', async () => {
    const { noticesForQuestion } = await import('@/config/notices');
    for (const text of ['나스닥 거래시간은 왜 늘어나는 거야?', '미국 주식 주간거래 몇 시부터야?', '나스닥은 23시간 거래가 된다고 하던데?'])
      expect(noticesForQuestion(text).map(notice => notice.id), text).toEqual(['2026-12-07-us-23-hour-trading']);
    for (const text of ['코스피 거래시간이 늘어난대?', '나스닥 오늘 왜 떨어졌어?', '미국 금리 언제 내려?'])
      expect(noticesForQuestion(text), text).toEqual([]);
  });
});

describe('ET to Korean time table for answers', () => {
  it('lists exchange hours already converted, winter and summer', async () => {
    const { easternToKoreanTable } = await import('@/lib/assistantCompanyResearch');
    expect(easternToKoreanTable(14)).toContain('ET 오후 9시 = 한국 다음 날 오전 11시');
    expect(easternToKoreanTable(14)).toContain('ET 오후 8시 = 한국 다음 날 오전 10시');
    expect(easternToKoreanTable(13)).toContain('ET 오후 9시 = 한국 다음 날 오전 10시');
  });
});

describe('basic words are not underlined in prose (2026-12-07)', () => {
  it('does not link 주식 but keeps other terms and longer phrases', async () => {
    const { financialTermMatches } = await import('@/lib/financialTerms');
    const ids = (text: string) => financialTermMatches(text).map(match => match.id);
    expect(ids('미국 주식을 사고팔 수 있어요.')).not.toContain('stock');
    expect(ids('주식분할을 하면 주식 수가 늘어요.')).toContain('stock-split');
    expect(ids('환율이 오르면 주식 평가액이 달라져요.')).toContain('fx');
  });
});
