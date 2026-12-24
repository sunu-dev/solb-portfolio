import { afterEach, describe, expect, it, vi } from 'vitest';
import { FINANCIAL_TERMS, financialTerm, financialTermMatches } from '@/lib/financialTerms';
import { buildDictionaryReview, reviewPrompt, type DictionaryEntry } from '@/lib/personalDictionary';
import { dictionaryScene } from '@/lib/dictionaryScenes';
import { eunNeun, euroRo, hasJongseong, iGa, ieyoYeyo } from '@/utils/koreanJosa';
import { krxWatchEvents, repairStoredWatchEvent, repairWatchCopy } from '@/lib/marketWatchAnalysis';
import type { WatchEvent } from '@/lib/marketWatch';
import { checkAllAlerts } from '@/utils/alertsEngine';
import { GLOSSARY } from '@/utils/alertGlossary';
import { FORBIDDEN_PHRASES, validateAlertMessage } from '@/utils/alertCompliance';
import { DAILY_TERMS } from '@/config/dailyTerms';
import type { CandleRaw, QuoteData, StockItem } from '@/config/constants';

const state = vi.hoisted(() => ({ market: vi.fn(), companies: vi.fn(), policies: vi.fn() }));
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: state.market }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: state.companies }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: state.policies }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });

const ids = (text: string) => financialTermMatches(text).map(match => `${match.word}:${match.id}`);

describe('term links match whole words only', () => {
  it('does not link a term that is only part of another word (2026-12-02 re-check probes)', () => {
    expect(ids('선물가격이 급변했어요.')).toEqual([]);
    expect(ids('매출채권이 늘었어요.')).toEqual([]);
    expect(ids('외국채권 비중을 줄였어요.')).toEqual(['비중:weight']);
    expect(ids('반도체주가 강세를 보였어요.')).toEqual([]);
    expect(ids('내 주식사전에 저장했어요.')).toEqual([]);
    expect(ids('100주가 125주가 되고 이익이 늘었어요.')).toEqual([]);
    expect(ids('메리츠증권과 스캔들 기사')).toEqual([]);
    expect(ids('수주가 납품으로 이어졌어요.')).toEqual([]);
  });

  it('still links whole words followed by particles, stacked particles, verb endings and same-meaning suffixes', () => {
    expect(ids('주가가 올랐어요.')).toEqual(['주가:stock-price']);
    expect(ids('채권이라는 말')).toEqual(['채권:bond']);
    expect(ids('주가로만 본 손익')).toEqual(['주가:stock-price']);
    expect(ids('지역을 고루 분산해 담아요.')).toEqual(['분산:concept:분산']);
    expect(ids('분산된 인덱스')).toEqual(['분산:concept:분산']);
    expect(ids('매출액이 늘었어요.')).toEqual(['매출:revenue']);
    expect(ids('배당금을 받았어요.')).toEqual(['배당:concept:배당']);
    expect(ids('채권ETF와 나스닥100ETF')).toEqual(['채권:bond', 'ETF:etf', '나스닥100:benchmark:나스닥100']);
    expect(ids('ETFX와 ABCNYSE')).toEqual([]);
  });

  it('links the new 사이드카 and 손절 entries, each with a sourced definition and an interactive scene', () => {
    expect(ids('코스피 시장에 사이드카가 발동됐어요.')).toEqual(['사이드카:sidecar']);
    expect(ids('현재가가 손절가에 닿았어요.')).toEqual(['손절가:stop-loss']);
    for (const id of ['sidecar', 'stop-loss']) {
      const term = financialTerm(id)!;
      expect(new URL(term.source).protocol).toBe('https:');
      expect(dictionaryScene(term)?.frames.length).toBeGreaterThan(1);
      expect(term.meaning + term.example).not.toMatch(/팔세요|사세요|손절하세요/);
    }
  });
});

describe('dictionary quiz', () => {
  const entry = (termId: string): DictionaryEntry => ({ id: `term:${termId}`, termId, title: financialTerm(termId)!.title, note: '', familiarity: 'new', savedAt: '2026-12-01T00:00:00Z' });

  it('never shows the answer, an alias or an inflection of it in the question', () => {
    for (const term of FINANCIAL_TERMS) {
      const [question] = buildDictionaryReview([entry(term.id)], () => 0.3);
      if (!question) continue;
      const answer = question.options.find(option => option.id === question.answerId)!.label;
      const prompt = question.prompt.toLowerCase();
      for (const word of [answer, ...term.aliases]) expect(prompt, `${term.id}: ${word}`).not.toContain(word.toLowerCase());
      expect(question.prompt.length, term.id).toBeGreaterThanOrEqual(15);
    }
  });

  it('blanks the name when the definition opens with it, and drops other sentences that name it', () => {
    expect(reviewPrompt(financialTerm('asset:treasury')!)).toMatch(/^○○는 정부에 돈을 빌려주고/);
    expect(reviewPrompt(financialTerm('fx')!)).toBe('서로 다른 나라의 돈을 바꾸는 비율이에요.');
  });
});

