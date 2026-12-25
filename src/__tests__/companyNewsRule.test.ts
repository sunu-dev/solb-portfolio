import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { companyName, companyNewsRule, listedMentions } from '@/lib/companyNewsRule';
import { isTemplated } from '@/lib/serverNewsFeed';

// 제목은 대부분 2026-12-24 뉴스 검색 결과에 실제로 있던 것이다.
const matching = (symbol: string, titles: string[]) => titles.filter(companyNewsRule(symbol).matches);
const aboutOther = (symbol: string, title: string) => { const rule = companyNewsRule(symbol); return rule.matches(title) && rule.aboutOther(title); };

describe('이 회사 기사인가', () => {
  it.each([
    ['LG', '003550.KS', '유안타증권, LG 목표가 12만6천원으로 상향', ['LG전자, 히트펌프 유럽 생산라인 신설', 'LG화학 주가, 지지선 부근에서 횡보', 'LG CNS, AI 사업 확대', 'LG U+, AI 비서 ‘피클’에 클라우드·GPU 공급', 'LG 트윈스 스프링캠프 출발', 'LG·삼성전자, CES서 AI 가전 공개']],
    ['SK', '034730.KS', "SK그룹 지배구조 불확실성 덜었다", ['SK하이닉스 공매도 감소', 'SK 하이닉스 신고가', 'SK스퀘어 자사주 소각', 'SK hynix shares jump']],
    ['KT', '030200.KS', 'KT, AI 경쟁자도 고객으로 동맹 전환', ['KT&G, 출소자 사회 복귀 돕는다', '좌완 박성웅 KT 위즈행', 'KT스카이라이프 배당', '배우 케이티 홈즈 내한']],
    ['LS', '006260.KS', 'LS, 자사주 소각 결정', ['LS ELECTRIC 수주', 'LS일렉트릭, 블룸에너지 타고 질주', 'LS증권 보고서']],
    ['CJ', '001040.KS', 'CJ, 배당 확대', ['CJ ENM 티빙 합병', 'CJ제일제당 만두', 'CJ CGV 유상증자']],
    ['GS', '078930.KS', 'S-Oil·GS 장중 상승 탄력', ['에이아이웍스, GS인증 1등급 계기로 공급 확대', 'GS건설 수주']],
    ['한화', '000880.KS', '한화, 133억원 규모 자기주식 처분 결정', ['한화證 “연준 1월 마지막 금리 인상”', '한화오션 압수수색', 'KB·한화·삼성·유진투자증권, 토큰증권 사업 맞손']],
  ])('%s 카드에는 이름이 겹치는 다른 회사 기사가 나오지 않는다', (_name, symbol, own, others) => {
    expect(matching(symbol, [own, ...others])).toEqual([own]);
  });

  it.each([
    ['030200.KS', 'KT 주가', 'KT·LG유플러스, 피클 막았다'],
    ['033780.KS', 'KT&G 주가', 'KT&G, 출소자 사회 복귀 돕는다'],
    ['015760.KS', '한국전력 주가', '한전기술·한국전력·한전KPS 점프'],
    ['326030.KS', 'SK바이오팜 주가', "SK바이오팜, 방사성의약품 임상 첫 환자 투여"],
    ['010120.KS', 'LS ELECTRIC 주가', 'LS일렉트릭 누적 수주 5억弗 돌파'],
    ['035420.KS', '네이버 주가', '네이버 AI 비서, 출시 일주일 만에 1위'],
    ['055550.KS', '신한금융 주가', '신한금융, 조직 재정비'],
    // 거래소 이름은 영문 글자를 한글로 풀어 썼지만 언론은 영문으로 쓴다.
    ['173940.KQ', '에프엔씨엔터 주가', 'FNC엔터, 외부서 돈 빌리면서…오너 회사엔 사옥 보증금 20억 더 줬다'],
    ['036030.KQ', '케이티알파 주가', '시총 웃도는 자금 쥔 KT알파…주주환원 확대 요구 고개'],
    ['010580.KS', 'SM벡셀 주가', '4년 연속 임단협 무분규 타결...SM벡셀 유병선 대표, 대통령표창 받았다'],
    ['010780.KS', 'IS동서 주가', '차입금 줄인 IS동서, 추가 개선 여력 경산 분양에 달렸다'],
    ['078130.KQ', '에스엠국일 주가', '종이목재 상장기업 2026년 12월 브랜드평판...깨끗한나라, 한솔제지, SM국일 順'],
    // 끝말을 함께 쓴 나열이어도 가리키는 회사가 이 회사면 그대로 둔다(메리츠금융·한국금융지주 → 메리츠금융지주).
    ['138040.KS', '메리츠금융지주 주가', '가상자산 약세에 거래소·블록체인주 촉각…메리츠금융·한국금융지주 관심을'],
  ])('등록 이름과 다른 회사는 언론이 쓰는 이름으로 찾는다: %s', (symbol, query, title) => {
    expect(companyNewsRule(symbol).queries[0]).toBe(query);
    expect(matching(symbol, [title])).toEqual([title]);
  });

  it('화면에도 같은 이름을 쓴다', () => {
    expect(['030200.KS', '015760.KS', '035420.KS', '005930.KS', 'AAPL'].map(companyName)).toEqual(['KT', '한국전력', 'NAVER', '삼성전자', '애플']);
  });

  it('띄어 쓴 이름도 같은 회사로 본다', () => {
    expect(matching('BRK.B', ['버크셔 해서웨이, 델타 항공 지분 10% 돌파'])).toHaveLength(1);
    expect(matching('LLY', ['일라이 릴리, 목표주가 상향'])).toHaveLength(1);
    expect(matching('GOOG', ['씨티즌스, 알파벳 클래스A 목표주가 515달러로 상향'])).toHaveLength(1);
  });

  it.each([
    ['대상', '001680.KS', ["대상, 김치 수출 확대", 'DB증권 “대상, 원가 부담 완화”', '대상 주가 3% 상승'], ['플래티어, 임직원 대상 자기주식 3만3500주 처분 완료', '내년 1월 환자 대상 임상 신청', "F&F, 목표 달성해도 '주가 누르기' 대상"]],
    ['신흥', '004080.KS', ['신흥, 주식소각에 따른 변경상장 실시', '신흥 최대주주 보유주식 감소'], ['AI 미래 이끄는 5대 신흥 주식', '“신흥 부촌은 여기” 한소희도 투자']],
    ['미래산업', '025560.KS', ['미래산업, 임시주총서 감사 선임'], ['밀양시 투자 유치…미래산업 기업 13곳 확보', "'50조 민생'·미래산업 투트랙 가동"]],
    ['NEW', '160550.KQ', ['김우택(회장), NEW 보통주 37만9101주 ↑'], ['New Era Energy & Digital 주가 급등', 'Its CEO Hits a New High']],
    ['레이', '228670.KQ', ['메가젠, 레이 지분 9.09%로 확대'], ['[WHO뉴스] 레이 달리오 역설', '[업비트] 레이(REI) 거래지원 종료 안내']],
  ])('흔한 낱말인 이름은 회사로 쓰였을 때만 인정한다: %s', (_name, symbol, own, words) => {
    expect(matching(symbol, [...own, ...words])).toEqual(own);
  });

  it.each([
    ['CSCO', '시스코, AI 인프라 수주 증가', '216억 달러 규모의 인수 이후, 시스코(SYY) 주가가 합리적인 수준'],
    ['250060.KQ', '모비스 주가 오후장 상한가 도달', '현대차그룹, 모비스·트랜시스 수장 교체'],
    ['079370.KQ', '제우스, 반도체 세정장비 수주', "컴투스 '제우스: 오만의 신', AI 활용 공모전 개최"],
  ])('이름이 같은 다른 회사·상품은 뺀다: %s', (symbol, own, other) => {
    expect(matching(symbol, [own, other])).toEqual([own]);
  });

  it.each([
    ['173940.KQ', '[사진] FNC엔터테인먼트 새 사옥 준공', '사진=FNC엔터테인먼트'],
    ['041510.KQ', 'SM엔터테인먼트, 새 레이블 설립', '사진= SM엔터테인먼트 제공'],
  ])('사진 설명은 뺀다: %s', (symbol, article, credit) => {
    expect(matching(symbol, [credit, article])).toEqual([article]);
  });

  it.each(['네이버 프리미엄콘텐츠', '브런치', '티스토리', '블로그', 'Naver Blog', 'Moomoo', 'Substack', 'YouTube'])('개인이 글을 올리는 곳의 글은 제목이 맞아도 뺀다: %s', source => {
    const title = '셀바스AI 심층 기업 분석';
    expect(companyNewsRule('108860.KQ').select([{ title, source }, { title, source: '뉴시스' }])).toEqual([{ title, source: '뉴시스' }]);
  });

  it('이름에 blog가 들어간 매체의 기사는 그대로 보인다', () => {
    const article = { title: 'Tesla Model 3 Doors Trapped Father and Son in Fire, Lawsuit Claims', source: 'Autoblog' };
    expect(companyNewsRule('TSLA').select([article])).toEqual([article]);
  });

  // 대부분 2026-12-25에 영어로 찾은 결과에 실제로 있던 제목
  it.each([
    ['V', ['Visa Stock Hits Record High: What’s Driving the Rally?', 'Visa and Mastercard Shares Both Hit Record Highs as Payment Giants Become Safe Havens', 'How Mastercard and Visa Make Money', 'Visa Sees Canadian E-Commerce Growth Outpace U.S.: A Growth Catalyst?', 'Here’s What Strengthens Visa’s (V) Durable Competitive Position'], ['French Visa Refused in the U.S. as Incomplete, but Nobody Asked for the Missing Document', 'Hainan Widens Visa-Free Entry to 81 Countries: What it Means for Travellers', 'Trump’s white-collar visa clampdown threatens India’s $100B GCC sector']],
    ['SNAP', ['Snap’s CEO wants us to stop staring at our phones. His solution? $2,200 glasses.', '3 Key Insights Investors Should Know About Snap Stock'], ['New farm bill delays SNAP funding changes as Nevada food pantries face growing demand', 'Trump signs sweeping farm bill into law as Snap cuts delayed', 'New 2026 Law Changes SNAP: What You Need to Know', 'Key Snap Counts, Critical Stats, Studs and Duds After Packers Beat Dolphins']],
    ['MSTR', ['Strategy Buys More Bitcoin as Saylor Downplays Quantum Threat', 'Strategy (MSTR) Stock May Be Cheap Despite Fresh Bitcoin Transfer Concerns'], ['Stroll credits ’good strategy’ for points finish in his home Grand Prix', 'Pentagon unveils new cyber strategy that highlights AI threats and opportunities', 'A Bitcoin Strategy for Cautious Retirees', 'The company’s Strategy wins over investors']],
    ['TGT', ['Target COO Lisa Roath wants to make work easier for the retailer’s 350,000 workers', 'Target (TGT) Dropped, So What Is Drawing Fresh Attention?', 'Target Stock Is Up About 66% in 2026. Here’s the Price at Which I Think It’s a Buy.', 'Target shares gain as Telsey lifts price target'], ['Yankees Potential Free Agent Target: J.P. Crawford', 'Atalanta set asking price for Juventus target Bernasconi', '4 Reasons Nvidia’s Biggest Fan on Wall Street Cut His Stock Target', 'Micron Gets a $1,300 Price Target Says Top Analyst']],
    ['TOST', ['Toast Expands Restaurant Footprint With Vertex to Drive Growth', 'Toast: The FTC Lawsuit Does Not Threaten The Real Moat (NYSE:TOST)'], ['Wine investors toast gains after three years in the red', 'A Toast to Winter']],
    ['XYZ', ['Cash App operator Block Inc. fined nearly $1B for ’willfully’ ignoring money laundering policies', 'Cash App’s Block fined nearly $1B over money laundering violations'], ['AG Coleman announces $5M settlement with H&R Block for deceptive tax practices', 'H&R Block agrees to pay $5 million', 'Jefferson Street Block Party', 'LFR fights duplex fire in 1900 block of 23rd Street']],
    ['BOX', ['Box adds Anthropic plugin to let agents into enterprises'], ['Four dead after car, box truck collision on NYS Thruway', 'Dune 3 Box Office Passes Huge Milestone 6X Quicker Than The OG Movie']],
    ['CHWY', ['‘Important milestone’ as Chewy opens Seattle-area practice', 'Why Chewy (CHWY) Stock Is Up Today'], ['Mark "Chewy" A. Charlton obituary', 'Jinx Salmon Bites, Soft & Chewy Jerky Dog Treats, 15oz']],
    ['WDAY', ['Workday co-founder and billionaire David Duffield sells $17.7 million in shares', 'Workday’s $1.9B Cloud Deal Is 1.8x Its Prior Hosting Total'], ['The 9-to-5 Workday May Be Dying. But Workers Could Lose Something Else Along With It', 'They’re not done when the workday is over', 'Invasive Species Removal Volunteer Workday']],
    ['GAP', ['Gap: Core Brand Revival At Cheap P/E Multiples (Rating Upgrade) (NYSE:GAP)'], ['Can drones fill the gap as Japan mulls navy downsize?', 'The Gap Between Production Planning and Shop Floor Reality', 'Closing the Gap: Addressing Geographical Discrepancies in Paediatric Cholestatic Liver Disease']],
    ['SNOW', ['AT&T Settles US FCC Snowflake Breach Probe for $90M', 'Snowflake CEO on the Future of Software Consolidation'], ['Snowflake formation: The science behind their unique shapes', 'Holbrook vs Snowflake Girls Basketball - Dec 19, 2026', 'Heavy snow cancels Bellevue’s Snowflake Lane for Dec. 20']],
    ['DKNG', ['California AG Bonta sues DraftKings over DFS platform', 'California sues DraftKings, seeks to halt its operations'], ['Use DraftKings promo code to get $150 bonus bets for Texans-Eagles, Thursday Night Football', 'NFL DFS Picks: Best DraftKings Fantasy Football Plays for Week 15', 'Tracking the leaders for DraftKings King of the Court: Tuesday 12/22/26', 'DraftKings Sunday Showdown: Week 15']],
    ['FSLR', ['New tariffs won’t hit First Solar, but it’s raising panel prices anyway'], ['Aptera delivers its first solar-powered three-wheeler, promising up to 400 miles per charge']],
  ])('영어로 찾은 제목에서는 낱말이나 다른 뜻이 아니라 회사로 쓰였을 때만 인정한다: %s', (symbol, own, words) => {
    expect(matching(symbol, [...own, ...words])).toEqual(own);
  });

  it.each([
    ['SNAP', '스냅($SNAP), AI 안경 출시 앞두고 5% 상승'], ['V', 'Visa·Mastercard, 스테이블코인 결제 확대'], ['BOX', 'Box, 뉴욕 증시서 2% 상승 마감'], ['TGT', 'Target, 목표주가 상향에 3% 상승'], ['MSTR', '마이크로스트래티지(Strategy), 부채 발행 중단'],
  ])('우리말 제목에 적힌 영문 이름은 낱말로 보지 않는다: %s', (symbol, title) => expect(matching(symbol, [title])).toEqual([title]));

  it.each([
    ['EBAY', 'Who Owns Etsy? Its Shareholders, and eBay Now Has Depop'], ['MNDY', 'Why monday.com shares are sliding today'], ['ELF', 'e.l.f. Beauty names new chief brand officer'],
  ])('등록 이름이 소문자로 시작하는 회사는 소문자로 적혀도 인정한다: %s', (symbol, title) => expect(matching(symbol, [title])).toEqual([title]));
});

