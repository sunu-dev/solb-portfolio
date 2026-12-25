import { describe, expect, it } from 'vitest';
import type { ContentBlock } from '@anthropic-ai/sdk/resources/messages';
import snapshot from '../../public/stock-catalog.json';
import { fetchedArticleEvidence } from '@/lib/assistantArticleSources';
import type { AssistantEvidencePacket } from '@/lib/assistantEvidence';
import { assessAssistantNews, newsCompanyMatches } from '@/lib/assistantNewsAssessment';
import { companyName, companyNewsRule, listedMentions, usCompanyNames } from '@/lib/companyNewsRule';
import { usNewsNames, usPressNames } from '@/lib/usNewsNames';

// 제목은 대부분 2026-12-25에 모은 이레치 뉴스 검색 결과에 실제로 있던 것이다.
const matching = (symbol: string, titles: string[]) => titles.filter(companyNewsRule(symbol).matches);
const verdict = (symbol: string, title: string) => { const rule = companyNewsRule(symbol); return !rule.matches(title) ? '아님' : rule.aboutOther(title) ? '남' : '이 회사'; };

describe('미국 회사를 흔히 쓰는 이름으로 찾는다', () => {
  it.each([
    ['AMD', ['AMD 주가', '"AMD"'], ['AMD 주가 큰 폭 하락 마감 475달러 선으로 후퇴', 'US markets today: Nvidia, AMD and other AI shares tumble up to 8%']],
    ['IBM', ['IBM 주가', '"IBM"'], ['IBM, 어닝서프라이즈에도 주가 하락…"주가 이미 너무 올랐다"', '“양자컴퓨팅 임금님은 벌거벗었다”…아이온큐·리게티·IBM의 현주소는']],
    ['DELL', ['델 테크놀로지스 주가', '"Dell Technologies"'], ['델 테크놀로지스 AI 수주 1320억 달러 기록', '[오늘장 특징주]델, 포드, 엔비디아', '[美특징주]델, 러셀 톱 50 편입 소식에 2% 상승']],
    ['KO', ['코카콜라 주가', '"The Coca-Cola Company"'], ['코카콜라, 산타 앞세워 겨울 공략…주가는 이익보다 더 올라', 'Coca-Cola to refranchise its India bottler']],
    ['MMM', ['3M 주가', '"3M Company"'], ['3M, 과불화화합물 소송 합의', '3M names new finance chief']],
    ['BP', ['BP 주가', '"BP"'], ['BP, 북해 유전 지분 매각', 'BP to cut 5% of its workforce']],
    ['A', ['애질런트 주가', '"Agilent"'], ['애질런트 테크놀로지스, 4분기 실적 발표', 'Agilent raises outlook']],
    ['LULU', ['룰루레몬 주가', '"lululemon athletica"'], ['룰루레몬 주가 고점 대비 82% 하락…운동화 접는다', 'Truist, 룰루레몬 투자의견 ‘매도’ 유지…사업 회복 일정에 의문']],
    ['SPCX', ['스페이스X 주가', '"SpaceX"'], ['스페이스X 주가 155.15달러 마감', 'SpaceX lands Starship for the second time']],
    ['ANT', ['앤트로픽 주가', '"Anthropic"'], ['앤트로픽 사상 최고 종가', 'Anthropic Overtakes Meta Ahead of Nasdaq 100 Inclusion']],
  ])('%s', (symbol, queries, titles) => {
    expect(companyNewsRule(symbol).queries).toEqual(queries);
    expect(matching(symbol, titles)).toEqual(titles);
  });

  it('띄어 쓴 이름은 붙여 쓴 것도, 종목 표기는 달러·거래소 기호가 붙은 것도 알아본다', () => {
    expect(matching('RKLB', ['로켓랩, 이리듐 인수 완료', '로켓 랩 주가 반등'])).toHaveLength(2);
    expect(matching('CRCL', ['서클($CRCL), 스테이블코인 준비금 공개', '이튼(ETN.N) 실적'])).toEqual(['서클($CRCL), 스테이블코인 준비금 공개']);
    expect(matching('ETN', ['이튼(ETN.N) 실적'])).toHaveLength(1);
  });

  it.each([
    ['DELL', ['신형 모델 주가 방어', '델 몬테 파산 신청', '레오나르도 델 토로 감독 신작']],
    ['MMM', ['3m 높이 파도에 여객선 결항', '하루 8 m, 3 m 간격']],
    ['BP', ['연준, 25bp 인하', '금리 25 bp 인하 전망']],
    ['IBM', ['Lawmakers ibm']],
    ['SYY', ['시스코, AI 인프라 수주 증가']],
    ['NICE', ['나이스신용평가, 케이프證 신용도 전망 강등', '나이스, 최대주주 변경']],
    ['EQT', ['EQT, 국내 기업 인수 검토']],
    ['NDAQ', ['나스닥, 사상 최고치 마감', 'Nasdaq closes at a record']],
    ['SPGI', ['S&P, 엔비디아 신용등급 강등']],
    ['DOW', ['다우 1% 상승 마감', 'Dow drops 300 points']],
    ['NWSA', ['Latest News on the Fed']],
    ['CIEN', ['토요타 시에나 하이브리드 출시']],
    ['XYZ', ['비트코인 블록 보상 감소']],
    ['CRCL', ['독서 서클 회원 모집', '트래픽 서클 개편']],
    ['RTX', ['엔비디아 RTX 5090 품귀']],
    ['UPS', ['데이터센터 UPS 배터리 화재']],
    ['PNC', ['우즈 부자, PNC 챔피언십 출전']],
    ['RDW', ['레드와이어, 병원 해킹 뒤 금전 갈취']],
    ['APA', ['호주 APA그룹 주가 1.77% 상승 마감']],
    ['QNT', ['퀀티넘 인베스트먼트, 새 펀드 출시']],
    ['SONY', ['소니 파이낸셜 그룹, 전일 대비 3.60% 오른 149.8엔 마감']],
    ['TGT', ['골드만삭스, 엔비디아 타깃 주가 상향']],
  ])('같은 글자지만 다른 것을 가리키는 제목은 세지 않는다: %s', (symbol, titles) => {
    expect(matching(symbol, titles)).toEqual([]);
  });

  it('흔한 낱말이기도 한 이름은 회사 이름이 올 자리에 있을 때만 센다', () => {
    expect(matching('CRCL', ['서클 주가 반토막…스테이블코인 경쟁 심화', '서클, 유럽 사업 확장', 'Circle shares jump after USDC growth'])).toHaveLength(3);
    expect(matching('XYZ', ['블록, 비트코인 결제 확대', '[특징주] 블록↓'])).toHaveLength(2);
    expect(matching('F', ['포드의 AI 산업 진출이 주가를 4년 만에 최고치로 끌어올렸다'])).toHaveLength(1);
    expect(matching('MP', ['미중 갈등에 들썩인 희토류주…MP·USAR 급등', 'MP3 플레이어 다시 인기'])).toHaveLength(1);
    expect(matching('USAR', ['미중 갈등에 들썩인 희토류주…MP·USAR 급등', '주가 MP머터리얼즈·USA레어어스 강세… 유니온·고려아연도 관심 가져라'])).toHaveLength(2);
    // 바로 뒤가 투자의견·목표주가면 어디에 있어도 그 종목이다.
    expect(matching('HSY', ['UBS, Hershey 투자의견 ‘중립’ 유지…목표주가 175달러→178달러 상향'])).toHaveLength(1);
    expect(matching('COHR', ['로젠블라트, Coherent Corp 투자의견 ‘매수’ 유지'])).toHaveLength(1);
    expect(matching('CCL', ['골드만삭스, 실적 호조에 카니발 목표주가 40달러로 상향', 'UBS, Carnival Corp 투자의견 ‘매수’ 유지', '리우 카니발 관광객 역대 최다'])).toHaveLength(2);
    expect(matching('TGT', ['Target Corp. names new finance chief', 'Fed holds its inflation target'])).toEqual(['Target Corp. names new finance chief']);
    // 주가를 조작했다는 말은 주가 소식이 아니다.
    expect(matching('XYZ', ['코인 블록 주가조작 의혹'])).toEqual([]);
  });

  it('영어 기사도 회사가 흔히 불리는 이름으로 찾고 알아본다', () => {
    const english = (symbols: string[]) => symbols.map(symbol => companyNewsRule(symbol).queries[1]);
    expect(english(['HAL', 'JCI', 'CLX', 'BA', 'SO', 'NIO', 'ZM'])).toEqual(['"Halliburton"', '"Johnson Controls"', '"Clorox"', '"Boeing"', '"The Southern Company"', '"NIO"', '"Zoom Communications"']);
    // 날마다 쓰는 상표만으로 찾으면 할인·매장 이야기에 회사 소식이 묻힌다. 알아볼 때는 상표도 회사 이름이다.
    expect(english(['LOW', 'BBY', 'PYPL', 'Z', 'KR'])).toEqual(['"Lowe\'s Companies"', '"Best Buy Co."', '"PayPal Holdings"', '"Zillow Group"', '"The Kroger Co."']);
    expect(matching('KR', ['Kroger taps 20-year Walmart veteran as chief merchandising officer', 'New Kroger Marketplace brings beauty zone and sushi'])).toHaveLength(2);
    expect(matching('CAG', ['Retirees Who Held Campbell’s and Conagra for a Decade Lost Half', 'Conagra selling Canadian tomato business'])).toHaveLength(2);
    expect(matching('SO', ['How Many Shares of Alliant Energy, Southern Company or WEC Energy Pay $1,000 a Month in Dividends?'])).toHaveLength(1);
    expect(matching('NIO', ['Nio deliveries rise 20% in December', 'NIO, ES9 출시'])).toHaveLength(2);
    // 사람 이름이나 흔한 낱말이기도 하면 회사 이름 다음에 올 말이 있을 때만 센다.
    expect(matching('TSN', ['Tyson stock falls as beef costs rise', 'Mike Tyson to return to the ring'])).toEqual(['Tyson stock falls as beef costs rise']);
    expect(matching('LCID', ['Lucid shares slide after recall', 'Lucid dreams and how to have them'])).toEqual(['Lucid shares slide after recall']);
  });

  it.each([
    ['DJT', "Experts say Trump's plan to license Patriot missiles for Ukraine could take years"],
    ['DUK', 'Prepping for the Duke’s Mayo Bowl at Bank of America Stadium on Dec. 26'],
    ['MSI', "Motorola's new foldable phone leaks"],
    ['PWR', "Quanta's AI server revenue climbs"],
    ['QSR', 'Restaurant sales rise for a third month'],
    ['MTCH', 'Match starts at 7pm in Houston'],
    ['HONA', 'Honeywell raises full-year outlook'],
    ['ABAT', 'North American battery plants cut jobs'],
    ['KELYA', 'Kelly says rate cuts can wait'],
    ['MMM', 'David Duffield sells $17.3M in Workday stock'],
  ])('등록 이름을 줄여 다른 것을 뜻하게 된 이름은 쓰지 않는다: %s', (symbol, title) => {
    expect(companyNewsRule(symbol).matches(title)).toBe(false);
  });

  it.each([
    ['DAVE', '"Dave Inc."', ['Dave Inc. raises 2026 guidance', 'Dave stock jumps 9%'], ['Dave Chappelle announces 2027 tour']],
    // 이름만으로 찾아도 이 회사 기사가 많이 나오는 곳은 이름만으로 찾는다.
    ['LMND', '"Lemonade"', ['Lemonade shares jump after earnings beat', 'SoFi vs. Lemonade: AI Claims Bots vs. 56% Lending Contribution Margins'], ["Rep. Cavitt's Lemonade Stand Bill Heading to Governor's Desk", '11 Dry January Drinks: Soda, Lemonade, Kombucha, and More']],
    ['WAT', '"Waters Corporation"', ['Waters Corporation names new finance chief'], ['Waters recede after flooding in Kerala']],
    ['CIA', '"Citizens, Inc."', ['Citizens, Inc. reports third-quarter results'], ['Citizens urged to conserve water']],
    // 언론의 Quantum은 양자컴퓨터이고, 이름이 비슷한 회사도 있다.
    ['QMCO', '"Quantum Corp"', ["What's Going On With Quantum Corp Stock?"], ['Why D-Wave Quantum Stock Popped Today', 'Qtonic Quantum Corp Releases The Quantum Almanac 2027-2028', 'D-Wave Quantum 임원, 보통주 4,920달러어치 매도']],
    ['BPOP', '"Popular, Inc."', ['Popular, Inc. raises dividend', 'Popular Inc raises dividend'], ['The Most Popular Stock on Robinhood']],
    ['FOX', '"Fox Corp"', ['웰스파고, Fox Corp 투자의견 ‘중립’ 유지'], ['Fox News 앵커 교체', 'Red Fox spotted downtown']],
  ])('등록 이름이 흔한 낱말이거나 사람 이름이면 Inc·Corp까지 붙여 찾고, 회사 이름이 올 자리에서만 센다: %s', (symbol, query, own, others) => {
    expect(companyNewsRule(symbol).queries[1]).toBe(query);
    expect(matching(symbol, [...own, ...others])).toEqual(own);
  });

  it('영어로 찾는 말은 그 회사 이름으로도 알아본다', () => {
    expect(matching('TMC', ['The Metals Company stock jumps on permit'])).toHaveLength(1);
    expect(matching('BALL', ['Ball Corp names new finance chief'])).toHaveLength(1);
    expect(matching('EXPD', ['Expeditors reports third-quarter earnings'])).toHaveLength(1);
  });

  it('미국에도 상장한 국내 회사는 국내 종목과 같은 규칙을 쓴다', () => {
    for (const [us, home] of [['KT', '030200.KS'], ['KEP', '015760.KS'], ['PKX', '005490.KS'], ['SKHY', '000660.KS'], ['WYHG', '900340.KQ']])
      expect(companyNewsRule(us).queries).toEqual(companyNewsRule(home).queries);
    expect(matching('KT', ['KT, AI 경쟁자도 고객으로 동맹 전환', 'KT&G, 출소자 사회 복귀 돕는다'])).toEqual(['KT, AI 경쟁자도 고객으로 동맹 전환']);
    expect(matching('KEP', ['한전, 전기요금 동결'])).toHaveLength(1);
  });

  it('우선주·워런트·유닛은 같은 회사의 보통주를 따른다', () => {
    expect(companyNewsRule('METAM').queries).toEqual(companyNewsRule('META').queries);
    expect(companyNewsRule('SATS').queries).toEqual(companyNewsRule('ASST').queries);
    // 이름뿐 아니라 보통주에 정해 둔 규칙도 따른다(전략이라는 낱말만 있는 기사, 주인공 가리기).
    expect(matching('STRC', ['스트래티지, 비트코인 추가 매수', "Trump's Tariff Strategy Faces Test"])).toEqual(['스트래티지, 비트코인 추가 매수']);
    expect(verdict('GOOGM', '구글, 검색 광고 소송 합의')).toBe('이 회사');
    expect(usCompanyNames('GOOGM')).toEqual(usCompanyNames('GOOGL'));
    // 이름이 비슷한 다른 회사(칼라일 컴퍼니스)가 아니라 증권을 낸 회사를 따른다.
    expect(companyNewsRule('CGABL').queries).toEqual(['칼라일 주가', '"Carlyle Group"']);
    // 보통주를 찾지 못하면 증권의 종류만 뗀다.
    expect(companyNewsRule('AACOU').queries).toEqual(['어보니 애퀴지션 주가', '"어보니 애퀴지션"']);
    // 인수 목적 회사는 이름 앞부분이 같은 다른 회사(양자컴퓨터 회사 인플렉션)를 따르지 않는다.
    expect(companyNewsRule('IPFXU').queries[0]).toBe('인플렉션 PT 애퀴지션 VI 주가');
    // 언론 이름을 정해 둔 종목은 우선주여도 그 이름을 쓴다.
    expect(companyNewsRule('BBD').queries[0]).toBe('방쿠 브라데스쿠 주가');
  });

  it('잘 알려지지 않은 회사는 등록 이름으로 찾고, 영문 이름에 붙은 증권 설명은 뗀다', () => {
    expect(companyNewsRule('BFAM').queries).toEqual(['Bright Horizons Family Solutions 주가', '"Bright Horizons Family Solutions"']);
    expect(companyNewsRule('APXC').queries[0]).toBe('Apex Critical Metals 주가');
    // 이름이 종목 코드와 같으면 우리말로는 그대로, 영어로는 Inc까지 붙여 찾는다.
    expect(companyNewsRule('PTC').queries).toEqual(['PTC 주가', '"PTC Inc."']);
    expect(companyNewsRule('ZZZZ').queries).toEqual(['ZZZZ 주가', '"ZZZZ"']);
    // 종목 목록의 우리말 이름은 쓰지 않는다: 언론의 릴라이언스는 인도 회사다.
    expect(matching('RS', ['릴라이언스, 인도 통신 요금 인상', 'Reliance raises steel prices'])).toEqual(['Reliance raises steel prices']);
  });

  it('화면에 쓰는 이름은 그대로다', () => {
    expect(['AMD', 'DELL', 'KO', 'A', 'LULU', 'ANT', 'KT'].map(companyName)).toEqual(['AMD', '델', 'The Coca-Cola Company', 'Agilent Technologies, Inc.', 'lululemon athletica inc.', 'ANT', 'KT Corporation']);
  });
});