describe('particles follow how the word is read aloud', () => {
  it('reads digits, acronyms and loanwords for 이에요/예요 and other particles', () => {
    expect(['S&P 500', '나스닥100', '러셀2000', 'MSCI Korea 25/50', 'PER'].map(word => `${word}${ieyoYeyo(word)}`))
      .toEqual(['S&P 500이에요', '나스닥100이에요', '러셀2000이에요', 'MSCI Korea 25/50이에요', 'PER이에요']);
    expect(['ETF', 'NYSE', 'RSI', 'MACD', 'CLO', 'TIPS'].every(word => ieyoYeyo(word) === '예요')).toBe(true);
    expect(`애플${eunNeun('애플')}`).toBe('애플은');
    expect(`테슬라${eunNeun('테슬라')}`).toBe('테슬라는');
    expect(`삼성전자(005930)${eunNeun('삼성전자(005930)')}`).toBe('삼성전자(005930)는');
    expect(`3.5%${iGa('3.5%')}`).toBe('3.5%가');
    expect(`₩71,200${euroRo('₩71,200')}`).toBe('₩71,200으로');
    expect(`₩1,237${euroRo('₩1,237')}`).toBe('₩1,237로');
    expect(`$12.30${iGa('$12.30')}`).toBe('$12.30이');
    expect(hasJongseong('주비')).toBe(false);
  });

  it('reads names written in Latin letters the way people say them, not by their last letter', () => {
    const read = (...words: string[]) => words.map(word => `${word}${eunNeun(word)}`);
    // 국내 이름: 네이버는·숲은·일렉트릭은·심팩은·엔터는·팩트셋은·탑은·셀렉트는
    expect(read('NAVER', 'SOOP', 'LS ELECTRIC', 'SIMPAC', 'JYP Ent.', 'TIGER 일본반도체FACTSET', 'KODEX 200exTOP', 'KODEX Top5PlusTR', 'HANARO 원자력iSelect'))
      .toEqual(['NAVER는', 'SOOP은', 'LS ELECTRIC은', 'SIMPAC은', 'JYP Ent.는', 'TIGER 일본반도체FACTSET은', 'KODEX 200exTOP은', 'KODEX Top5PlusTR은', 'HANARO 원자력iSelect는']);
    // 받침이 되는 끝소리: 모음 뒤의 p·t·k·b·c·q, 소리 없는 e, ng·le
    expect(read('LARGE CAP', 'BLUE CHIP', 'BOND MARKET', '40 STOCK', 'CLUB', 'PACIFIC', 'NASDAQ', 'INCOME', 'EUROZONE', 'COMPUTING', 'AUTOCALLABLE', 'OUTLOOK', 'Buyout', 'Quick', 'Health Group', 'EUROPE'))
      .toEqual(['LARGE CAP은', 'BLUE CHIP은', 'BOND MARKET은', '40 STOCK은', 'CLUB은', 'PACIFIC은', 'NASDAQ은', 'INCOME은', 'EUROZONE은', 'COMPUTING은', 'AUTOCALLABLE은', 'OUTLOOK은', 'Buyout은', 'Quick은', 'Health Group은', 'EUROPE은']);
    // 받침이 없는 끝소리: r, 자음이나 겹모음 뒤의 p·t·k, 그 밖의 e
    expect(read('FACTOR', 'BUFFER', 'Properties Trust', 'Marin Bancorp', 'VersaBank', 'Street', 'MOAT', 'VALUE', 'de Chile', 'SECTOR SPDR', 'GLOBAL SUKUK'))
      .toEqual(['FACTOR는', 'BUFFER는', 'Properties Trust는', 'Marin Bancorp는', 'VersaBank는', 'Street는', 'MOAT는', 'VALUE는', 'de Chile는', 'SECTOR SPDR는', 'GLOBAL SUKUK는']);
    // 약어는 그대로 글자 이름으로 읽는다.
    expect(read('PER', 'ADR', 'DSR', 'KODEX 200TR', 'AETR', 'HMM', 'YTN', 'GKL', 'KT', 'SK', 'KEC', 'RFHIC', 'DKME', 'HPSP', 'KT&G', 'F&F'))
      .toEqual(['PER은', 'ADR은', 'DSR은', 'KODEX 200TR은', 'AETR은', 'HMM은', 'YTN은', 'GKL은', 'KT는', 'SK는', 'KEC는', 'RFHIC는', 'DKME는', 'HPSP는', 'KT&G는', 'F&F는']);
    expect([`NAVER${euroRo('NAVER')}`, `INCOME${euroRo('INCOME')}`, `Google${euroRo('Google')}`, `SOOP${ieyoYeyo('SOOP')}`, `NAVER${iGa('NAVER')}`])
      .toEqual(['NAVER로', 'INCOME으로', 'Google로', 'SOOP이에요', 'NAVER가']);
  });

  it('writes and serves market-measure notices with correct particles, including copy stored by older versions', () => {
    const now = Date.parse('2026-11-30T03:00:00Z');
    const [halt] = krxWatchEvents([{ title: '[코스피] 서킷브레이커(CB) 발동', at: '2026-11-30T02:50:00Z', publisher: '유가증권시장', category: '시장조치',
      url: 'https://kind.krx.co.kr/common/disclsviewer.do?method=searchInitInfo&acptNo=20261130000123' }], now);
    expect(halt.summary).toContain('거래 일시 중단을 공시했어요');
    expect(repairWatchCopy('한국거래소가 프로그램매매 주문의 일시 제한를 공시했어요.')).toBe('한국거래소가 프로그램매매 주문의 일시 제한을 공시했어요.');
    const stored = { ...halt, summary: '한국거래소가 해당 시장의 거래 일시 중단를 공시했어요.', firstSeenAt: '', updatedAt: '', lastObservedAt: '',
      history: [{ at: '', asOf: '', title: '코스피 사이드카', summary: '주문의 일시 제한를 알렸어요.', status: 'observed' as const }] } as WatchEvent;
    const served = repairStoredWatchEvent(stored);
    expect(served.summary).toContain('일시 중단을');
    expect(served.history[0].summary).toBe('주문의 일시 제한을 알렸어요.');
    expect(served.id).toBe(stored.id);
  });
});

