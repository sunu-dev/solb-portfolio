import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ market: vi.fn(), companies: vi.fn(), policies: vi.fn() }));
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: state.market }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: state.companies }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: state.policies }));
import PriceStrip from '@/components/learning/JoobiPriceStrip';
import { assistantArticleWindow } from '@/lib/assistantArticleSources';
import { parseAssistantPrice } from '@/lib/assistantEvidence';
import { collectAssistantQuestionEvidence } from '@/lib/assistantEvidenceSource';
import { assistantPeriodChoices, assistantUnsupportedPeriodReply, mentionedPricePeriod, priceComparisonWindow, questionPriceWindows } from '@/lib/assistantPeriod';
import { assistantQuestionPrompt, assistantStatusQuestion, parseAssistantQuestion } from '@/lib/assistantQuestion';
import { assistantCalendarWindow, assistantSessionSelection } from '@/lib/assistantSession';
import { resolveAssistantSubject } from '@/lib/assistantSubject';
import { parseJoobiPricePreview, pricePreviewFromEvidence } from '@/lib/joobiProgress';

// 2026-12-02 (수) 10:00 KST. 지난주 = 11월 23일(월)~29일(일), 지난달 = 11월.
const NOW = Date.parse('2026-12-02T01:00:00Z');
const base = { unclearTerms: [], market: 'kr' as const, period: '1d' as const };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('period words the price data can serve', () => {
  it.each([
    ['삼성전자 지난주에 왜 떨어졌어?', 'lastWeek'], ['지난 주 삼성전자 어땠어?', 'lastWeek'],
    ['저번주 마이크론 왜 올랐어?', 'lastWeek'], ['저번 주 삼성전자 왜 내렸어?', 'lastWeek'],
    ['지난주 가격이 어땠어?', 'lastWeek'],
    ['지난달 삼성전자 왜 올랐어?', 'lastMonth'], ['저번 달 삼성전자 왜 떨어졌어?', 'lastMonth'], ['지난 달 왜 빠졌어?', 'lastMonth'],
  ])('reads "%s" as the calendar window %s, not the latest session', (text, reference) => {
    const period = reference === 'lastWeek' ? '5d' : '1m';
    expect(questionPriceWindows(text, NOW)).toMatchObject({ primary: { period, reference }, other: undefined, unsupported: undefined });
    expect(assistantUnsupportedPeriodReply(text, NOW)).toBeNull();
    expect(resolveAssistantSubject({ ...base, text }).question).toMatchObject({ period, sessionReference: reference });
  });

  it.each([
    ['한 달 동안 삼성전자 왜 올랐어?'], ['지난 한 달 삼성전자 왜 올랐어?'], ['최근 한 달 삼성전자 왜 올랐어?'], ['한 달 전보다 얼마나 올랐어?'], ['지난달보다 얼마나 올랐어?'],
  ])('reads "%s" as the most recent 20 sessions', text => {
    expect(questionPriceWindows(text, NOW).primary).toMatchObject({ period: '1m', reference: 'latest' });
    expect(assistantUnsupportedPeriodReply(text, NOW)).toBeNull();
  });

  it('keeps the existing day and rolling-window readings', () => {
    expect(questionPriceWindows('어제 올랐는데 오늘 왜 내려?', NOW)).toMatchObject({ primary: { period: '1d', reference: 'latest' }, other: { period: '1d', reference: 'previous' } });
    expect(questionPriceWindows('전일 종가 대비 얼마나 올랐어?', NOW)).toMatchObject({ primary: undefined, unsupported: undefined });
    expect(questionPriceWindows('최근 5거래일은 떨어졌는데 오늘은 왜 올라?', NOW)).toMatchObject({ primary: { period: '1d', reference: 'latest' }, other: { period: '5d' } });
    expect(questionPriceWindows('지난 한 주 동안 왜 올랐어?', NOW).primary).toMatchObject({ period: '5d', reference: 'latest' });
    expect(questionPriceWindows('며칠째 떨어지는데 왜 그래?', NOW).primary).toMatchObject({ period: '5d', reference: 'latest' });
    expect(mentionedPricePeriod('그럼 한 달도 그래?')).toBe('1m');
    expect(mentionedPricePeriod('11월 5일에는 왜 떨어졌어?')).toBeUndefined();
    expect(mentionedPricePeriod('한 주 가격이 얼마야?')).toBeUndefined();
    expect(priceComparisonWindow('그럼 지난주는?')).toBe('5d');
    expect(priceComparisonWindow('지난달은 어땠어?')).toBe('1m');
  });

  it('never pairs a calendar window with a single day, so the other day cannot overrule the question', () => {
    expect(questionPriceWindows('지난주엔 떨어졌는데 오늘은 왜 올라?', NOW)).toMatchObject({ primary: { period: '1d', reference: 'latest' }, other: undefined });
    expect(questionPriceWindows('지난주에 왜 떨어졌어? 오늘은 올랐던데', NOW)).toMatchObject({ primary: { reference: 'lastWeek' }, other: undefined });
  });

  it('does not read a purchase date, a business figure, a bond tenor or "past prices" as a price window', () => {
    for (const text of ['지난주에 샀는데 왜 떨어져?', '작년에 산 주식이 왜 떨어졌어?', '올해 실적 때문에 올랐어?', '지난해 같은 기간보다 매출이 늘어서 올랐어?',
      '10년물 금리 때문에 왜 떨어졌어?', '5년 만기 국채 때문에 왜 떨어졌어?', '지난 주가 흐름 알려줘', '52주 최고가 대비 얼마나 떨어졌어?', '삼성전자 2주 샀는데 왜 떨어져?',
      '강세 달러 때문에 왜 떨어져?', '그제야 알았는데 왜 떨어졌어?', '1/2로 떨어졌어 왜?']) {
      const windows = questionPriceWindows(text, NOW);
      expect(windows.unsupported, text).toBeUndefined();
      expect(windows.primary?.reference ?? 'latest', text).not.toBe('lastWeek');
    }
  });

  it('keeps forward-looking questions on their existing route', () => {
    for (const text of ['내년에 오를까?', '다음 주 금요일에 오를까?', '다음 주 월요일에 왜 휴장이야?', '올해 반도체 전망은 어때?', '3개월 뒤에는 어떻게 될까?']) {
      expect(questionPriceWindows(text, NOW).unsupported, text).toBeUndefined();
    }
  });

  it('carries last week through a follow-up and lets an explicit new day replace it', () => {
    const asked = resolveAssistantSubject({ ...base, text: '삼성전자 지난주에 왜 떨어졌어?' }).question;
    expect(asked).toMatchObject({ symbol: '005930.KS', period: '5d', sessionReference: 'lastWeek' });
    const history = [{ question: '삼성전자 지난주에 왜 떨어졌어?', answer: '지난 설명', symbol: '005930.KS', market: 'kr' as const, period: '5d' as const, sessionReference: 'lastWeek' as const }];
    expect(resolveAssistantSubject({ ...base, text: '그럼 왜 그렇게 된 거야?', history }).question).toMatchObject({ symbol: '005930.KS', period: '5d', sessionReference: 'lastWeek' });
    expect(resolveAssistantSubject({ ...base, text: '그럼 코스피는?', history }).question).toMatchObject({ symbol: undefined, market: 'kr', period: '5d', sessionReference: 'lastWeek' });
    // A restored turn may have lost its reference; the question words still decide it.
    expect(resolveAssistantSubject({ ...base, text: '그게 회사에 어떤 의미야?', history: [{ ...history[0], sessionReference: undefined }] }).question.sessionReference).toBe('lastWeek');
    expect(resolveAssistantSubject({ ...base, text: '오늘은 어때?', history }).question).toMatchObject({ period: '1d', sessionReference: 'latest' });
    expect(resolveAssistantSubject({ ...base, text: '그럼 지난달은?', history }).question).toMatchObject({ period: '1m', sessionReference: 'lastMonth' });
  });

  it('accepts the calendar reference in conversation history and asks for the week with a status question', () => {
    const body = { questionConsent: true, questionText: '그럼 코스피는?', symbol: '005930.KS', historySymbol: '005930.KS',
      questionHistory: [{ question: '삼성전자 지난주에 왜 떨어졌어?', answer: '지난 설명', symbol: '005930.KS', period: '5d', sessionReference: 'lastWeek' }] };
    expect(parseAssistantQuestion(body)?.history?.[0].sessionReference).toBe('lastWeek');
    expect(parseAssistantQuestion({ ...body, questionHistory: [{ ...body.questionHistory[0], sessionReference: 'someday' }] })).toBeNull();
    expect(assistantStatusQuestion({ ...base, symbol: '005930.KS', text: '지난 주 삼성전자 어땠어?' })).toBe(true);
  });
});