describe('미국 회사가 주인공인 기사', () => {
  it.each([
    // 이름표에 넣은 회사가 주인공이면 다른 회사 기사로 본다
    ['AMZN', '[美특징주]비스트라, 아마존과 차세대 원전 공동개발 추진…주가 급등', '남'],
    ['VST', '[美특징주]비스트라, 아마존과 차세대 원전 공동개발 추진…주가 급등', '이 회사'],
    ['BRK.B', '델타항공, 버크셔 해서웨이 지분 확대 소식에 상승세', '남'],
    ['WMT', '[美특징주]WSJ “크로거, 월마트 출신 임원 영입 추진”…점유율 기대↑', '남'],
    ['GS', '골드만삭스 호평에 제너럴모터스 7%대 급등 마감', '남'],
    ['SPCX', '아주IB투자 주가 19% 급등…스페이스X 스타십 성공, 투자수익으로 이어질까', '남'],
    // 남의 회사를 평가한 증권사·은행·신용평가사
    ['TFC', '다나허, 바이오프로세싱 수요 회복에 성장 기대...\'매수\' 개시-트루이스트', '남'],
    ['DB', '도이체방크 "S&P500 기업 자사주 매입, 올해 1.2조 달러로 사상 최대 전망"', '남'],
    ['TFC', '트루이스트, 4분기 순이익 증가', '이 회사'],
    ['IT', '가트너가 찍은 韓 기업…LG씨엔에스 ‘불기둥’', '남'],
    // 다른 회사가 먼저 나와도 이 회사 주가가 움직였다
    ['ADSK', '앤트로픽, 3D 설계 AI 공개에 오토데스크·시놉시스 주가 하락', '이 회사'],
    ['SNPS', '앤트로픽, 3D 설계 AI 공개에 오토데스크·시놉시스 주가 하락', '이 회사'],
    ['VKTX', '애브비, 中 비만약 후보물질 도입에 바이킹 테라퓨틱스 27% 급락', '이 회사'],
    ['AVGO', '미 하원 반도체 통제 법안 통과; 엔비디아와 AMD 5% 하락, TSMC와 브로드컴 3% 이상 하락', '이 회사'],
    ['ANT', '코어위브 밀어내고 나스닥100 입성했지만…앤트로픽·네오클라우드 동반 약세', '이 회사'],
    // 이 회사의 물건이나 지분을 사거나, 이 회사에 투자했다
    ['NVDA', '스페이스X, 내년 엔비디아 칩 334조원 규모 매입 전망', '이 회사'],
    ['DAL', '버크셔 해서웨이, 델타항공 지분 10.6% 확보…항공주 투자 확대', '이 회사'],
    ['WOLF', "마이크론, 울프스피드에 6억달러 베팅…HBM '방열·美거점' 동시 선점", '이 회사'],
    // 이 회사가 까닭으로만 나왔다
    ['MU', '울프스피드 주가 36.7% 급등, 마이크론 6억 달러 협력의 조건', '남'],
    ['NVDA', "엔비디아 AI칩 334조원어치 구매 전망에…스페이스X 주가 '들썩'", '남'],
    // 여러 회사를 이름만 나열했다
    ['COIN', '화요일 주목받은 주식: 스트래티지, MP 머티리얼즈, 코히런트, 코인베이스 및 비트마인', '이 회사'],
    ['BMNR', '화요일 주목받은 주식: 스트래티지, MP 머티리얼즈, 코히런트, 코인베이스 및 비트마인', '이 회사'],
    ['CCL', '금요일 주목해야 할 주식: 마이크론, 카니발, 나이키 등 5종목', '이 회사'],
    // 금액은 회사 이름(3M)이 아니다
    ['RKLB', '$3M 규모 계약 발표, 로켓랩 신사업 첫 성과', '이 회사'],
    // 영어 제목은 주인공을 앞에 두지 않는다
    ['ASTS', 'AT&T, T-Mobile and Verizon Pick AST SpaceMobile for Satellite Coverage Partnership', '이 회사'],
  ])('%s: %s → %s', (symbol, title, expected) => expect(verdict(symbol, title)).toBe(expected));

  it('제목 속 미국 회사의 약자는 우리말 제목에 대문자로 적힌 것만 찾는다', () => {
    const symbols = (title: string) => listedMentions(title).flatMap(item => item.symbols);
    expect(symbols('IBM·3M, 배당 확대')).toEqual(['IBM', 'MMM']);
    expect(symbols('높이 3m 파도, 금리 25 bp 인하')).toEqual([]);
    expect(symbols('3M and HPE raise dividends')).toEqual([]);
  });
});

