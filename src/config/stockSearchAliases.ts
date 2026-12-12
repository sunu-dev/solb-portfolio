import { STOCK_KR } from '@/config/constants';

export const EXTRA_ALIASES: Record<string, string[]> = {
  // Everyday short names Korean investors type (2026-12-11: "삼전" returned nothing).
  '005930.KS': ['삼전'],
  '000660.KS': ['하닉', '하이닉스', '닉스'],
  '005380.KS': ['현차', '현대자동차'],
  '066570.KS': ['엘전', '엘지전자'],
  '068270.KS': ['셀트'],
  '207940.KS': ['삼바'],
  '373220.KS': ['엔솔', '엘지에너지솔루션'],
  '005490.KS': ['포홀', '포스코홀딩스', '포스코'],
  '006400.KS': ['삼SDI', '삼성에스디아이'],
  '340810.KQ': ['시선에이아이', '시선 에이아이'],
  '036540.KQ': ['에스에프에이반도체', 'SFA Semicon'],
  GOOGL: ['알파벳', '알파벳A', '알파벳 클래스 A', '구글', 'Alphabet', 'Google'],
  GOOG: ['알파벳', '알파벳C', '알파벳 클래스 C', '구글', 'Alphabet', 'Google'],
  BE: ['블룸에너지', '블룸 에너지', '블룸', 'Bloom Energy'],
  // Public exchange master: SDEV / STABLECOIN DEVELOPMENT CORPORATION.
  SDEV: ['스테이블코인 디벨롭먼트', '스테이블코인 디벨로프먼트', '스테이블코인 데벨롭먼트', 'Stablecoin Development'],
  // 2026-12-12 review: "네이버" found Nabors (NBR) first; "엔비댜" is a common typo.
  '035420.KS': ['네이버'],
  NVDA: ['엔비댜', '엔비디어'],
  // Major US ETFs. The first Korean name is also shown for these English-only listings.
  // No bare index names ("나스닥100", "다우존스"): assistantSubject reads these aliases, and a question
  // about the index must not turn into a question about one ETF.
  SPY: ['SPDR S&P 500 트러스트'],
  VOO: ['뱅가드 S&P 500'],
  IVV: ['아이셰어즈 코어 S&P 500'],
  QQQ: ['인베스코 QQQ 트러스트'],
  QQQM: ['인베스코 나스닥 100'],
  SCHD: ['슈왑 미국 배당주', '슈드'],
  DIA: ['SPDR 다우존스 산업평균 트러스트'],
  VTI: ['뱅가드 토탈 스톡마켓'],
};

/**
 * Korean readings of Latin brands, applied to the query (not to every listing) so "코덱스" finds all
 * KODEX ETFs and "에스케이" the whole SK group without one alias per product. The original query is
 * always searched as well, so a company that merely starts with the same sound is not lost.
 */
const QUERY_READINGS: [RegExp, string][] = [
  [/코덱스/g, 'kodex'], [/타이거/g, 'tiger'], [/에이스/g, 'ace'], [/[쏠솔]/g, 'sol'], [/라이즈/g, 'rise'],
  [/플러스/g, 'plus'], [/하나로/g, 'hanaro'], [/아리랑/g, 'arirang'],
  [/에스케이/g, 'sk'], [/엘지/g, 'lg'], [/에스[앤엔]피/g, 's&p'],
];

/** Normalized query plus its Latin-brand reading, when it contains one. */
export function searchQueryVariants(input: string): string[] {
  const query = normalizeSearchText(input);
  if (!query) return [];
  const read = QUERY_READINGS.reduce((text, [pattern, latin]) => text.replace(pattern, latin), query);
  return read === query ? [query] : [query, read];
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[！-～]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .toLocaleLowerCase('ko-KR')
    .replace(/[\s._\-·()]+/g, '');
}

const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const SEPARATOR = /[\s._\-·()]/;

/**
 * The normalized text plus the offsets where a word starts: after a space or punctuation, and where
 * Hangul meets Latin letters or digits ("SK하이닉스" → SK | 하이닉스, "200선물인버스2X" → 200 | 선물인버스 | 2X).
 * `text` always equals normalizeSearchText(value).
 */
export function tokenizeSearchText(value: string): { text: string; starts: number[] } {
  const source = value
    .normalize('NFC')
    .replace(/[！-～]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .toLocaleLowerCase('ko-KR');
  let text = '';
  const starts: number[] = [];
  let boundary = true;
  let previousHangul: boolean | null = null;
  for (const char of source) {
    if (SEPARATOR.test(char)) { boundary = true; continue; }
    const hangul = HANGUL.test(char);
    if (boundary || (previousHangul !== null && hangul !== previousHangul)) starts.push(text.length);
    text += char;
    boundary = false;
    previousHangul = hangul;
  }
  return { text, starts };
}

function matchScore(query: string, symbol: string, names: string[]): number | null {
  const normalizedSymbol = normalizeSearchText(symbol);
  const normalizedNames = names.map(normalizeSearchText);
  if (normalizedSymbol === query) return 0;
  if (normalizedNames.some(name => name === query)) return 1;
  if (normalizedSymbol.startsWith(query)) return 2;
  if (normalizedNames.some(name => name.startsWith(query))) return 3;
  if (normalizedSymbol.includes(query) || normalizedNames.some(name => name.includes(query))) return 4;
  return null;
}

/** 한국 사용자가 회사명·통용명·티커 어느 쪽으로 입력해도 알려진 종목을 우선 찾는다. */
export function searchKnownStocks(input: string): { symbol: string; description: string }[] {
  const query = normalizeSearchText(input.trim());
  if (!query) return [];

  return Object.entries(STOCK_KR)
    .map(([symbol, description], order) => ({
      symbol,
      description,
      order,
      score: matchScore(query, symbol, [description, ...(EXTRA_ALIASES[symbol] || [])]),
    }))
    .filter((item): item is typeof item & { score: number } => item.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map(({ symbol, description }) => ({ symbol, description }));
}