describe('calendar windows', () => {
  it.each([
    ['2026-12-02T01:00:00Z', '2026-11-23', '2026-11-29', '2026-11-01', '2026-11-30'], // Wednesday
    ['2026-11-29T14:00:00Z', '2026-11-16', '2026-11-22', '2026-10-01', '2026-10-31'], // Sunday 23:00 KST
    ['2026-11-29T15:30:00Z', '2026-11-23', '2026-11-29', '2026-10-01', '2026-10-31'], // Monday 00:30 KST
    ['2027-01-04T01:00:00Z', '2026-12-28', '2027-01-03', '2026-12-01', '2026-12-31'], // across the year
    ['2027-03-01T01:00:00Z', '2027-02-22', '2027-02-28', '2027-02-01', '2027-02-28'],
  ])('uses the Korean calendar at %s', (at, weekFrom, weekTo, monthFrom, monthTo) => {
    expect(assistantCalendarWindow('lastWeek', Date.parse(at))).toEqual({ fromDay: weekFrom, throughDay: weekTo });
    expect(assistantCalendarWindow('lastMonth', Date.parse(at))).toEqual({ fromDay: monthFrom, throughDay: monthTo });
    expect(assistantSessionSelection('MU', 'lastWeek', Date.parse(at))).toMatchObject({ reference: 'lastWeek', fromDay: weekFrom, throughDay: weekTo });
  });

  const chart = (days: string[], closes: number[], zone = 'Asia/Seoul', at = NOW) => ({ chart: { result: [{
    meta: { regularMarketTime: at / 1000, currency: zone === 'Asia/Seoul' ? 'KRW' : 'USD', exchangeTimezoneName: zone },
    timestamp: days.map(day => Date.parse(`${day}T${zone === 'Asia/Seoul' ? '00:00' : '14:30'}:00Z`) / 1000), indicators: { quote: [{ close: closes }] },
  }] } });

  it('compares the last close before the window with the last close inside it, even when that week ends more than seven days ago', () => {
    const days = ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02'];
    const input = chart(days, [181000, 183100, 185000, 190000, 171190, 175000, 179100, 178000, 179400, 180000]);
    expect(parseAssistantPrice('005930.KS', '삼성전자', input, '5d', NOW, '2026-11-29', '2026-11-23'))
      .toMatchObject({ baselineDay: '2026-11-20', day: '2026-11-27', price: 179100, changePercent: -2.18, sessionState: 'closed', timeBasis: 'retrieval' });
    // Ten days later the same week is still answerable while the feed is current.
    const later = Date.parse('2026-12-07T13:00:00Z');
    expect(parseAssistantPrice('005930.KS', '삼성전자', chart([...days, '2026-12-03', '2026-12-04', '2026-12-07'], [181000, 183100, 185000, 190000, 171190, 175000, 179100, 178000, 179400, 180000, 1, 1, 1].map(v => v === 1 ? 180000 : v), 'Asia/Seoul', later), '5d', later, '2026-11-29', '2026-11-23')?.day).toBe('2026-11-27');
    // A stale feed, a week without sessions or an inverted window is never stretched.
    expect(parseAssistantPrice('005930.KS', '삼성전자', chart(days, days.map(() => 100), 'Asia/Seoul', NOW - 9 * 86400_000), '5d', NOW, '2026-11-29', '2026-11-23')).toBeNull();
    expect(parseAssistantPrice('005930.KS', '삼성전자', chart(['2026-11-20', '2026-11-30', '2026-12-01', '2026-12-02'], [1, 1, 1, 1]), '5d', NOW, '2026-11-29', '2026-11-23')).toBeNull();
    expect(parseAssistantPrice('005930.KS', '삼성전자', input, '5d', NOW, '2026-11-23', '2026-11-29')).toBeNull();
    expect(parseAssistantPrice('005930.KS', '삼성전자', input, '5d', NOW, undefined, '2026-11-23')).toBeNull();
  });

  it('counts only the US sessions that actually traded in the Korean week (Thanksgiving closed)', () => {
    const days = ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01'];
    const input = chart(days, [100, 100, 101, 102, 103, 110, 108, 109], 'America/New_York', Date.parse('2026-12-01T21:00:00Z'));
    expect(parseAssistantPrice('MU', '마이크론', input, '5d', NOW, '2026-11-29', '2026-11-23')).toMatchObject({ baselineDay: '2026-11-20', day: '2026-11-27', changePercent: 10, sessionState: 'closed' });
  });
});