describe('answers follow the direction the price actually moved', () => {
  const run = async (closes: number[]) => {
    vi.useFakeTimers(); const now = Date.parse('2026-11-04T07:00:00Z'); vi.setSystemTime(now);
    state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
    state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
    const rss = '<rss><channel><item><title>마이크론 신제품 발표</title><link>https://example.com/micron</link><pubDate>Tue, 03 Nov 2026 15:00:00 GMT</pubDate><source url="https://example.com">예시</source></item></channel></rss>';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google') ? new Response(rss) : Response.json({ chart: { result: [{
      meta: { regularMarketTime: Date.parse('2026-11-03T21:00:00Z') / 1000, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
      timestamp: ['2026-11-02', '2026-11-03'].map(day => Date.parse(day + 'T14:30:00Z') / 1000), indicators: { quote: [{ close: closes }] } }] } })));
    vi.resetModules();
    const { collectAssistantEvidence } = await import('@/lib/assistantEvidenceSource');
    return collectAssistantEvidence('MU', '1d');
  };

  it('describes a rise as a rise, a fall as a fall, and a flat day as a movement', async () => {
    const up = await run([100, 102]);
    expect(up.evidence.find(item => item.kind === 'headline' && item.scope === 'company')?.text).toContain('주가 상승 원인');
    expect(up.gaps.join(' ')).toContain('시장 전체의 상승을');
    expect(JSON.stringify(up.evidence) + up.gaps.join(' ')).not.toContain('하락');
    const down = await run([102, 100]);
    expect(down.evidence.find(item => item.kind === 'headline' && item.scope === 'company')?.text).toContain('주가 하락 원인');
    const flat = await run([100, 100]);
    expect(flat.evidence.find(item => item.kind === 'headline' && item.scope === 'company')?.text).toContain('주가 움직임의 원인');
    expect(flat.gaps.join(' ')).toContain('시장 전체의 움직임을');
  }, 30_000); // 부하가 큰 전체 검사에서 5초를 넘긴 적이 있다(단독 2초, 2026-12-14·15)
});

