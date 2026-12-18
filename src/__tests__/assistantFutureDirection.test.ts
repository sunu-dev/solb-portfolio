import { describe, expect, it } from 'vitest';
import { parseAssistantQuestion, assistantNeedsMarketEvidence, assistantStatusQuestion, assistantFutureDirectionQuestion, assistantQuestionPrompt } from '@/lib/assistantQuestion';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
import { earningsEvidence } from '@/lib/assistantEvidenceSource';
import { toEarningsReport, type EarningsReport } from '@/lib/earningsEvents';
import { assistantMoneyClaimsMatch, assistantPriceClaimIssue, type AssistantEvidencePacket } from '@/lib/assistantEvidence';

const ask = (text: string, symbol?: string) => resolveAssistantSubject(parseAssistantQuestion({ questionConsent: true, questionText: text, symbol })!).question;

// 2026-12-19 사용자 보고: 삼성전자 대화에서 "마이크론은 오를거 같아?" → 시세·기사·실적 없이 회사 소개만으로 답함.
describe('앞날을 묻는 질문은 지금 가격과 최근 소식으로 답한다', () => {
  it.each([
    ['마이크론은 오를거 같아?', '005930.KS', 'MU'],
    ['마이크론은 오를거 같아?', undefined, 'MU'],
    ['엔비디아 떨어질까?', undefined, 'NVDA'],
    ['테슬라 내릴 것 같아요?', undefined, 'TSLA'],
    ['애플 더 오를까요', undefined, 'AAPL'],
    ['삼성전자 반등할 수 있을까?', undefined, '005930.KS'],
  ])('%s (화면 %s) → %s 가격·기사 확인', (text, context, symbol) => {
    const question = ask(text, context);
    expect(question.symbol).toBe(symbol);
    expect(assistantStatusQuestion(question)).toBe(true);
    expect(assistantNeedsMarketEvidence(question)).toBe(true);
  });

  it.each(['만약 금리가 오르면 어떻게 돼?', '금리가 오르면 왜 채권 가격이 떨어져?', '배당락일에 주가가 떨어지는 이유가 뭐야?'])('가정·원리 질문은 아니다: %s', text => {
    expect(assistantFutureDirectionQuestion(text)).toBe(false);
  });

  it('leads with the latest fact and ends with what to watch, without a disclaimer sentence or filler', () => {
    const question = ask('마이크론은 오를거 같아?', '005930.KS');
    const evidence: AssistantEvidencePacket = { version: 1, symbol: 'MU', period: '1d', checkedAt: '2026-12-18T16:10:00Z', comparisons: [], gaps: [],
      evidence: [earningsEvidence(reports, now, '2026-12-18T16:10:00Z')!] };
    const prompt = assistantQuestionPrompt(question, { evidence });
    // 2026-12-19 사용자: "앞으로 오를지는 누구도 미리 알 수 없어요."로 시작하는 답은 아니다.
    expect(prompt).toContain('첫 문장은 자료에서 가장 중요한 최근 사실');
    expect(prompt).toContain('단서 문장은 쓰지 마세요');
    expect(prompt).toContain('가능성·확률·목표 주가를 말하지 마세요');
    expect(prompt).toContain('위에서 설명한 대로');
    expect(prompt).toContain('자료 E1은 이 회사의 최근 실적 발표 결과예요');
  });
});

const now = Date.parse('2026-12-18T16:10:00Z');
const reports: EarningsReport[] = [
  toEarningsReport({ symbol: 'MU', date: '2027-03-16', hour: '', quarter: 2, year: 2027, epsEstimate: 43.5775, epsActual: null, revenueEstimate: 69686979025, revenueActual: null })!,
  toEarningsReport({ symbol: 'MU', date: '2026-12-17', hour: 'amc', quarter: 1, year: 2027, epsEstimate: 39.3884, epsActual: 39.93, revenueEstimate: 63849053984, revenueActual: 63613000000 })!,
];

describe('실적 발표 근거(E1)', () => {
  it('passes the latest result against the pre-report consensus and the next date', () => {
    const source = earningsEvidence(reports, now, '2026-12-18T16:10:00Z')!;
    expect(source).toMatchObject({ id: 'E1', kind: 'publication', scope: 'company', title: 'MU 최근 실적 발표 결과', publisher: 'Finnhub 실적 일정' });
    expect(source.text).toContain('미국 12월 17일 장 마감 뒤(한국 시간 12월 18일 06:00 이후)에 2027 회계연도 1분기 실적을 발표했음.');
    expect(source.text).toContain('주당순이익 $39.93 · 발표 전 시장 예상($39.39)보다 1.4% 높았음.');
    expect(source.text).toContain('매출 636억 달러 · 발표 전 시장 예상(638억 달러)보다 0.4% 낮았음.');
    expect(source.text).toContain('다음 실적 발표 예정: 미국 3월 16일(정확한 시각 미확인)');
  });

  it('lets an answer quote those numbers through the money and percentage checks', () => {
    const packet: AssistantEvidencePacket = { version: 1, symbol: 'MU', period: '1d', checkedAt: '2026-12-18T16:10:00Z', comparisons: [], gaps: [], evidence: [earningsEvidence(reports, now, '2026-12-18T16:10:00Z')!] };
    const report = { currentStatus: '마이크론은 한국 시간 12월 18일 새벽 실적을 발표했어요. 주당순이익은 39.93달러로 시장 예상보다 1.4% 높았고, 매출은 636억 달러로 예상보다 0.4% 낮았어요.' };
    expect(assistantMoneyClaimsMatch(report, packet)).toBe(true);
    expect(assistantPriceClaimIssue(report, packet)).toBeUndefined();
  });

  it('adds nothing when the last report is old and the next one is far away', () => {
    expect(earningsEvidence(reports.filter(report => report.epsActual !== null), Date.parse('2027-01-10T00:00:00Z'), '2027-01-10T00:00:00Z')).toBeUndefined();
    // 다음 발표가 100일보다 멀면 넘기지 않는다.
    expect(earningsEvidence(reports.filter(report => report.epsActual === null), Date.parse('2026-11-11T00:00:00Z'), '2026-11-11T00:00:00Z')).toBeUndefined();
    expect(earningsEvidence([], now, '2026-12-18T16:10:00Z')).toBeUndefined();
    // 다음 발표가 100일 안이면 일정만 넘긴다(엔비디아처럼 두 달 뒤 발표도 '앞으로 볼 것'이 된다).
    expect(earningsEvidence(reports, Date.parse('2027-01-10T00:00:00Z'), '2027-01-10T00:00:00Z')?.title).toBe('MU 다음 실적 발표 일정');
  });
});