describe('dates and spans the price data cannot serve', () => {
  it.each([
    ['3개월 동안 마이크론 어땠어?', '3개월 전체 흐름을 한 번에 보는 건 아직 못 해요.', ['최근 한 달 동안 마이크론 어땠어?']],
    ['올해 삼성전자 얼마나 올랐어?', '올해 전체 흐름을 한 번에 보는 건 아직 못 해요.', ['최근 한 달 동안 삼성전자 얼마나 올랐어?']],
    ['그저께 삼성전자 왜 떨어졌어?', '그저께 하루만 따로 떼어 보는 건 아직 못 해요.', ['최근 5거래일 동안 삼성전자 왜 떨어졌어?', '어제 삼성전자 왜 떨어졌어?']],
    ['이틀 전에 왜 떨어졌어?', '이틀 전 하루만 따로 떼어 보는 건 아직 못 해요.', ['최근 5거래일 동안 왜 떨어졌어?', '어제 왜 떨어졌어?']],
    ['지난 금요일에 왜 떨어졌어?', '지난 금요일 하루만 따로 떼어 보는 건 아직 못 해요.', ['지난주에 왜 떨어졌어?', '최근 5거래일 동안 왜 떨어졌어?']],
    ['지난주 금요일에 왜 떨어졌어?', '지난주 금요일 하루만 따로 떼어 보는 건 아직 못 해요.', ['지난주에 왜 떨어졌어?', '최근 5거래일 동안 왜 떨어졌어?']],
    ['11월 27일에 삼성전자 왜 떨어졌어?', '11월 27일 하루만 따로 떼어 보는 건 아직 못 해요.', ['지난주에 삼성전자 왜 떨어졌어?', '최근 5거래일 동안 삼성전자 왜 떨어졌어?']],
    ['11/27 삼성전자 왜 빠졌어?', '11월 27일 하루만 따로 떼어 보는 건 아직 못 해요.', ['지난주에 삼성전자 왜 빠졌어?', '최근 5거래일 동안 삼성전자 왜 빠졌어?']],
    ['2주 동안 왜 이렇게 빠졌어?', '2주 전체 흐름을 한 번에 보는 건 아직 못 해요.', ['최근 5거래일 동안 왜 이렇게 빠졌어?', '최근 한 달 동안 왜 이렇게 빠졌어?']],
    ['3일 전보다 얼마나 올랐어?', '3일 전 하루만 따로 떼어 보는 건 아직 못 해요.', ['지난주보다 얼마나 올랐어?', '일주일 전보다 얼마나 올랐어?']],
    ['이번 달 들어 왜 이렇게 떨어져?', '이번 달 전체 흐름을 한 번에 보는 건 아직 못 해요.', ['최근 한 달 동안 왜 이렇게 떨어져?', '최근 5거래일 동안 왜 이렇게 떨어져?']],
  ])('replies on screen to "%s"', (text, opening, followUps) => {
    const reply = assistantUnsupportedPeriodReply(text, NOW)!;
    expect(reply.reply).toBe(`${opening}\n\n주비는 오늘, 어제, 최근 5거래일, 지난주, 최근 한 달의 주가 움직임을 설명할 수 있어요. 아래에서 가까운 기간을 골라 이어서 물어보세요.`);
    expect(reply.followUps).toEqual(followUps);
    // Every offered question is one the server answers exactly.
    for (const next of reply.followUps) {
      expect(assistantUnsupportedPeriodReply(next, NOW), next).toBeNull();
      expect(questionPriceWindows(next, NOW).primary, next).toBeDefined();
    }
  });

  it('does not offer a day the question already names, and dates map to the nearest supported period', () => {
    expect(assistantUnsupportedPeriodReply('어제랑 그저께 왜 떨어졌어?', NOW)?.followUps).toEqual(['어제랑 최근 5거래일 동안 왜 떨어졌어?']);
    const day = (text: string) => questionPriceWindows(text, NOW).unsupported!;
    expect(assistantPeriodChoices(day('12월 1일에 왜 올랐어?'), NOW)).toEqual(['yesterday', '5d']);
    expect(assistantPeriodChoices(day('12월 2일에 왜 올랐어?'), NOW)).toEqual(['today']);
    expect(assistantPeriodChoices(day('11월 10일에 왜 올랐어?'), NOW)).toEqual(['1m']);
    expect(day('2026-11-27 왜 떨어졌어?')).toMatchObject({ label: '2026년 11월 27일', day: '2026-11-27' });
    expect(day('1일에 왜 올랐어?')).toMatchObject({ label: '12월 1일', day: '2026-12-01' });
    // A day still ahead this month, a near-future date or today's weekday is never rolled back to a guessed past day:
    // the question goes to the server with the words noted for the answer.
    for (const [text, label] of [['27일에 왜 떨어졌어?', '27일'], ['12월 25일에 왜 떨어졌어?', '12월 25일'], ['수요일에 왜 떨어졌어?', '수요일']]) {
      expect(assistantUnsupportedPeriodReply(text, NOW), text).toBeNull();
      expect(questionPriceWindows(text, NOW)).toMatchObject({ primary: undefined, unsupported: undefined, mentions: [label] });
    }
    expect(questionPriceWindows('12월 28일에 왜 떨어졌어?', Date.parse('2027-01-04T01:00:00Z')).unsupported).toMatchObject({ day: '2026-12-28' });
    expect(questionPriceWindows('지난 금요일에 왜 떨어졌어?', Date.parse('2026-11-28T03:00:00Z')).unsupported).toMatchObject({ day: '2026-11-27', daysAgo: 1 });
  });

  it('never collects another day\'s price for an unsupported question that reaches the server', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const { question } = resolveAssistantSubject({ ...base, text: '그저께 삼성전자 왜 떨어졌어?' });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet).toMatchObject({ sessionUnavailable: true, evidence: [], comparisons: [] });
    expect(packet.price).toBeUndefined();
    expect(packet.gaps[0]).toContain('그저께');
    expect(assistantArticleWindow(packet)).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('purchase dates, business figures and future events still go to the server as before (review regressions)', () => {
  const NOON = Date.parse('2026-12-02T03:00:00Z'); // 12:00 KST, Wednesday
  it.each([
    // A time word dating the purchase.
    '3개월 전에 샀는데 왜 떨어졌어?', '두 달 전에 샀는데 왜 계속 빠져?', '1년 전에 샀는데 왜 이래?', '작년 12월에 샀는데 왜 떨어졌어?',
    '작년에 1000원에 샀는데 왜 떨어졌어?', '올해 초에 샀는데 왜 떨어졌어?', '3개월 동안 떨어져서 샀는데 왜 또 떨어져?',
    // Earnings, macro and product names.
    '작년 4분기 실적 왜 나빴어?', '올해 상반기 매출 왜 줄었어?', '작년 대비 올해 매출이 왜 줄었어?', '올해 FOMC에서 금리 내렸는데 왜 떨어졌어?',
    '6개월 보호예수 해제 때문에 떨어졌어?', '3개월 만기 국채 금리 왜 올랐어?', '3개월물 금리 왜 올랐어?', '12개월 선행 PER 왜 올랐어?',
    '6개월 만에 최고가 왜 올랐어?', '1년 최고가 대비 얼마나 빠졌어?', '2년 연속 적자인데 왜 올랐어?', '지난달 매출이 왜 줄었어?',
    // Future events and fractions.
    '25일에 실적 발표하는데 왜 올랐어?', '수요일에 실적 발표하는데 왜 올랐어?', '1/2 토막 났는데 왜 그래?',
  ])('sends "%s" with the default latest-session period', text => {
    expect(assistantUnsupportedPeriodReply(text, NOON)).toBeNull();
    expect(questionPriceWindows(text, NOON)).toMatchObject({ primary: undefined, other: undefined, unsupported: undefined });
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOON);
    expect(resolveAssistantSubject({ ...base, symbol: '005930.KS', text }).question).toMatchObject({ period: '1d', sessionReference: 'latest' });
  });

  it('keeps a price window that a business word only accompanies', () => {
    expect(questionPriceWindows('지난주 실적 발표 후 왜 떨어졌어?', NOON).primary).toMatchObject({ period: '5d', reference: 'lastWeek' });
    expect(questionPriceWindows('3개월 동안 왜 이렇게 떨어졌어?', NOON).unsupported).toMatchObject({ label: '3개월' });
  });

  it('collects the latest-session price for a purchase question on the server', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOON + 10 * 60_000);
    const at = NOON + 10 * 60_000;
    state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] }); state.market.mockResolvedValue({ events: [] });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google') ? new Response('<rss><channel></channel></rss>') : Response.json({ chart: { result: [{
      meta: { regularMarketTime: at / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02'].map(day => Date.parse(`${day}T00:00:00Z`) / 1000), indicators: { quote: [{ close: [100, 101, 102, 99] }] } }] } })));
    const { question } = resolveAssistantSubject({ ...base, symbol: '005930.KS', text: '3개월 전에 샀는데 왜 떨어졌어?' });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet.sessionUnavailable).toBeUndefined();
    expect(packet.session).toBeUndefined();
    expect(packet.price).toMatchObject({ day: '2026-12-02', baselineDay: '2026-12-01' });
  });
});