/** 2026-12-24와 12-25에 회사 이름으로 찾은 결과에 실제로 있던 제목. 규칙마다 하나씩 둔다. */
const TEMPLATED = [
  // 시장과 견준 하루 움직임
  'Why Affirm Holdings (AFRM) Dipped More Than Broader Market Today', 'Advanced Micro Devices (AMD) Suffers a Larger Drop Than the General Market: Key Insights', 'Why the Market Dipped But Meta Platforms (META) Gained Today',
  'DraftKings Inc. Cl A stock rises Thursday, outperforms market', 'Plug Power Inc. stock underperforms Tuesday when compared to competitors', 'Advanced Micro Devices Inc Stock (AMD) Opened Down by 7.09% on Dec 22: Facts Behind the Movement',
  'Taiwan Semiconductor Manufacturing Co Ltd (TSM) 주식 움직였습니다 상승 3.22%에 11월27일: 변동을 뒷받침하는 사실',
  // 종목 소개와 값 매기기
  'Meta Platforms, Inc. (META) Is a Trending Stock: Facts to Know Before Betting on It', 'Investors Heavily Search Enphase Energy, Inc. (ENPH): Here is What You Need to Know', 'Zscaler, Inc. (ZS) is Attracting Investor Attention: Here is What You Should Know',
  'Why Is Workday (WDAY) Down 9.8% Since Last Earnings Report?', 'ChargePoint Holdings, Inc. (CHPT) Hit a 52 Week High, Can the Run Continue?', 'Bull of the Day: Cisco Systems (CSCO)', "Here's Why Lockheed Martin (LMT) is a Strong Value Stock",
  'Are You Looking for a Top Momentum Pick? Why Cisco Systems (CSCO) is a Great Choice', 'How Much Upside is Left in Super Micro (SMCI)? Wall Street Analysts Think 53.5%', 'Zoom (ZM) Is Considered a Good Investment by Brokers: Is That True?',
  'Analysts Offer Insights on Communication Services Companies: AT&T (T) and Meta Platforms (META)', 'Following Lightbridge And Meta News Is Oklo (OKLO) Still Below Fair Value?', 'Intel Corporation Stock 12‑Month Price Target Cut to $85.47, Implies 50% Upside',
  'Celsius Holdings, Inc. 12개월 목표주가 40.79달러로 상향, 상승 여력 18%',
  // 살지 말지, 얼마가 될지
  'Nvidia vs. Broadcom: Which Is the Better AI Chip Stock for 2027?', "Should You Buy Micron Technology Stock While It's Below $1,000?", 'Down 96% Over the Last 5 Years, Is Plug Power Stock a Buy for 2027?', 'Micron Stock Is Down 34% From Its Record. Time to Buy the Dip?',
  'Micron Has Soared 171% This Year, but Memory Fears Linger. What Will It Take to Get MU Stock Back to $800?', "Prediction: Here's the Micron Stock Price I Expect at the End of 2028", 'A $500 Investment in Micron Could Be Worth This Much by the End of 2027',
  "If You'd Invested $1,000 in Plug Power 5 Years Ago, Here's What You'd Have Today",
  // 시세·옵션·재무·공시 자료 쪽
  'OKLO Jan 2027 16.000 call (OKLO270108C00016000) Stock Price, News, Quote & History', 'CELH Stock Price and Chart — NASDAQ:CELH', 'Upstart Holdings, Inc. Price, UPSTc Price, Live Charts, and Marketcap - Coinbase Mexico',
  'D-Wave Quantum Tokenized Stock (Backpack Securities): Funding, Investors, Team and Key Events', 'Meta Platforms Inc (ZMET.NE) Seasonal Returns Chart - Yahoo Finance', 'OKLO Feb 2027 25.000 put (OKLO270219P00025000) Stock Historical Prices & Data - Yahoo Finance',
  'NuScale Power Corporation (SMR) Options Chain - Yahoo Finance', 'TJX,ULTA,KO,F,CAKE,EXPE,WSM,TOL,BUD,COST,ETSY,CAVA,CVNA,BKNG,AMZN,WMT,CART | Stock Prices | Quote Comparison - Yahoo Finance', 'IBM vs QBTS stock comparison - side by side',
  'Advanced Micro Devices, Inc. Market Cap – FWB:AMD', 'Wells Fargo & Company Indicators | RSI, Moving Averages & Strength vs BTC', 'Wells Fargo & Company Seasonality | WFC Monthly Returns by Year', 'MU|Micron Technology Inc|가격:769.980|Chg%:-1.050',
  'CarGurus, Inc. (CARG) Stock Forecasts', 'Oklo Inc (OKLO) Stock Forecast & Analyst Price Targets', 'ASTS Stock Price Prediction: $96 Bull and $44 Bear', 'Advanced Micro Devices, Inc. (AMD03.BK) Analyst insights, Price targets and Recommendations',
  'Super Micro Computer Inc (MS51.HA) Analyst Ratings, Estimates & Forecasts - Yahoo Finance', 'AXP 예상 & 목표가', 'Hims & Hers Health Inc (82W.HM) cash flow', 'Hims & Hers Health Inc. R (82W.HM) Q4 FY2025 earnings call transcript',
  'Transcript : Zoom Communications, Inc. Presents at 55th Annual Nasdaq Investor Conference, Dec-08-2026 02:00 PM', 'Super Micro Computer Inc (MS51.HA) valuation measures and financial statistics', 'Workday (WDAY) Earnings Dates, Call Summary & Reports',
  'First Solar (0R06) Q1 2024 Earnings Report - Results, Call & Slides', 'Zoom Communications (ZM) Dividend History, Yield & Ex-Date', 'UPST dividend - Upstart Holdings Inc. dividend history & ex-dates', 'Super Micro Computer Inc (MS51.HA) Stock Major Holders - Yahoo Finance',
  'Roku Inc (R35.HM) insider ownership and holdings', 'Chewy Inc (3HH.DE) recent insider transactions', 'ENPHASE ENERGY, INC. - COMMON STOCK - Lucy McBath Congressional Trade on Feb. 23, 2023', 'Applied Materials: Little Has 15,498 Shares Withheld for Taxes',
  'Wells Fargo & (WFC): Auto-callable notes tied to lowest of three indexes, due 2030', 'Form 4 Advanced Micro Devices For: 18 December By Investing.com', "Affirm Officer O'Hare Proposes to Sell 5,539 Shares | AFRM SEC Filing - Form 144",
  'UiPath, Inc. (PATH) latest stock news and headlines – Yahoo Finance', 'Conagra Brands Inc (CAG) Stock News Today', 'Rocket Lab Corporation (RKLB) Company Profile & Facts - Yahoo Finance', 'Upstart Holdings Inc. Company & People | UPST',
  'Oklo Inc (7X5.HM) Stock Forum & Discussion - Yahoo Finance', 'ChargePoint Holdings, Inc. Podcast | CHPT Podcasts & Related Content', 'AMD - Advanced Micro Devices, Inc. | News',
];
/** 위의 틀과 같은 낱말이 들었지만 있었던 일을 전하는 기사. */
const REPORTED: [title: string, source: string][] = [
  ['Upstart CEO calls shares ’most undervalued stock I know of’', 'Investing.com'], ['Micron Earnings: Lowering Fair Value Estimate on Dangerous Deceleration', 'Morningstar'], ['Micron (MU) Q1 2027 Earnings Call Transcript', 'The Motley Fool'],
  ['60 Minutes Transcript: Singapore, the U.S., China and Nvidia AI chips', 'CBS News'], ['The Annual: Pinterest predicts 2027', 'Campaign Middle East'], ['Amazon drone delivery now live in Fort Wayne', 'WPTA'],
  ['Rocket Lab Wraps Up Iridium Buy, Solidifying Vertical Integration Push', 'Dealbreaker'], ['Best Buy class action claims price match guarantee a bait-and-switch scheme', 'Top Class Actions'], ['Oklo general counsel sells $3,949 in stock to cover taxes', 'Investing.com'],
  ['Intel wins China purchase commitments for AI chips worth up to $22B: report (INTC)', 'Seeking Alpha'], ['Meta Platforms Insider Sold Shares Worth $1,062,850, According to a Recent SEC Filing', 'marketscreener.com'],
  ['General Mills profit outlook prompts Jefferies to cut forecasts', 'Yahoo Finance'], ['Micron, Broadcom, CrowdStrike Insiders Cash Out Millions As AI Stocks Regain Momentum', 'Yahoo Finance'], ['From AI euphoria to anxiety: Nvidia’s turbulent 2026 in five charts', 'Reuters'],
  ['Cisco Stock Has Surged 73% in 2026 but Its Dividend Grew Just 2.4%', 'The Globe and Mail'], ['자동차도 전자기기 시대…전장 부품주에 매수세 몰린다', '핀포인트뉴스'], ['오늘 알리바바 주가가 오른 이유는?', 'Investing.com 한국어'],
];

