import { STOCK_KR } from '@/config/constants';

export const COMPANY_NEWS_ALIASES: Record<string, string[]> = {
  '340810.KQ': ['시선AI', '시선 AI', '시선에이아이', '시선 에이아이'],
  MU: ['마이크론', 'Micron', 'Micron Technology', '마이크론 테크놀로지'],
  '005930.KS': ['삼성전자', 'Samsung Electronics'],
  MSFT: ['마이크로소프트', 'Microsoft'],
  NVDA: ['엔비디아', 'Nvidia'],
  AAPL: ['애플', 'Apple'],
  GOOGL: ['알파벳', 'Alphabet', '구글', 'Google'],
  GOOG: ['알파벳', 'Alphabet', '구글', 'Google'],
  META: ['메타', 'Meta Platforms', 'Facebook'],
  AMZN: ['아마존', 'Amazon'],
  TSLA: ['테슬라', 'Tesla'],
};
/**
 * 거래소에 등록된 이름과 기사에서 쓰는 이름이 다른 회사. 첫 이름에 '주가'를 붙여 검색하고, 기사가 없으면 둘째 이름만으로 한 번 더 찾는다.
 * 2026-12-24에 이름마다 사흘치를 검색해 맞는 기사가 많이 나오는 순서로 뒀다(NAVER 12건·네이버 30건, 신한지주 5건·신한금융 20건, SK아이이테크놀로지 11건·SKIET 35건).
 * 질문 속 종목 인식(assistantSubject)에는 쓰지 않는다: SKT·KAI는 미국 종목 코드이기도 하다.
 */
export const PRESS_NAMES: Record<string, string[]> = {
  '035420.KS': ['네이버', 'NAVER'], '361610.KS': ['SKIET'], '161390.KS': ['한국타이어'], '005490.KS': ['POSCO홀딩스', '포스코홀딩스', '포스코'],
  '086790.KS': ['하나금융'], '055550.KS': ['신한금융', '신한금융지주'], '316140.KS': ['우리금융'], '138040.KS': ['메리츠금융지주', '메리츠금융'],
  '138930.KS': ['BNK금융'], '175330.KS': ['JB금융'], '139130.KS': ['iM금융'], '024110.KS': ['기업은행', 'IBK기업은행'],
  '015760.KS': ['한국전력', '한전'], '036460.KS': ['한국가스공사', '가스공사'], '010120.KS': ['LS ELECTRIC', 'LS일렉트릭', 'LS일렉'], '010950.KS': ['S-Oil', '에쓰오일'],
  '017670.KS': ['SK텔레콤', 'SKT'], '096770.KS': ['SK이노베이션', 'SK이노'], '373220.KS': ['LG에너지솔루션', 'LG엔솔'], '051900.KS': ['LG생활건강', 'LG생건'],
  '064400.KS': ['LG씨엔에스', 'LG CNS'], '005830.KS': ['DB손해보험', 'DB손보'], '012450.KS': ['한화에어로스페이스', '한화에어로'], '047810.KS': ['한국항공우주', 'KAI'],
  '036570.KS': ['NC', '엔씨소프트', '엔씨'], '053210.KS': ['KT스카이라이프'], '079160.KS': ['CJ CGV', 'CGV'],
  '041510.KQ': ['에스엠', 'SM엔터테인먼트', 'SM엔터'], '035900.KQ': ['JYP Ent.', 'JYP엔터테인먼트', 'JYP엔터', 'JYP'], '122870.KQ': ['와이지엔터테인먼트', 'YG엔터테인먼트', 'YG엔터', 'YG'],
  '173940.KQ': ['에프엔씨엔터', 'FNC엔터테인먼트', 'FNC엔터'], '036030.KQ': ['케이티알파', 'KT알파'], '010580.KS': ['SM벡셀', '에스엠벡셀'], '010780.KS': ['IS동서', '아이에스동서'],
  '078130.KQ': ['에스엠국일', 'SM국일'],
};
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 이름 뒤에 바로 붙어도 이름이 끝난 것으로 보는 말(조사). 그 밖의 말이 붙으면 다른 회사다(삼성전자 ≠ 삼성전자서비스, 현대차 ≠ 현대차證). */
const NAME_END = '(?=$|[^가-힣A-Za-z0-9證]|(?:은|는|이|가|을|를|의|에|와|과|도|만|에서|에게|으로|로|보다|까지|부터|처럼|마저|조차|에서는|에는|에도|와의|과의)(?:$|[^가-힣A-Za-z0-9]))';
/** 이름 뒤에 띄어 써서 다른 회사나 야구단이 되는 말: LG U+, SK hynix, KT 위즈. */
const OTHER_AFTER = '위즈|트윈스|베어스|이글스|다이노스|U\\+|hynix|ITM';
/**
 * 영문 이름에는 그룹·회장·주식·주가가 붙은 것까지만 같은 회사로 본다. LG·SK·KT는 LG전자·SK하이닉스·KT&G의 앞부분이기도 해서,
 * 2026-12-24에 LG 카드에는 LG전자 기사가, SK 카드에는 SK하이닉스 기사가 나왔다.
 */