describe('삼성전자 지난주에 왜 떨어졌어? (real answer replay, no model)', () => {
  const krDays = ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02'];
  const series: Record<string, number[]> = {
    '005930.KS': [180000, 181000, 183100, 185000, 190000, 171190, 175000, 179100, 178000, 179400, 180000],
    '^KS11': [3900, 3910, 3920, 3950, 3990, 3700, 3760, 3800, 3790, 3820, 3830],
  };
  const rss = `<rss><channel>
    <item><title>삼성전자, 코스피 사이드카 속 급락 - 시험일보</title><link>https://example.com/samsung-1125</link><pubDate>Wed, 25 Nov 2026 07:00:00 GMT</pubDate><source>시험일보</source></item>
    <item><title>삼성전자 노조 소식 - 시험일보</title><link>https://example.com/samsung-1201</link><pubDate>Tue, 01 Dec 2026 07:00:00 GMT</pubDate><source>시험일보</source></item>
  </channel></rss>`;

  it('answers for the week of 11월 23일~29일 instead of 12월 1일, keeping news and the price card on those dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] });
    state.market.mockResolvedValue({ servedAt: new Date(NOW).toISOString(), runs: [], events: [{ kind: 'market-news', market: 'kr', sectors: [], sources: [
      { title: '코스피 급락에 사이드카 발동', label: '시험일보', at: '2026-11-25T02:00:00Z', url: 'https://example.com/kospi-1125' },
      { title: '코스피 12월 첫 거래일 반등', label: '시험일보', at: '2026-12-01T07:00:00Z', url: 'https://example.com/kospi-1201' },
    ] }] });
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('news.google')) return new Response(rss);
      const symbol = decodeURIComponent(url.match(/chart\/([^?]+)/)![1]);
      return Response.json({ chart: { result: [{ meta: { regularMarketTime: NOW / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
        timestamp: krDays.map(day => Date.parse(`${day}T00:00:00Z`) / 1000), indicators: { quote: [{ close: series[symbol] }] } }] } });
    });
    vi.stubGlobal('fetch', fetcher);
    const text = '삼성전자 지난주에 왜 떨어졌어?';
    expect(assistantUnsupportedPeriodReply(text)).toBeNull();
    const { question } = resolveAssistantSubject({ ...base, text });
    expect(question).toMatchObject({ symbol: '005930.KS', period: '5d', sessionReference: 'lastWeek' });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet.session).toMatchObject({ reference: 'lastWeek', fromDay: '2026-11-23', throughDay: '2026-11-29' });
    expect(packet.price).toMatchObject({ day: '2026-11-27', baselineDay: '2026-11-20', changePercent: -2.18, sessionState: 'closed' });
    expect(packet.comparisons).toMatchObject([{ symbol: '^KS11', day: '2026-11-27', baselineDay: '2026-11-20' }]);
    expect(packet.otherWindow).toBeUndefined();
    const urls = packet.evidence.map(source => source.url);
    expect(urls).toEqual(expect.arrayContaining(['https://example.com/samsung-1125', 'https://example.com/kospi-1125']));
    expect(urls.some(url => /1201/.test(url))).toBe(false);
    expect(fetcher.mock.calls.find(([url]) => url.includes('news.google'))?.[0]).toMatch(/when%3A1[0-9]d/);
    expect(assistantArticleWindow(packet)).toMatchObject({ from: '2026-11-20', to: '2026-11-27', basis: 'price' });

    const prompt = assistantQuestionPrompt(question, { evidence: packet });
    expect(prompt).toContain('사용자는 지난주(2026-11-23~2026-11-29)의 움직임을 물었어요.');
    expect(prompt).toContain('price는 2026-11-20 종가와 2026-11-27 종가를 비교한 값이에요.');
    expect(prompt).toContain('이 기간 밖 날짜의 등락으로 사용자가 말한 오름·내림을 반박하지 마세요.');

    const preview = pricePreviewFromEvidence(packet)!;
    expect(preview).toMatchObject({ calendar: 'lastWeek', period: '5d', day: '2026-11-27', baselineDay: '2026-11-20' });
    expect(parseJoobiPricePreview(preview)).toEqual(preview);
    const card = renderToStaticMarkup(<PriceStrip preview={parseJoobiPricePreview(preview)!} />);
    expect(card).toContain('<dt>지난주</dt>');
    expect(card).toContain('11월 27일 마감');
    expect(card).toContain('11월 20일 종가 대비');
    expect(card).not.toContain('최근 5거래일');
    expect(card).not.toContain('12월 1일');
  });

  it('says the week could not be priced instead of substituting another day', async () => {
    // Past the one-minute evidence cache of the replay above.
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW + 5 * 60_000);
    state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] }); state.market.mockResolvedValue({ events: [] });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google') ? new Response('<rss><channel></channel></rss>') : Response.json({ chart: { result: [{
      meta: { regularMarketTime: (NOW + 5 * 60_000) / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-11-20', '2026-11-30', '2026-12-01', '2026-12-02'].map(day => Date.parse(`${day}T00:00:00Z`) / 1000), indicators: { quote: [{ close: [100, 101, 102, 103] }] } }] } })));
    const { question } = resolveAssistantSubject({ ...base, text: '삼성전자 저번 주 왜 떨어졌어?' });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet.price).toBeUndefined();
    expect(packet.gaps).toContain('지난주 거래일의 가격을 확인하지 못했어요. 다른 날짜의 가격으로 대신하지 않았어요.');
    expect(assistantArticleWindow(packet)).toMatchObject({ from: '2026-11-22', to: '2026-11-29', basis: 'calendar' });
    expect(assistantQuestionPrompt(question, { evidence: packet })).toContain('그 기간의 가격은 확인하지 못했어요. 다른 날짜의 가격으로 대신 답하지 말고');
  });

  it('uses the whole previous month for 지난달', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] }); state.market.mockResolvedValue({ events: [] });
    const days: string[] = [];
    for (let at = Date.parse('2026-10-26T00:00:00Z'); at <= Date.parse('2026-12-02T00:00:00Z'); at += 86400_000) {
      if (![0, 6].includes(new Date(at).getUTCDay())) days.push(new Date(at).toISOString().slice(0, 10));
    }
    const closes = days.map(day => day < '2026-11-01' ? 100 : day <= '2026-11-30' ? 120 : 90);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google') ? new Response('<rss><channel></channel></rss>') : Response.json({ chart: { result: [{
      meta: { regularMarketTime: NOW / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: days.map(day => Date.parse(`${day}T00:00:00Z`) / 1000), indicators: { quote: [{ close: closes }] } }] } })));
    const { question } = resolveAssistantSubject({ ...base, text: '지난달 삼성전자 왜 올랐어?' });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet.price).toMatchObject({ baselineDay: '2026-10-30', day: '2026-11-30', changePercent: 20 });
    const preview = pricePreviewFromEvidence(packet)!;
    expect(renderToStaticMarkup(<PriceStrip preview={preview} />)).toContain('<dt>지난달</dt>');
  });
});

