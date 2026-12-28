import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import snapshot from '../../public/stock-catalog.json';
const state = vi.hoisted(() => ({ market: vi.fn(), companies: vi.fn(), policies: vi.fn() }));
vi.mock('next/server', async importOriginal => ({ ...await importOriginal<typeof import('next/server')>(), after: (task: () => unknown) => { void task(); } }));
vi.mock('@/lib/serverLogger', () => ({ logServerApi: vi.fn() }));
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: state.market }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: state.companies }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: state.policies }));
import { GET } from '@/app/api/news/route';
import { collectAssistantEvidence } from '@/lib/assistantEvidenceSource';
import { companyNewsRule } from '@/lib/companyNewsRule';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });

// 제목과 출처는 2026-12-25 뉴스 검색 결과에 실제로 있던 것이다.
const kept = (symbol: string, title: string, source: string) => companyNewsRule(symbol).select([{ title, source }]).length === 1;

describe('미국 상장상품의 기사인가', () => {
  it.each([
    ['SOXL', 'SOXL 한 달 24% 상승에도…반도체 ETF 장기 수익률은 아직 부진', '핀포인트뉴스'],
    ['QQQ', '[ETF 특징주] 기저귀 회사가 나스닥100에…킴벌리클라크, QQQ 입성', '뉴스핌'],
    ['QQQ', '앤트로픽, 나스닥100 편입…4670억달러 규모 QQQ도 담는다', '블루밍비트'],
    ['QQQM', '나스닥100 지수 투자자들, QQQ보다 QQQM 선호···저렴한 수수료에 2026년 자금 유입 역전', 'Benzinga'],
    ['TLT', '미국 국가부채 41조 달러 육박···장기 국채 ETF(TLT)에 자금 유입 급증', 'Benzinga'],
    ['SGOV', "[ETF 특징주] '금보다 국채' GLD 33% 떨어지고 SGOV 3.7% 상승", '뉴스핌'],
    ['XLU', '[ETF 특징주] 비스트라 6.5% 급등에 유틸리티 펀드 XLU 동반 상승', '뉴스핌'],
    // 언론은 SOXX와 SMH를 '반도체 ETF'라고 부른다.
    ['SOXX', "뉴욕증시 마감 직전...반도체 ETF '5%대 추락', S&P테크 섹터도 '뚝'", '초이스경제'],
    ['SMH', '뉴욕증시 마감 직전...반도체 ETF(SMH) 7.5% 폭등, 이슈는?', '초이스경제'],
    ['SMH', "미국증시에선..반도체ETF · AI반도체주 · 앤트로픽 '활짝'", '초이스경제'],
    ['SOXX', '[ETF 시황] 美 반도체 ETF 7% 뛰는데 삼성전자 레버리지는 역주행', '뉴스핌'],
    ['SOXX', '“마이클 버리, 나스닥100·반도체 ETF 풋옵션 청산…팔란티어·엔비디아 하락 베팅 유지”', '이코노미블록'],
    ['ETHA', '美 이더리움 현물 ETF, 이틀째 순유출…블랙록 ETHA서 1370만달러 이탈', '블루밍비트'],
    ['JEPI', 'JEPI Paid About $4,200 a Month on $500,000 in 2022. The Last 12 Checks on Those Same Shares Averaged About $3,000', '24/7 Wall St.'],
    ['JEPI', 'SCHD vs. VYMI vs. JEPI: Which Dividend ETF Offers the Highest Yield?', 'TipRanks'],
    ['USO', 'Oil prices slide after Trump rules out near-term strikes on Iran (USO:NYSEARCA)', 'Seeking Alpha'],
    ['VT', 'The Best ETF to Give a Grandchild for Christmas: VT Owns 10,206 Stocks Worldwide for 0.06%', '24/7 Wall St.'],
    // 약어나 낱말이기도 한 코드는 상품을 가리키는 표기가 있을 때.
    ['DRAM', 'DRAM: Peak Euphoria Has Given Way To Peak Earnings Fears (BATS:DRAM)', 'Seeking Alpha'],
    ['IPO', 'How to Invest in the Renaissance IPO ETF (IPO)', 'The Motley Fool'],
    ['SH', 'The Larger Correction Is Not Over (NYSEARCA:SH)', 'Seeking Alpha'],
    ['CORN', 'Senate passes farm bill allowing year-round E15 gasoline; Trump says he will sign (CORN:NYSEARCA)', 'Seeking Alpha'],
  ])('제목에 코드가 적힌 기사는 보인다: %s %s', (symbol, title, source) => {
    expect(kept(symbol, title, source)).toBe(true);
  });

  it.each([
    ['VOO', 'VOO 배당금 12월 주당 2.0439달러, 2026년 연간 9% 증가', 'EBC Financial Group'],
    ['KRE', 'State Street SPDR S&P Regional Banking ETF (Derivatives) 오늘 Euro 가격 | 실시간 KRE - EUR 변환기 및 환율', 'CryptoRank'],
    ['NVDY', 'MSTY, NVDY 액면병합 될까?', '브런치'],
    ['SOXL', 'SOXL, 지금부터는 매수를 줄입니다', '네이버 프리미엄콘텐츠'],
    ['IWM', 'iShares Russell 2000 ETF (IWM)', 'Yahoo! Finance Canada'],
    ['VOO', 'VOO Holds $664.30 Support, Eyes $702.45 Resistance', 'Stock Traders Daily'],
  ])('기사를 쓰는 곳이 아니면 뺀다: %s %s', (symbol, title, source) => {
    expect(companyNewsRule(symbol).matches(title)).toBe(true);
    expect(kept(symbol, title, source)).toBe(false);
  });

  it.each([
    ['JEPI', 'JPMorgan Equity Premium Income ETF (JEPI) Stock Price, News & Analysis – Page 37', '24/7 Wall St.'],
    ['QQQ', 'QQQ ETF Forecast & Price Target (2026)', 'TipRanks'],
    ['QQQ', 'QQQ Holdings 2026: Top 10 Stocks, Weights & Sectors', 'TipRanks'],
    ['QQQ', 'ETF 0DTE EOD ETF Update — 24 Dec 2026: Market-Wide Net +62.6M; SPY 740.21 Between The 733 And 741 Holds; QQQ 680.84 Between The 680 And 681 Holds (NYSEARCA:SPY)', 'Seeking Alpha'],
    ['URA', 'Global X Uranium Index ETF Overview (URA)', "Barron's"],
    ['XLU', 'WEBs Utilities XLU Defined Volatility ETF (DVUT) Latest Press Releases & Corporate News', 'Yahoo Finance'],
    ['VOO', 'VOO vs. VTI: Head-To-Head ETF Comparison', 'ETF Database'],
    ['JEPI', 'JEPI vs. SPY ETF Comparison Analysis', 'ETF.com'],
    ['CXRN', 'CXRN: TEUCRIUM 2X DAILY CORN ETF - Fund Chart', 'Zacks Investment Research'],
    ['IBIT', 'January 2027 Options Now Available For Ishares Bitcoin Trust Etf (IBIT)', 'Nasdaq'],
    ['ETHA', 'ETHA April 2027 Options Begin Trading', 'Nasdaq'],
    ['XLE', 'Interesting XLE Put Options For January 2027', 'Nasdaq'],
    // 계산으로 만든 목표 가격·이동평균.
    ['SNAV', 'Add Up The Parts: SNAV Could Be Worth $41', 'Nasdaq'],
    ['XCOR', 'How The Pieces Add Up: XCOR Targets $91', 'Nasdaq'],
    ['FLCE', 'Analysts Anticipate FLCE To Hit $34', 'Nasdaq'],
    ['AESR', 'The Implied Analyst 12-Month Target For AESR', 'Nasdaq'],
    ['GXC', "GXC's Underlying Holdings Could Mean 35% Gain Potential", 'Nasdaq'],
    ['PSQ', 'PSQ Makes Notable Cross Below Critical Moving Average', 'Nasdaq'],
    ['KWEB', 'KraneShares 90% KWEB Defined Outcome January 2027 Getting Very Oversold', 'Nasdaq'],
  ])('기사를 쓰는 곳에 있어도 시세·비교표 쪽과 계산으로 만든 글은 뺀다: %s %s', (symbol, title, source) => {
    expect(kept(symbol, title, source)).toBe(false);
  });

  // 야후 파이낸스는 시세·옵션 쪽에 이런 제목을 붙인다(지역판 이름으로 온 제목이다).
  it.each([
    ['QQQM', 'Invesco NASDAQ 100 ETF (QQQM) Stock Price, News, Quote & History'],
    ['QQQM', 'Invesco NASDAQ 100 ETF (QQQM) Options Chain - Yahoo Finance'],
    ['PSQ', 'PSQ Feb 2027 24.000 call (PSQ270219C00024000) Stock Historical Prices & Data - Yahoo Finance'],
    ['VT', 'VT Jan 2027 154.000 call (VT270115C00154000) Interactive Stock Chart - Yahoo Finance'],
    ['XYLD', 'XYLD Jan 2027 31.000 put (XYLD270115P00031000) Seasonal Returns Chart - Yahoo Finance'],
    ['USD', 'UBS (Irl) ETF plc – MSCI World Socially Responsible UCITS ETF (USD) A-acc USD iNAV (DE000SL0AQP8.SG)'],
  ])('시세·옵션 쪽은 출처가 야후여도 뺀다: %s %s', (symbol, title) => {
    expect(kept(symbol, title, 'Yahoo Finance')).toBe(false);
  });

  it.each([
    ['JEPI', 'J. P. Morgan Asset Management Announces Estimated December 2026 ETF Cash Distributions (TSX:JEPI)', 'Yahoo Finance'],
    ['JEPI', "Check out JPMorgan US Equity Premium Income Active ETF's stock price (JEPI-CA) in real time", 'CNBC'],
    ['SPY', "SPY-6 레이더, 시험 80% 완료…2027년 가을 IOC '순항'", '데일리방산'],
    ['DIA', '[업비트] 디아(DIA), 젠레이어(GEN), 네오소울(DNA) 신규 거래지원 안내', '블루밍비트'],
    ['VT', '/C O R R E C T I O N - VT Cosmetics/', 'Morningstar'],
    ['SDS', 'SDS Group Berhad Bought Back 157,200 Shares Between Dec. 10 and Dec. 21, 2026', 'TipRanks'],
    ['FAZ', '독일 FAZ 트럼프 친척들 나치 당원…입당기록 확인', 'SBS Biz'],
    ['IVE', 'Even Tokyo Dome was too small for IVE···Next up: the 67,000-seat National Stadium', '스포츠경향'],
    ['RISE', "KB자산운용, 'RISE 코리아AI데이터센터TOP10' ETF 출시", '매일일보'],
    ['BTC', '비트코인(BTC) ETF 9억 달러 털렸다…고래는 샀다', '코인리더스'],
    ['DRAM', 'Micron Raised Its 2028 DRAM Demand View - That Pushes The Cycle Turn Further Out (MU)', 'Seeking Alpha'],
    ['SOXX', '미래에셋자산운용, 국내 첫 순수 메모리 반도체 ETF 상장', '메가경제'],
    ['SOXX', '미국 증시 야간거래 첫 주 53조원…레버리지 반도체 ETF에 거래 집중', '데일리바이트'],
    ['QQQ', "미국증시에선..반도체ETF · AI반도체주 · 앤트로픽 '활짝'", '초이스경제'],
    ['IPO', "U.S. IPO Weekly Recap: Uranium Enrichment Company Debuts In December’s First IPO", 'Seeking Alpha'],
  ])('같은 글자가 다른 것을 가리키면 뺀다: %s %s', (symbol, title, source) => {
    expect(kept(symbol, title, source)).toBe(false);
  });

  it('여러 곳에 실린 같은 기사는 하나만 남긴다', () => {
    const story = (quote: string) => `$600,000 Split Evenly Across SCHD, JEPQ and O at the End of 2022 Has Paid Out About $183,000. It${quote}s Still Worth About $726,000`;
    expect(companyNewsRule('JEPQ').select([{ title: story('’'), source: '24/7 Wall St.' }, { title: story("'"), source: 'Yahoo Finance' }])).toEqual([{ title: story('’'), source: '24/7 Wall St.' }]);
  });

  it('목록에 있는 미국 상장상품은 모두 종목 코드로 찾고, 회사와 국내 상장상품은 이름으로 찾는다', () => {
    const funds = snapshot.stocks.filter(stock => 'isEtp' in stock && stock.isEtp && !/\.K[SQ]$/.test(stock.symbol)).map(stock => stock.symbol);
    expect(funds.length).toBeGreaterThan(5000);
    expect(funds.filter(symbol => companyNewsRule(symbol).queries.join() !== `"${symbol}" ETF,"${symbol}" ETF`).map(symbol => [symbol, ...companyNewsRule(symbol).queries]))
      .toEqual([['SMH', '미국 "반도체 ETF"', '"SMH" ETF'], ['SOXX', '미국 "반도체 ETF"', '"SOXX" ETF']]);
    expect(['AAPL', '005930.KS', '069500.KS'].map(symbol => companyNewsRule(symbol).queries[0])).toEqual(['애플 주가', '삼성전자 주가', 'KODEX 200 주가']);
  });
});