describe('틀에 맞춘 분석 글과 시세 쪽', () => {
  it('회사 이름만 바꿔 되풀이하는 문장과 시세 자료 쪽은 어디에서 왔든 알아본다', () => {
    expect(TEMPLATED.filter(title => !isTemplated({ title, source: 'Yahoo Finance' }))).toEqual([]);
  });

  it('같은 낱말이 들어도 있었던 일을 전하는 기사는 그대로 둔다', () => {
    expect(REPORTED.filter(([title, source]) => isTemplated({ title, source }))).toEqual([]);
  });

  it('거의 모든 글이 그런 곳은 제목을 보지 않는다', () => {
    const title = 'Micron opens new Idaho plant';
    const sources = ['TIKR.com', 'Simply Wall St', 'GuruFocus', 'MarketBeat', 'Trefis', 'Kalkine', 'Kalkine Media', 'kalkine.com', 'kalkine.ca', 'kalkine.co.uk', 'StockInvest.us', 'Stock Traders Daily', 'StocksToTrade', 'CoinCodex', 'Mitrade', 'LiteFinance', 'Pluang', '富途牛牛', 'extraETF'];
    expect(sources.filter(source => !isTemplated({ title, source }))).toEqual([]);
    expect(isTemplated({ title, source: 'Reuters' })).toBe(false);
    expect(isTemplated({ title })).toBe(false);
  });

  it.each([
    ['Traders Union', '삼성전자 주가, 주요 가격대 부근 횡보 속 ₩173,850 지지선 유지', 'KT, 800억 원 펀드 결성해 AI 반도체·피지컬 AI 투자 확대'],
    ['Traders Union', 'Adobe stock price outlook: MA-50 caps the rebound', '헬스케어주 강세 주도 종목들이 숨 고르기에 들어가며 모더나 주가 거의 3% 하락'],
    ['FinanceFeeds', '샌디스크 주가 전망: 낸드 수요가 관건', '샌디스크 주가 7.5% 하락, 칩 수출 매도세 영향'],
    ['TradingKey', '팔란티어 주가 예측: 2027년 어디까지', 'Visa and Mastercard Shares Both Hit Record Highs as Payment Giants Become Safe Havens'],
  ])('기사와 분석 글을 함께 올리는 곳은 제목으로 가린다: %s', (source, analysis, news) => {
    expect([analysis, news].map(title => isTemplated({ title, source }))).toEqual([true, false]);
  });

  it('차트 용어는 다른 언론이 쓰면 기사로 둔다', () => {
    expect(isTemplated({ title: '코스피, 기관 매수세에 2.7% 오른 5290 마감', source: '증권일보' })).toBe(false);
  });

  it('숨기지 않고, 다른 회사가 주인공인 기사보다도 뒤에 둔다. 국내 회사도 같다', () => {
    const chart = { title: '삼성전자 주가, 주요 가격대 부근 횡보 속 ₩173,850 지지선 유지', source: 'Traders Union' };
    const both = { title: '비에이치, 삼성전자 반등에 박스권 돌파', source: 'Traders Union' };
    const other = { title: '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대', source: '뉴스핌' };
    const own = { title: '삼성전자, 평택 공장 착공', source: '연합뉴스' };
    expect(companyNewsRule('005930.KS').select([chart, both, other, own])).toEqual([own, { ...other, aboutOther: true }, { ...chart, templated: true }, { ...both, templated: true }]);
  });
});