describe('precision-first routing: answer on screen only when the time words frame the asked move', () => {
  const NOON = Date.parse('2026-12-02T03:00:00Z'); // 12:00 KST, Wednesday
  const routed = (text: string, now = NOON) => ({ local: !!assistantUnsupportedPeriodReply(text, now), ...questionPriceWindows(text, now) });
  const resolved = (text: string) => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOON);
    return resolveAssistantSubject({ ...base, symbol: '005930.KS', text }).question;
  };

  it.each([
    ['삼성전자 3개월 동안 왜 떨어졌어?', '3개월 전체 흐름을'], ['올해 주가 왜 이렇게 빠졌어?', '올해 전체 흐름을'], ['그저께 왜 올랐어?', '그저께 하루만'],
    ['11월 27일에 왜 떨어졌어?', '11월 27일 하루만'], ['1년 수익률이 왜 이래?', '1년 전체 흐름을'], ['9월에 왜 떨어졌어?', '9월 전체 흐름을'],
  ])('answers "%s" on screen', (text, opening) => {
    expect(routed(text).local).toBe(true);
    expect(assistantUnsupportedPeriodReply(text, NOON)!.reply).toContain(opening);
  });

  it.each([
    ['산 지 3개월 됐는데 왜 계속 떨어져?', '3개월'], ['매수한 지 3개월 됐는데 왜 떨어졌어?', '3개월'], ['3개월째 보유 중인데 왜 계속 떨어져?', '3개월'],
    ['1년째 물려 있는데 왜 안 올라?', '1년'], ['3개월 전에 물렸는데 왜 안 올라?', '3개월 전'], ['작년 말부터 들고 있는데 왜 이렇게 떨어졌어?', '작년'],
    ['작년에 투자 시작했는데 왜 계속 떨어져?', '작년'], ['6개월 동안 들고 있었는데 왜 떨어졌어?', '6개월'],
    ['3개월 전에 샀는데 왜 떨어졌어?', '3개월 전'], ['두 달 전에 샀는데 왜 계속 빠져?', '두 달 전'], ['1년 전에 샀는데 왜 이래?', '1년 전'],
    ['작년 12월에 샀는데 왜 떨어졌어?', '작년'], ['작년에 1000원에 샀는데 왜 떨어졌어?', '작년'], ['올해 초에 샀는데 왜 떨어졌어?', '올해'],
  ])('sends the holding question "%s" with the default window and notes "%s"', (text, mention) => {
    expect(routed(text)).toMatchObject({ local: false, primary: undefined, unsupported: undefined });
    expect(routed(text).mentions).toContain(mention);
    expect(resolved(text)).toMatchObject({ period: '1d', sessionReference: 'latest' });
  });

  it.each([
    ['지난주에 외국인이 많이 샀는데 왜 떨어졌어?', '5d', 'lastWeek'], ['지난주에 기관이 매수했는데 왜 떨어졌어?', '5d', 'lastWeek'],
    ['지난달 자사주 매입 발표했는데 왜 떨어졌어?', '1m', 'lastMonth'], ['11월에 왜 떨어졌어?', '1m', 'lastMonth'],
    ['지난주부터 왜 계속 떨어져?', '5d', 'latest'], ['지난달부터 계속 떨어지는데 왜 그래?', '1m', 'latest'], ['월요일부터 계속 떨어지는데 왜?', '5d', 'latest'],
    ['3일 연속 떨어졌는데 왜 그래?', '5d', 'latest'], ['이틀 연속 떨어졌는데 왜?', '5d', 'latest'],
  ])('keeps "%s" on the %s/%s window', (text, period, reference) => {
    expect(routed(text)).toMatchObject({ local: false, primary: { period, reference }, unsupported: undefined, mentions: [] });
    expect(resolved(text)).toMatchObject({ period, sessionReference: reference });
  });

  it('reads the month before the current one as 지난달 across the new year', () => {
    expect(routed('12월에 왜 떨어졌어?', Date.parse('2027-01-05T03:00:00Z')).primary).toMatchObject({ period: '1m', reference: 'lastMonth' });
    expect(routed('12월에 왜 이렇게 떨어져?').local).toBe(true);
  });

  it.each([
    ['15일에 FOMC 있는데 왜 떨어졌어?', '15일'], ['12월 10일에 FOMC 있는데 왜 떨어져?', '12월 10일'], ['15일에 배당락인데 왜 떨어졌어?', '15일'],
    ['25일에 실적 공개하는데 왜 올랐어?', '25일'], ['1월 15일에 실적 발표인데 왜 올랐어?', '1월 15일'], ['1월 8일에 CES 하는데 왜 올라?', '1월 8일'],
    ['올해 최고가 대비 얼마나 떨어졌어?', '올해'], ['작년 최고가 대비 얼마나 빠졌어?', '작년'], ['올해 들어 처음으로 반등했는데 왜?', '올해'], ['금요일에 휴장인데 왜 떨어져?', '금요일'],
  ])('sends the scheduled or contextual date "%s" to the server and notes "%s"', (text, mention) => {
    expect(routed(text)).toMatchObject({ local: false, primary: undefined, unsupported: undefined, mentions: [mention] });
    expect(resolved(text)).toMatchObject({ period: '1d', sessionReference: 'latest' });
  });

  it('does not read a fraction as a date', () => {
    expect(routed('1/4 빠졌어 왜?')).toMatchObject({ local: false, primary: undefined, unsupported: undefined, mentions: [] });
  });

  const price = { symbol: '005930.KS', label: '삼성전자', currency: 'KRW', sessionState: 'intraday' as const,
    day: '2026-12-02', baselineDay: '2026-12-01', at: '2026-12-02T03:00:00.000Z', price: 180000, changePercent: -1.2 };
  const packet = { version: 1 as const, symbol: '005930.KS', period: '1d' as const, checkedAt: '2026-12-02T03:00:00.000Z', price, comparisons: [], evidence: [], gaps: [] };

  it.each([
    ['산 지 3개월 됐는데 왜 떨어져?', "'3개월'"], ['15일에 FOMC 있는데 왜 떨어졌어?', "'15일'"],
  ])('tells the writer which dates it used and not to overrule "%s" with another day', (text, quoted) => {
    const prompt = assistantQuestionPrompt(resolved(text), { evidence: packet });
    expect(prompt).toContain('[질문 속 다른 기간]');
    expect(prompt).toContain(`사용자가 말한 ${quoted}에 해당하는 기간의 주가는 이번에 확인하지 않았어요.`);
    expect(prompt).toContain('이번 가격 자료는 2026-12-01 종가와 2026-12-02 가격을 비교한 것이에요. 첫 문장에 어느 날짜의 가격을 봤는지');
    expect(prompt).toContain('다른 날짜의 움직임으로 사용자가 말한 오름·내림을 반박하지 마세요.');
    expect(assistantQuestionPrompt(resolved(text), { evidence: { ...packet, price: undefined } })).toContain('이번에는 비교할 가격도 확인하지 못했어요.');
  });

  it('adds no period note when the window matches the question or nothing is about a price', () => {
    expect(assistantQuestionPrompt(resolved('오늘 왜 떨어졌어?'), { evidence: packet })).not.toContain('[질문 속 다른 기간]');
    expect(assistantQuestionPrompt(resolved('3월 결산 법인이 뭐야?'), { evidence: packet })).not.toContain('[질문 속 다른 기간]');
  });
});