export const nameTail = (name: string) => `${/[가-힣]/.test(name) ? '' : '(?!&[A-Za-z])(?:그룹주?|회장|주식|주가)?'}${NAME_END}(?!\\s?(?:${OTHER_AFTER}))`;
const isKorean = (symbol: string) => /\.K[SQ]$/.test(symbol);
/** 미국 회사의 짧은 대문자 이름은 대문자로 적힌 것만 센다: 3m 파도는 3M이 아니고 25 bp는 BP가 아니다. 숫자로 시작하는 이름은 금액의 일부일 수 있다: $17.3M. */
export const namePattern = (name: string, symbol: string) => new RegExp(`(?<![가-힣A-Za-z0-9${/^\d/.test(name) ? '$€£₩.' : ''}])${name.trim().split(/\s+/).map(escape).join('\\s*')}${nameTail(name)}`,
  isKorean(symbol) || name.length > 4 || /[a-z가-힣]/.test(name) ? 'gi' : 'g');

/**
 * 흔한 낱말이기도 한 회사 이름. "대상, 신제품 출시"는 회사지만 "임직원 대상 자기주식 처분"은 아니다.
 * 이런 이름은 제목의 한 마디를 열고, 바로 뒤에 쉼표·가운뎃점·주가처럼 회사 이름 뒤에 오는 말이 있을 때만 회사로 본다.
 */