describe('다른 회사가 주인공인가', () => {
  it.each([
    ['005930.KS', '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대'],
    ['005930.KS', '계룡건설, 첫 삼성전자 수주 3958억…주가 10%대 급등'],
    ['005930.KS', '접는 폰 기대감이 깨운 FPCB·소재주…삼성전자·삼성전기 뒤에 숨은 탄력주'],
    ['AAPL', '애플·삼성에 부품 팔더니…로봇 타고 주가 19% 껑충 뛴 회사'],
    ['000100.KS', '한미약품, 유한양행 제치고 시총 ‘톱’…10대 제약사 4.8조 증발'],
    ['000150.KS', 'SK하이닉스, 두산 품 가는 SK실트론서 웨이퍼 구매 36% 확대'],
    ['316140.KS', '동양우 5280원, 발행사 동양 우리금융지주 주식 329만주 취득'],
    ['BE', 'LS일렉트릭, 블룸에너지 타고 질주 ... 누적 수주 5억弗 돌파'],
    ['005940.KS', 'NH투자증권 "현대모비스, 분기 영업익 1조 시대 개막"'],
    ['006800.KS', "[리포트 브리핑]CJ대한통운, '성장과 주주환원' 목표가 120,000원 - 미래에셋증권"],
    ['WFC', '웰스파고, Viper Energy 투자의견 ‘비중확대’ 유지…목표주가 61달러→51달러 하향'],
    ['BAC', '뱅크오브아메리카가 선정한 2027년 생명과학 도구·진단주 6선'],
    // 같은 이름의 운동팀 이야기
    ['036570.KS', 'NC 김주원, 10년 310억...KBO 최고액 새로 썼다'],
    ['003550.KS', '창원 LG, KCC에 90-86 승…5연승 질주'],
    ['015760.KS', "'우스만·쇼 33점' 한국전력, 우리카드 완파하고 남자배구 1위로"],
    ['067160.KQ', 'SOOP, 또 한번 범실에 발목'],
    ['067160.KQ', 'SOOP, 흥국생명에 1-3 패배'],
    ['067160.KQ', '더이상 셧아웃은 없다···SOOP, 흥국생명 격파하고 시즌 3승 조준'],
    ['067160.KQ', '경기 지켜보는 SOOP 감독 [포토]'],
    // 개인의 사생활을 다룬 제목(이름은 뺐다)
    ['067160.KQ', 'SOOP 버튜버 반캠 해프닝 & 실물 얼굴 빨간약 관심..프로필 정보까지'],
    ['005930.KS', "'삼성전자 부장♥' 방송인, 남편보다 잘 번다더니…드레스만 7벌"],
    ['000150.KS', "'두산家 5세와 열애설' 났었는데…이별 노래에 설원 질주"],
    // 이 회사가 앞에 나와도 까닭이나 상대로만 나온 제목
    ['003550.KS', "삼성·LG 양산 승부수 꺼내자 사피엔반도체 호가창 '기지개'…마이크로 LED '수율 장벽' 넘나"],
    ['032830.KS', '[2026 행동주의 분석] 삼성생명 지분 팔라는 요구에…이마트의 영구채 해법'],
    ['030200.KS', '“AIDC는 KT에 밀리고 배당은 꼴찌…SK텔레콤 목표가 11만원, 앤트로픽 5.3조에 달렸다”'],
    ['UBER', '우버와 로봇택시 계약을 체결한 후 리비안 주식을 주목해야 하는 이유'],
  ])('%s: %s', (symbol, title) => expect(aboutOther(symbol, title)).toBe(true));

  it.each([
    // 함께 나열한 제목
    ['000660.KS', "[특징주] 삼성전자·SK하이닉스, 美 반도체주 반등에 '강세'"],
    ['000660.KS', '코스피 5200선 회복…삼성전자 웃고 SK하이닉스 울었다'],
    // 운동 낱말과 겹쳐 보이지만 이 회사 이야기인 제목
    ['034730.KS', '최태원·노소영 9년 소송 마침표…SK 지배구조 불확실성 제거'],
    ['000720.KS', '현대건설, 넥스트레이드서 8%대 급등'],
    ['NKE', '듀랜트 버리고 르브론까지 압박하는 나이키…미래 농구시장 지배권 놓고 전쟁'],
    ['067160.KQ', "SOOP, 통합 마케팅 브랜드 '수피어' 출범…그룹 광고 역량 결집"],
    // 경영자의 일이 회사에 영향을 준 제목과, 사생활 낱말과 겹쳐 보이는 제목
    ['034730.KS', 'SK 최태원 회장 이혼 소송 9년 만에 확정! 대법원, 전처에 9,440억 원 지급 판결'],
    ['NVDA', '불륜 대가 이 정도인가…S&P 강등이 벗겨낸 엔비디아의 민낯'],
    ['015760.KS', '한국전력, 한파경보에 전력 수급 비상 근무'],
    ['META', '메타 스마트안경, 사생활 논란에 촬영 표시등 키운다'],
    ['005930.KS', '삼성전자와 SK하이닉스, 나란히 신고가'],
    ['000660.KS', '삼성전자와 SK하이닉스, 나란히 신고가'],
    ['042700.KS', '미국 기술주 다시 날았다…SK하이닉스·한미반도체에 볕 드나'],
    ['012330.KS', '현대모비스 매수청구 차익에 배당소득세…SKIET도 내년부터'],
    ['402340.KS', 'SK스퀘어 70만원 밑으로…하이닉스 배당 활용해 4조3000억원 이상 환원 계획'],
    ['000660.KS', 'SK하이닉스 13조 투자…한미반도체 수혜 기대'],
    ['AAPL', '[개장전특징주]엔비디아, 브로드컴, 애플'],
    // 증권사 의견의 주인공은 평가받는 회사다
    ['012330.KS', 'NH투자증권 "현대모비스, 분기 영업익 1조 시대 개막"'],
    ['006400.KS', 'DB증권, 삼성SDI 목표주가 84만→70만원'],
    ['NVDA', '골드만삭스, 엔비디아 목표주가 상향'],
    // 해외 소식·까닭·견줄 상대로 나온 회사
    ['181710.KS', "엔비디아 'GPU 직접 소유' 선언…NHN 수혜 기대"],
    ['377300.KS', '코인베이스, 카카오페이와 원화 스테이블코인 사업 협력'],
    ['139480.KS', '[2026 행동주의 분석] 삼성생명 지분 팔라는 요구에…이마트의 영구채 해법'],
    ['017670.KS', 'AIDC는 KT에 밀리고 배당은 꼴찌…SK텔레콤, 앤트로픽에 달렸다'],
    // 합병은 두 회사 모두의 일, 우선주는 같은 회사
    ['096770.KS', 'SKIET, 주총서 SK이노베이션과의 합병안 가결'],
    ['361610.KS', 'SK이노베이션, SKIET 흡수합병 승인…내년 2월 통합 출범'],
    ['001520.KS', '동양우 5280원, 발행사 동양 우리금융지주 주식 329만주 취득'],
    // 그룹 이름이 먼저 나와도 계열사 자신의 기사
    ['247540.KQ', "에코프로 'BBB+' 강등의 나비효과…에코프로비엠 돈 마련도, 주가도 '가시밭길'"],
    ['066570.KS', '“회장님 신년사에 주가도 올랐네요”...LG전자가 과감히 손잡자고 한 기업은'],
  ])('%s 자신의 기사로 둔다: %s', (symbol, title) => {
    expect(companyNewsRule(symbol).matches(title)).toBe(true);
    expect(aboutOther(symbol, title)).toBe(false);
  });

  it('숨기지 않고 맨 뒤로 보내며 표시를 남긴다', () => {
    const other = '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대';
    const list = [other, '삼성전자서비스 채용', '삼성전자, 평택 공장 착공', '삼성전자 공매도 감소'].map(title => ({ title }));
    expect(companyNewsRule('005930.KS').select(list)).toEqual([{ title: '삼성전자, 평택 공장 착공' }, { title: '삼성전자 공매도 감소' }, { title: other, aboutOther: true }]);
  });
});

