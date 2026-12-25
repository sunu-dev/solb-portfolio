import { nameTail } from './companyNewsIdentity';
import type { CompanyNewsRule } from './companyNewsRule';
import { isPersonalPost } from './serverNewsFeed';

/**
 * 미국 상장상품(ETF)의 기사 규칙. 기사는 상품을 등록 이름이 아니라 종목 코드로 부른다: 2026-12-25에 JEPI를 'JP MORGAN EQUITY PREMIUM INCOME 주가'로 찾으면 이레 동안 0건이었다.
 * 코드로 찾으면 기사보다 시세·옵션·환산 쪽과 홍보 글이 더 많이 온다. 제목에 이 코드가 적혀 있고, 기사를 쓰는 곳에서 온 것만 남긴다.
 */

/** 영문 이름의 출처는 시세 쪽·거래소·중개사가 더 많아서 기사를 쓰는 곳만 적는다. 이름은 구글 뉴스에 나오는 그대로다. */
const PRESS = new Set([
  'Reuters', 'Bloomberg.com', 'WSJ', 'The Wall Street Journal', 'Financial Times', 'CNBC', 'CNN', 'AP News', 'MarketWatch', "Barron's", 'Forbes', 'Fortune', "Investor's Business Daily", 'The Globe and Mail',
  'Yahoo Finance', 'AOL.com', 'Nasdaq', 'Morningstar', 'Kiplinger', 'Investopedia', 'Investing.com', 'Zacks Investment Research', 'Seeking Alpha', 'The Motley Fool', 'Benzinga', 'TheStreet', 'TipRanks', '24/7 Wall St.',
  'ETF.com', 'ETF Trends', 'ETF Database', 'Invezz', 'FXEmpire', 'FinanceBuzz', "Schaeffer's Investment Research", 'CoinDesk', 'Cointelegraph', 'The Block', 'Decrypt', 'GlobeNewswire', 'PR Newswire', 'Business Wire',
  'The Economic Times', 'BeInCrypto', 'Chosunbiz', 'SBS Biz', 'YTN', 'JTBC', 'Daum',
]);
/** 우리말 이름의 출처는 거의 모두 언론사다. 개인이 글을 올리는 곳만 뺀다. */
const isPress = (source: string) => /[가-힣]/.test(source) ? !isPersonalPost(source) : PRESS.has(source);

/** 기사를 쓰는 곳에도 있는 시세·옵션·비교표 쪽. */
const PAGE = /\bstock price, news\b|\bhistorical prices\b|\bperformance history\b|\b(?:stock|fund|returns) chart\b|\boptions? chain\b|\boptions (?:now available|begin trading)\b|\b(?:put|call) options for\b|\bpress releases\b|\bholdings 20\d\d\b|\bETF overview\b|\biNAV\b|\bETF comparison(?: analysis)?$|\bforecast & price target\b/i;
/** 계산으로 날마다 만들어 올리는 목표 가격·이동평균·옵션 수치: "Add Up The Parts: SNAV Could Be Worth $41". */
const COMPUTED = /\b0DTE\b|\bmoving average\b|\bvery oversold\b|\bgain potential\b|\bimplied analyst\b|\b(?:could be worth|targets|to hit) \$\d/i;

/** 낱말이나 약어로 더 많이 쓰이는 코드. 'RISE ETF'는 국내 상품 이름이고 'BTC ETF'는 비트코인 상품 전체를 말한다. */
const WORDS = new Set(('AAA AT AV BAB BBB BBC BIS BIT BTC BWX CAPA CDC CFO CGV CLM COAL COM CORN CPU DAX DRAM EMAG EOD EPS ESG ETH EUV EVN FAZ FB FID FT FTA FTC GAM GF GPT HF IDX IG IHI IMF IND IPO ITM IVE JPY KF KNOW'
  + ' MLCC MN MSD MUST NATO OPEX PICK PIM PPA PPI RA RAM RCS RISE ROE ROM RPG SDS SEA SK SOFC SPD SSG TDF TIME TLG TMB TY UAE UN USA USD UX XBOX XRP XX').split(' '));
/** 우리말 제목에서는 다른 것을 가리키는 코드: VT코스메틱, VIG파트너스, SH공사, 가상자산 DIA와 LIT, 싼타페 XRT. */
const OTHER_IN_KOREAN = new Set('DIA DOG GDX HERO ITA LIT MJ NAIL SH SSO UFO VB VIG VO VT VV XRT'.split(' '));

/** 언론은 SOXX와 SMH를 코드 대신 '반도체 ETF'라고 부른다. 국내 상품에도 쓰는 말이라 미국 시장 이야기만 받는다. '레버리지 반도체 ETF'는 SOXL이다. */
const CHIP_FUNDS = new Set(['SOXX', 'SMH']);
const CHIP_FUND = /^(?=.*(?:미국|美|뉴욕|엔비디아)).*(?<!레버리지\s?)반도체\s?ETF/;

const EXCHANGE = '(?:NYSE\\s?Arca|NYSEARCA|NYSE|NASDAQ|BATS|CBOE|ARCA|AMEX)';
/** 다른 나라 거래소에 같은 코드로 상장한 상품: TSX:JEPI, JEPI.TO, TSLY:CA. */
const LISTED_ABROAD = '(?<!\\b(?:TSX|NEO|ASX|LSE|LON|HKEX|KRX)\\s?:\\s?)';

export function fundNewsRule(symbol: string): CompanyNewsRule {
  // 'SPY-6' 레이더, 'VT Markets'는 이 상품이 아니다. '블랙록 ETHA서'처럼 '에서'를 줄여 쓰기도 한다.
  const code = new RegExp(`${LISTED_ABROAD}(?<![A-Za-z0-9&-])${symbol}(?:서(?![가-힣])|${nameTail(symbol)})(?!-\\w|\\.[A-Z]|:[A-Z]{2}\\b|\\s(?:Cosmetics|Markets|Group|Inc|Corp|Ltd)\\b)`);
  /** 약어여도 상품을 가리키는 것이 분명한 표기: NYSEARCA:IPO, IPO:NYSEARCA, $IPO, Renaissance IPO ETF (IPO). */
  const marked = new RegExp(`(?:${EXCHANGE}\\s?:\\s?|\\$)${symbol}(?![A-Za-z0-9])|(?<![A-Za-z0-9])${symbol}:${EXCHANGE}\\b|(?:ETF|ETN|Fund|Trust|펀드)\\s?\\(${symbol}\\)`, 'i');
  const chips = CHIP_FUNDS.has(symbol);
  const matches = (title: string) => !PAGE.test(title) && !COMPUTED.test(title)
    && ((WORDS.has(symbol) || OTHER_IN_KOREAN.has(symbol) && /[가-힣]/.test(title) ? marked : code).test(title) || chips && CHIP_FUND.test(title));
  const query = `"${symbol}" ETF`;
  return {
    // 한국어로 먼저, 없으면 영어로 같은 말을 찾는다.
    queries: [chips ? '미국 "반도체 ETF"' : query, query], names: [symbol], matches,
    aboutOther: () => false,
    /** 같은 기사를 여러 곳에서 옮긴 제목은 하나만 남긴다. */
    select(items) {
      const seen = new Set<string>();
      return items.filter(({ title, source = '' }) => {
        const key = title.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '');
        if (!matches(title) || !isPress(source) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    },
  };
}