describe('indicator alerts say what was observed, not what comes next', () => {
  const FORECAST = ['모멘텀', '조정이 올', '조정 가능', '반등 가능', '신호일 수', '힘이 세지는', '과열', '임박', '미리 알려줘요', '검토하세요', '즉시', '변동폭이 커질'];
  const series = (shape: (i: number) => number, n = 80): CandleRaw => {
    const c = Array.from({ length: n }, (_, i) => shape(i));
    return { c, h: c.map(v => v * 1.01), l: c.map(v => v * 0.99), o: c, t: c.map((_, i) => 1_780_000_000 + i * 86400), v: c.map((_, i) => (i === n - 1 ? 3000 : 1000)), s: 'ok' } as unknown as CandleRaw;
  };
  const alertsFor = (candle: CandleRaw, dp: number) => {
    const stock = { symbol: 'AAPL', shares: 1, avgCost: 1, targetReturn: 0 } as StockItem;
    const last = candle.c[candle.c.length - 1];
    const quote = { c: last, d: 0, dp, h: last, l: last, o: last, pc: last, t: 0 } as QuoteData;
    return checkAllAlerts({ investing: [stock], watching: [], sold: [] }, { AAPL: quote, 'USD/KRW': { value: 1400, change: 0, changePercent: 0 } }, { AAPL: candle }, {});
  };

  it('produces indicator alerts without forecasts or instructions, keeping their ids, types and severities', () => {
    const scenarios = [
      series(i => 100 + i), // steady rise: RSI above 70
      series(i => 200 - i), // steady fall: RSI below 30
      series(i => (i < 79 ? 120 - i * 0.25 : 120 - 78 * 0.25 + 20)), // slow decline, last-day jump: golden cross, upper band
      series(i => (i < 79 ? 100 + i * 0.25 : 100 + 78 * 0.25 - 20)), // slow rise, last-day drop: death cross, lower band
      series(i => (i < 79 ? 100 + i * 0.1 : 100 + 78 * 0.1 - 3)), // gentle rise, small last-day dip: MACD crosses down
      series(i => (i < 79 ? 120 - i * 0.1 : 120 - 78 * 0.1 + 3)), // gentle fall, small last-day rise: MACD crosses up
      series(i => 100 + (i < 50 ? 8 * Math.sin(i) : 0.2 * Math.sin(i))), // calm after swings: narrower band
    ];
    const alerts = scenarios.flatMap((candle, index) => alertsFor(candle, index % 2 ? -1 : 1));
    const kinds = new Set(alerts.map(alert => alert.id.split('-').slice(2).join('-')));
    for (const kind of ['rsi-overbought', 'rsi-oversold', 'golden-cross', 'death-cross', 'bb-upper', 'bb-lower', 'macd-bear', 'macd-bull', 'composite-squeeze']) {
      expect(kinds, kind).toContain(kind);
    }
    for (const alert of alerts) {
      for (const phrase of FORECAST) expect(`${alert.message} ${alert.detail}`, `${alert.id}: ${phrase}`).not.toContain(phrase);
      expect(validateAlertMessage(alert.message, alert.detail), alert.id).toEqual([]);
    }
    const macdBear = alerts.find(alert => alert.id.endsWith('macd-bear'));
    if (macdBear) {
      expect(macdBear).toMatchObject({ type: 'risk', severity: 3, category: 'indicator', channels: ['inapp'] });
      expect(macdBear.message).toContain('두 가격 평균의 차이가 아래쪽으로 돌아섰어요 (MACD)');
    }
  });

  it('keeps the glossary descriptive and the home tip in line with the dictionary', () => {
    for (const [key, entry] of Object.entries(GLOSSARY)) {
      for (const phrase of FORECAST) expect(`${entry.term} ${entry.oneLine} ${entry.detail}`, `${key}: ${phrase}`).not.toContain(phrase);
    }
    const macd = DAILY_TERMS.find(term => term.term === 'MACD')!;
    expect(macd.simple).toBe(financialTerm('chart-macd')!.title.split(' · ')[1]);
    expect(macd.analogy).toContain('미리 알려주지는 않아요');
    for (const term of DAILY_TERMS) expect(`${term.simple} ${term.analogy}`, term.term).not.toMatch(/튕겨 올라|보통 다시 돌아와|나으면|버리는 게 나아요|안전해요|할인 매물/);
  });

  it('blocks the old forecast and instruction phrasings at the compliance gate', () => {
    for (const phrase of ['모멘텀이 강해지고', '힘이 세지는 신호', '조정이 올 수 있어요', '리밸런싱을 검토하세요', '손절 라인을 점검']) {
      expect(FORBIDDEN_PHRASES).toContain(phrase);
    }
    expect(validateAlertMessage('애플 하락 힘이 세지는 신호 (MACD 하향 교차)', 'MACD가 시그널선을 하향 돌파했어요. 하락 모멘텀이 강해지고 있어요.').map(v => v.phrase).sort())
      .toEqual(['모멘텀이 강해지고', '힘이 세지는 신호']);
  });
});