describe('제목 속 상장사 찾기', () => {
  it('같은 자리에서는 가장 긴 이름을 고르고, 숫자와 붙은 낱말은 회사로 보지 않는다', () => {
    const names = (title: string) => listedMentions(title).map(item => title.slice(item.start, item.end));
    expect(names('LS ELECTRIC·SK 하이닉스, 신고가')).toEqual(['LS ELECTRIC', 'SK 하이닉스']);
    expect(names('OPEC, 하루 100만 배럴 증산…S-Oil 하락')).toEqual(['S-Oil']);
  });

  it('비정상적으로 긴 제목에서도 멈추지 않는다', () => {
    const started = performance.now();
    for (const piece of ['삼성전자, ', '한국 ', '에 속 ', '"', '… ', '[특징주] ']) companyNewsRule('005930.KS').select([{ title: piece.repeat(20000) + '삼성전자' }]);
    for (const piece of ['Snap ', '(A) stock ', 'vs a: ', 'is a b ', 'form 4 for ', '$1 in ', 'price ', '12-month price target '])
      for (const source of ['Yahoo Finance', 'Traders Union']) companyNewsRule('SNAP').select([{ title: piece.repeat(20000) + 'Snap CEO', source }, { title: 'Snap CEO ' + piece.repeat(20000), source }]);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('화면 코드가 쓰는 이름 규칙은 종목 목록 전체를 끌어오지 않는다', () => {
    expect(readFileSync('src/lib/companyNewsIdentity.ts', 'utf8')).not.toMatch(/stock-catalog|companyNewsRule|storedIndustry|from '.*usNewsNames'/);
  });
});