it('아주 긴 제목에서도 멈추지 않는다', () => {
  const started = performance.now();
  for (const piece of [', 가', '·가 ', ' 및 ', ', AMD', ' 서클'])
    for (const symbol of ['AMD', 'CRCL']) companyNewsRule(symbol).select([{ title: `엔비디아, AMD·서클${piece.repeat(20000)}` }]);
  expect(performance.now() - started).toBeLessThan(3000);
});

describe('이름표', () => {
  const stocks = new Map(snapshot.stocks.map(stock => [stock.symbol, stock]));

  it('모든 종목이 종목 목록에 있는 미국 회사다', () => {
    const symbols = [...new Set(usPressNames().map(([symbol]) => symbol))];
    expect(symbols.length).toBeGreaterThan(600);
    expect(symbols.filter(symbol => symbol !== 'BRK.B' && (!stocks.has(symbol) || /\.K[SQ]$/.test(symbol) || 'isEtp' in stocks.get(symbol)!))).toEqual([]);
  });

  it('한 이름은 한 회사만 가리키고, 국내 상장사 이름과 겹치지 않는다', () => {
    const plain = (name: string) => name.replace(/\s+/g, '').toLowerCase();
    const owners = new Map<string, Set<string>>();
    for (const [symbol, name] of usPressNames()) owners.set(plain(name), (owners.get(plain(name)) ?? new Set()).add(symbol));
    const classes = new Set(['GOOGL,GOOG', 'FOXA,FOX', 'NWSA,NWS', 'Z,ZG']);
    expect([...owners].filter(([, symbols]) => symbols.size > 1 && !classes.has([...symbols].join()))).toEqual([]);
    expect(snapshot.stocks.filter(stock => /\.K[SQ]$/.test(stock.symbol) && owners.has(plain(stock.description)))).toEqual([]);
  });

  it('적어 둔 이름은 모두 그 회사 기사로 알아본다', () => {
    expect(usPressNames().filter(([symbol, name]) => verdict(symbol, `${name}, 4분기 실적 발표`) !== '이 회사')).toEqual([]);
  });

  it('ETF와 국내 종목에는 미국 회사 이름을 주지 않는다', () => {
    expect([usCompanyNames('SOXL'), usCompanyNames('005930.KS'), usNewsNames('ZZZZ')]).toEqual([undefined, undefined, undefined]);
  });
});