const WORD_NAMES = new Set(['대상', '신흥', '미래산업', '남성', '채비', '서한', '상보', 'new', '레이', '배럴', '선진', '전방', '나노', '영광', '서산', '신원', '유신', '진영', '태양', '노을', '레몬', '코디', '삼진']);
const OPENS_CLAUSE = /(?:^|[\]),.·…⋯|:"'“‘-])\s*$/;
const FOLLOWS_COMPANY = /^(?:그룹)?\s*(?:[,·:"'“‘…⋯-]|\.\.|\(\d{6}\)|\d[\d,.]*\s?(?:원|%|만|천)|주가|주식(?!\s?시장)|주주|보통주|우선주|지분|자사주|자기주식|목표가|목표주가|회장|부회장|대표|최대주주|사실상|수주|매출|실적|신용등급)/;
/** 제목의 한 마디를 열고, 바로 뒤에 회사 이름 다음에 오는 말이 있는가. */
export const opensAsCompany = (title: string, start: number, end: number) => OPENS_CLAUSE.test(title.slice(0, start)) && FOLLOWS_COMPANY.test(title.slice(end));
/** 제목의 이 자리에 적힌 말이 회사 이름인가. 흔한 낱말과 겹치는 이름만 앞뒤를 따진다. */
export const readsAsCompany = (name: string, title: string, start: number, end: number) => !WORD_NAMES.has(name.toLowerCase()) || opensAsCompany(title, start, end);

/** 가져온 영어 기사가 그 회사 기사인지 알아볼 때만 쓰는 이름이다. 검색어·뉴스 탭 매칭·질문 속 종목 인식은 바꾸지 않는다.
 * 한국어 이름만 있으면 "Broadcom shares jump" 같은 영어 기사를 회사 기사로 알아보지 못해 버린다(2026-11-11 실측).
 * 흔한 영어 단어와 겹치는 이름은 법인명까지 붙인 형태만 쓴다(Block → Block Inc, Snap → Snap Inc). */
export const ENGLISH_ARTICLE_NAMES: Record<string, string[]> = {
  AVGO: ['Broadcom'], AMD: ['Advanced Micro Devices'], NFLX: ['Netflix'], INTC: ['Intel'], QCOM: ['Qualcomm'],
  TSM: ['TSMC', 'Taiwan Semiconductor'], IONQ: ['IonQ'], RGTI: ['Rigetti'], QUBT: ['Quantum Computing Inc'],
  SMCI: ['Super Micro Computer', 'Supermicro'], DELL: ['Dell'], HPQ: ['HP Inc'], CSCO: ['Cisco'], SNOW: ['Snowflake'],
  DDOG: ['Datadog'], MDB: ['MongoDB'], NET: ['Cloudflare'], SHOP: ['Shopify'], SQ: ['Block Inc'], RBLX: ['Roblox'],
  SNAP: ['Snap Inc', 'Snapchat'], LYFT: ['Lyft'], DASH: ['DoorDash'], ZM: ['Zoom Video', 'Zoom Communications'], TWLO: ['Twilio'],
  MSTR: ['MicroStrategy', 'Strategy Inc'], MARA: ['MARA Holdings', 'Marathon Digital'], RIOT: ['Riot Platforms'], ARM: ['Arm Holdings'],
  AMAT: ['Applied Materials'], KLAC: ['KLA Corp', 'KLA Corporation'], LRCX: ['Lam Research'], ASML: ['ASML Holding'], TXN: ['Texas Instruments'],
  GE: ['GE Aerospace', 'General Electric'], BA: ['Boeing'], RTX: ['RTX Corp', 'Raytheon'], LMT: ['Lockheed Martin'],
  XOM: ['Exxon Mobil', 'ExxonMobil'], CVX: ['Chevron'], SHEL: ['Shell plc'], GS: ['Goldman Sachs'], MS: ['Morgan Stanley'],
  C: ['Citigroup'], WFC: ['Wells Fargo'], 'BRK.B': ['Berkshire Hathaway'], UNH: ['UnitedHealth'], LLY: ['Eli Lilly'], PFE: ['Pfizer'],
  MRNA: ['Moderna'], BNTX: ['BioNTech'], JPM: ['JPMorgan'], JNJ: ['Johnson & Johnson'], V: ['Visa Inc'], MA: ['Mastercard'],
  BAC: ['Bank of America'], WMT: ['Walmart'], PG: ['Procter & Gamble'], DIS: ['Disney'], PYPL: ['PayPal'], CRM: ['Salesforce'],
  ORCL: ['Oracle'], IBM: ['International Business Machines'], COST: ['Costco'], SBUX: ['Starbucks'], NKE: ['Nike'], UBER: ['Uber'],
  ABNB: ['Airbnb'], HOOD: ['Robinhood'], COIN: ['Coinbase'], PLTR: ['Palantir'], RIVN: ['Rivian'], LCID: ['Lucid Group', 'Lucid Motors'],
  NIO: ['Nio Inc'], BE: ['Bloom Energy'], BABA: ['Alibaba'], PDD: ['PDD Holdings', 'Pinduoduo'], JD: ['JD.com'],
};
/** 종목 코드 자체가 회사 이름으로 쓰이는 경우. 대문자 그대로일 때만 인정한다(일반 영어 단어와 겹치는 코드는 넣지 않는다). */
const TICKER_IS_THE_NAME = new Set(['AMD', 'IBM', 'ASML']);

export function mentionsCompanyInEnglish(symbol: string, text: string) {
  if (TICKER_IS_THE_NAME.has(symbol) && new RegExp(`(?<![A-Za-z0-9])${escape(symbol)}(?![A-Za-z0-9])`).test(text)) return true;
  return (ENGLISH_ARTICLE_NAMES[symbol] ?? []).some(name => new RegExp(`(?<![A-Za-z0-9])${name.split(/\s+/).map(escape).join('\\s+')}(?![A-Za-z0-9])`, 'i').test(text));
}

/**
 * Search aliases never change the target company. A ticker alone is not an English word match.
 * names는 서버가 정해 준 이름 전부다(미국 회사, usNewsNames.ts). 주어지면 그것만 쓴다. 종목 코드와 같은 이름(AMD, BP)도 이때는 이름으로 센다.
 */
export function companyNewsIdentity(symbol: string, storedName?: string | readonly string[], requestedQuery?: string, names?: readonly string[]) {
  const requestedName = requestedQuery?.replace(/\s+주가$/, '').trim();
  const storedNames = [storedName ?? []].flat().filter(name => name !== symbol);
  const cleanName = (name: string) => name.replace(/,?\s+(?:Inc\.?|Corporation|Corp\.?|Ltd\.?|Co\.,? Ltd\.?)$/i, '').trim();
  const aliases = names?.length ? [...names] : [...new Set([
    ...(PRESS_NAMES[symbol] || []), STOCK_KR[symbol], ...(COMPANY_NEWS_ALIASES[symbol] || []),
    ...storedNames.map(cleanName),
    // A saved search name is only used when no catalog name is available.
    !STOCK_KR[symbol] && !storedNames.length ? requestedName : undefined,
  ].filter((value): value is string => !!value && value !== symbol && value.length >= 2))];
  const primary = aliases[0] || symbol;
  const patterns = aliases.map(name => ({ name, pattern: namePattern(name, symbol) }));
  const ticker = new RegExp(`(?:NASDAQ|NYSE|AMEX)\\s*:?\\s*${escape(symbol)}\\b|\\(\\$?${escape(symbol)}(?:\\.[A-Z]{1,2})?\\)`, 'i');
  /** 제목에서 이 회사 이름이 적힌 자리. */
  const mentions = (title: string) => patterns.flatMap(({ name, pattern }) => [...title.matchAll(pattern)]
    .map(match => ({ start: match.index, end: match.index + match[0].length }))
    .filter(({ start, end }) => readsAsCompany(name, title, start, end)));
  return {
    names: aliases,
    /** 띄어쓰기와 대소문자를 지운 이름. */
    keys: aliases.map(name => name.replace(/\s+/g, '').toLowerCase()),
    queries: [`${primary} 주가`, aliases.length > 1 ? `"${aliases[1]}"` : `"${primary}"`],
    isExactName(text: string) {
      const normalized = text.trim().replace(/\s+/g, '').toLowerCase();
      return [...aliases, ...(ENGLISH_ARTICLE_NAMES[symbol] ?? [])].some(name => name.replace(/\s+/g, '').toLowerCase() === normalized)
        || TICKER_IS_THE_NAME.has(symbol) && text === symbol;
    },
    mentions,
    /** 거래소 표기로 이 종목을 가리키는가: (MU), ($MU), (ETN.N), NASDAQ: ON. */
    hasTicker: (title: string) => ticker.test(title),
    matches: (title: string) => ticker.test(title) || mentions(title).length > 0,
  };
}