const row = (title: string, source: string, at: number) => `<item><title>${title} - ${source}</title><link>https://example.com/${encodeURIComponent(title)}</link><pubDate>${new Date(at).toUTCString()}</pubDate><source>${source}</source></item>`;
const feed = (...rows: string[]) => new Response(`<rss><channel>${rows.join('')}</channel></rss>`);
const paid = 'JEPI Paid About $4,200 a Month on $500,000 in 2022', korean = '미국 국가부채 41조 달러 육박···장기 국채 ETF(TLT)에 자금 유입 급증';

describe('찾는 순서', () => {
  const load = async (symbol: string) => (await (await GET(new NextRequest(`http://localhost/api/news?symbol=${symbol}&maxHours=168`))).json()).items.map((item: { title: string }) => item.title);

  it('종목 화면은 한국어로 찾고, 이 상품 기사가 없으면 영어로 찾는다', async () => {
    const now = Date.now(), request = vi.fn(async (url: string) => url.includes('ceid=US:en') ? feed(row(paid, '24/7 Wall St.', now), row('JEPI ETF Price and Holdings', 'Business Insider', now)) : feed(row('SCHD vs JEPI 5년 성적표', '브런치', now)));
    vi.stubGlobal('fetch', request);
    expect(await load('JEPI')).toEqual([paid]);
    expect(request.mock.calls.map(([url]) => new URL(url).searchParams).map(params => [params.get('q'), params.get('hl')])).toEqual([['"JEPI" ETF when:7d', 'ko'], ['"JEPI" ETF when:7d', 'en']]);
  });

  it('한국어 기사가 있으면 그것만 보인다', async () => {
    const request = vi.fn(async () => feed(row(korean, 'Benzinga', Date.now())));
    vi.stubGlobal('fetch', request);
    expect(await load('TLT')).toEqual([korean]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('주비 답변도 같은 기사를 근거로 쓴다', async () => {
    vi.useFakeTimers(); const now = Date.parse('2026-12-24T22:00:00Z'); vi.setSystemTime(now);
    state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
    state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google')
      ? url.includes('ceid=US:en') ? feed(row(paid, '24/7 Wall St.', now - 7200000), row('JEPI ETF Price and Holdings', 'Business Insider', now - 7200000)) : feed()
      : Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T18:00:00Z') / 1000, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
        timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T14:30:00Z') / 1000), indicators: { quote: [{ close: [57, 58] }] } }] } })));
    const packet = await collectAssistantEvidence('JEPI', '1d', true);
    expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title)).toEqual([paid]);
  });
});