describe('주비가 기사 본문에서 미국 회사를 알아본다', () => {
  const packet = (symbol: string): AssistantEvidencePacket => ({ version: 1, symbol, subjectName: companyName(symbol), companyNames: usCompanyNames(symbol), period: '1d', checkedAt: '2026-12-25T16:00:00Z', comparisons: [], evidence: [], gaps: [] });

  it.each([
    ['KO', '코카콜라는 산타를 앞세운 겨울 광고를 시작했다.'], ['DELL', '델 테크놀로지스가 러셀 톱 50에 들어갔다.'], ['MMM', '3M이 배당을 늘리기로 했다.'], ['A', '애질런트의 분기 매출이 늘었다.'], ['KT', 'KT가 새 요금제를 내놨다.'],
  ])('%s', (symbol, text) => {
    expect(newsCompanyMatches(packet(symbol), text)).toBe(true);
    expect(newsCompanyMatches(packet('INTC'), text)).toBe(false);
  });

  it('시황 기사 속 한 문장이 이 회사 주가를 설명해도 알아본다', () => {
    const text = '뉴욕 증시는 성탄절을 앞두고 거래가 줄어든 가운데 혼조로 마감했다. 코카콜라 주가는 겨울 판매 실적 기대에 2% 상승했다. 에너지 업종은 국제 유가가 내리며 약세를 보였고 거래량은 평소보다 적었다.';
    const wrap = (symbol: string): AssistantEvidencePacket => ({ ...packet(symbol), price: { symbol, label: companyName(symbol), day: '2026-12-24', baselineDay: '2026-12-23', at: '2026-12-24T18:00:00Z', price: 100, changePercent: 2, currency: 'USD' },
      evidence: [{ id: 'A1', kind: 'article', scope: 'market', title: '뉴욕 증시, 성탄절 앞두고 혼조 마감', text, url: 'https://www.yna.co.kr/view/fixture', publisher: '연합뉴스', publishedAt: '2026-12-24', checkedAt: '2026-12-25T00:00:00Z' }] });
    expect(assessAssistantNews(wrap('KO')).drivers).toEqual([{ sourceId: 'A1', passage: '코카콜라 주가는 겨울 판매 실적 기대에 2% 상승했다.' }]);
    expect(assessAssistantNews(wrap('PEP')).drivers).toEqual([]);
  });

  it('본문에서는 흔한 영어 낱말인 이름을 쓰지 않는다', () => {
    expect(newsCompanyMatches(packet('V'), 'New visa rules for skilled workers')).toBe(false);
    expect(newsCompanyMatches(packet('TGT'), 'The bank raised its price target on the chip maker')).toBe(false);
    expect(newsCompanyMatches(packet('XYZ'), 'Lawmakers block the merger')).toBe(false);
  });

  it('우리말 기사가 모자랄 때 영어 기사로 채우는 곳은 미국 회사뿐이다', () => {
    expect(['MU', 'AMD', 'BRK.B', 'STRC', 'ANT'].map(symbol => companyNewsRule(symbol).fillsWithEnglish)).toEqual([true, true, true, true, true]);
    // 국내 회사, 미국에도 상장한 국내 회사, 미국 ETF, 지수.
    expect(['005930.KS', 'KT', 'WYHG', 'JEPI', '^GSPC'].filter(symbol => companyNewsRule(symbol).fillsWithEnglish)).toEqual([]);
  });

  it('우리말로 쓴 기사도 그 회사 기사로 받는다', () => {
    const body = 'Published 2026-12-25\n' + '코카콜라 주가가 25일 겨울 판매가 늘 것이라는 기대에 상승했다. 회사는 산타를 앞세운 겨울 광고를 시작했고, 지역 병입 사업의 지분을 넘기는 절차도 이어 가고 있다고 밝혔다. '.repeat(4);
    const blocks = [{ type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://www.hankyung.com/article/202612251234', content: { title: '코카콜라 주가, 겨울 판매 기대에 상승', source: { type: 'text', data: body } } } }] as unknown as ContentBlock[];
    const priced = (symbol: string): AssistantEvidencePacket => ({ ...packet(symbol), price: { symbol, label: companyName(symbol), day: '2026-12-25', baselineDay: '2026-12-24', at: '2026-12-25T15:00:00Z', price: 100, changePercent: 1, currency: 'USD' } });
    expect(fetchedArticleEvidence(blocks, priced('KO'), Date.parse('2026-12-25T16:00:00Z'))).toMatchObject([{ scope: 'company' }]);
    expect(fetchedArticleEvidence(blocks, priced('PEP'), Date.parse('2026-12-25T16:00:00Z'))).toEqual([]);
  });
});
