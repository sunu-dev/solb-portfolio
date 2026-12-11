import { FINANCIAL_TERMS, type FinancialTerm } from './financialTerms';

const normalize = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, '');
const names = (term: FinancialTerm) => [term.title.split(' · ')[0], ...term.aliases].map(normalize).filter(name => name.length >= 2);

/**
 * 검색 결과가 없을 때의 "이 단어를 찾으셨나요?" 후보 (2026-12-11).
 * '금리인상'처럼 용어 이름이 검색어 안에 들어 있으면 그 용어(금리)를 먼저, 같은 이름을 품은 용어(기준금리)를 다음에 둔다.
 * 한 글자 이름은 우연히 겹치기 쉬워 쓰지 않는다.
 */
export function suggestTermsInQuery(query: string, terms: readonly FinancialTerm[] = FINANCIAL_TERMS, limit = 4): FinancialTerm[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  const fragments = [...new Set(terms.flatMap(term => names(term).filter(name => name !== q && q.includes(name))))]
    .sort((a, b) => b.length - a.length);
  if (!fragments.length) return [];
  const score = (term: FinancialTerm) => {
    const own = names(term);
    const exact = fragments.findIndex(fragment => own.includes(fragment));
    if (exact >= 0) return exact;
    const contains = fragments.findIndex(fragment => own.some(name => name.includes(fragment)));
    return contains >= 0 ? fragments.length + contains : -1;
  };
  return terms
    .map((term, index) => ({ term, index, rank: score(term) }))
    .filter(item => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    // 같은 이름의 개념 정의(concept:기준금리)와 용어(policy-rate)는 하나만 보인다.
    .filter((item, position, list) => list.findIndex(other => other.term.title.split(' · ')[0] === item.term.title.split(' · ')[0]) === position)
    .slice(0, limit)
    .map(item => item.term);
}
