import { financialTerm, type FinancialTerm } from '@/lib/financialTerms';
import type { SiteLink } from '@/config/siteLinks';
import { BASIC_WORDS } from './basics';
import { TRADING_WORDS } from './trading';
import { BRAKE_WORDS } from './brakes';
import { RESULT_WORDS } from './results';
import { PAYOUT_WORDS } from './payouts';
import { BOND_WORDS } from './bonds';
import { FUND_WORDS } from './funds';
import { CHART_WORDS } from './charts';
import { RATE_WORDS } from './rates';
import type { WordGroup, WordPage } from './types';

/**
 * 공개 용어 사전(/words). 검색에서 많이 찾는 용어만 화면을 따로 두고, 나머지는 목록에서 뜻을 바로 보인다.
 * 순서는 docs/JOOBI_EXPLANATION_PRINCIPLES.md를 따른다(뜻 → 예 → 뉴스에서 → 내 주식 → 헷갈리는 말).
 * 사실은 2026-12-27에 각 화면 아래 출처의 원문으로 확인했다. 규칙이 바뀌면 글과 WORDS_CHECKED를 함께 고친다.
 */
export const WORDS_CHECKED = '2026-12-27';
export const WORDS_CHECKED_ON = WORDS_CHECKED.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1년 $2월 $3일');

export const WORD_GROUPS: WordGroup[] = [
  { id: 'basics', title: '주식의 기본', note: '회사와 주식을 부르는 말', words: BASIC_WORDS },
  { id: 'trading', title: '주문과 거래', note: '사고파는 시간과 방법', words: TRADING_WORDS },
  { id: 'brakes', title: '거래를 식히는 장치', note: '크게 움직이면 걸리는 것들', words: BRAKE_WORDS },
  { id: 'results', title: '회사 실적', note: '회사가 얼마나 버는지 보는 숫자', words: RESULT_WORDS },
  { id: 'payouts', title: '배당과 주식 수', note: '나눠 주는 돈과 늘고 주는 주식', words: PAYOUT_WORDS },
  { id: 'bonds', title: '채권과 사채', note: '회사와 나라가 돈을 빌리는 방법', words: BOND_WORDS },
  { id: 'funds', title: 'ETF와 지수 상품', note: '여러 종목을 한 번에 담는 방법', words: FUND_WORDS },
  { id: 'charts', title: '차트', note: '지난 가격을 그림으로 보는 방법', words: CHART_WORDS },
  { id: 'rates', title: '금리와 환율', note: '주식시장 전체에 영향을 주는 것', words: RATE_WORDS },
];

export const WORD_PAGES: WordPage[] = WORD_GROUPS.flatMap((group) => group.words);
const BY_SLUG = new Map(WORD_PAGES.map((word) => [word.slug, word]));

export const wordPage = (slug: string): WordPage | undefined => BY_SLUG.get(slug);
export const wordPath = (slug: string): string => `/words/${slug}`;
export const wordGroupOf = (slug: string): WordGroup | undefined => WORD_GROUPS.find((group) => group.words.some((word) => word.slug === slug));

const main = (word: WordPage): FinancialTerm | undefined => financialTerm(word.ids[0]);
export const wordMeaning = (word: WordPage): string => word.meaning ?? main(word)?.meaning ?? '';
/** 앱 사전의 예시는 뜻도 사전 것을 쓸 때만 보인다. 계산·막대 그림이 있으면 그 그림이 예시라서 같은 숫자를 두 번 보이지 않는다. */
export function wordExample(word: WordPage): string | undefined {
  if (word.example || word.meaning || word.picture?.kind === 'formula' || word.picture?.kind === 'bars') return word.example;
  return main(word)?.example;
}

/** 앱 사전에는 있지만 따로 화면이 없는 용어. 목록에서 뜻을 바로 보인다. 자세한 일정 화면이 있으면 그리로 잇는다. */
export interface PlainWord { id: string; name: string; summary: string; meaning: string; link?: SiteLink }
const PLAIN: [id: string, link?: SiteLink][] = [
  ['stock'], ['stock-price'], ['index'], ['benchmark:S&P 500'], ['benchmark:나스닥100'], ['benchmark:러셀2000'], ['nyse'], ['return'], ['weight'], ['fund'], ['benchmark'],
  ['concept:분산투자'], ['adjusted-price'], ['chart-turns'], ['interest'], ['fed'], ['fomc', { label: 'FOMC 일정 보기', href: '/calendar/fomc' }],
  ['cpi', { label: '미국 CPI 발표일 보기', href: '/calendar/us-cpi' }], ['concept:물가'], ['article-numbers'], ['consensus'], ['preliminary-results'], ['concept:수주잔고'], ['concept:설비 투자'], ['concept:영업활동 현금흐름'],
  ['concept:차입금'], ['concept:희석'], ['asset:commodity-futures'], ['asset:inflation-bond'], ['asset:mortgage-bond'], ['asset:clo'],
];
export const PLAIN_WORDS: PlainWord[] = PLAIN.flatMap(([id, link]) => {
  const term = financialTerm(id);
  if (!term) return [];
  const [name, summary = ''] = term.title.split(' · ');
  return [{ id, name, summary, meaning: term.meaning, ...(link ? { link } : {}) }];
});

/** 검색 결과에 보일 설명. 문장 가운데에서 잘리지 않게 넣을 수 있는 만큼만 잇는다. */
export function wordDescription(word: WordPage, max = 130): string {
  const sentences = wordMeaning(word).match(/[^.]+(?:\.\d+[^.]*)*\./g) ?? [wordMeaning(word)];
  let text = '';
  for (const sentence of sentences) { if (text && text.length + sentence.length > max) break; text += sentence; }
  return text.trim();
}
