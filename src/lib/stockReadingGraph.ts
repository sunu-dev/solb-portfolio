import { STOCK_KR } from '@/config/constants';
import { LEARNING_LINKS, LEARNING_TERMS } from '@/config/stockLearningGraph';
import { companyBusinessProfile, companyDisplayName, isDetailEtp, readDetailCompanyProfile, type DetailCompanyProfile } from './companyBusinessProfile';
import { COMPANY_STORIES, companyStory } from './companyStories';
import { JUSUNG_STORY } from './jusungBusiness';
import {
  EXPLORATION_TOPICS, SEMICONDUCTOR_COMPANIES, explorationCompany, explorationFollowupReason,
  explorationRole, sectorForTopic, type ExplorationId,
} from './contextExploration';
import { financialTerm, financialTermMatches, type FinancialTerm } from './financialTerms';
import {
  fundBusinessLinks, fundComparisonReason, fundProfile, fundQuestions, fundSummary, fundTargetSentence, relatedFunds,
  type FundProfile,
} from './fundExploration';
import { benchmarkLesson } from './fundLearning';
import { classifiedSectors, SECTORS, sectorOverview, type SectorProfile } from './sectorExploration';

export interface ReadingRef { kind: 'stock' | 'topic' | 'term'; id: string }
export interface ReadingContext { symbol: string; name?: string; isFund?: boolean; profile?: SectorProfile & DetailCompanyProfile }
export interface ReadingLink { ref: ReadingRef; title: string; shortTitle?: string; reason: string }
export interface ReadingPage {
  ref: ReadingRef;
  title: string;
  kindLabel: string;
  summary: string;
  sections: { title: string; body: string; kind?: 'watch' | 'scope' }[];
  sources: { label: string; url: string }[];
  links: ReadingLink[];
}

const topics = new Map(EXPLORATION_TOPICS.map(topic => [topic.id as string, topic]));
const topicAliases: [string, ExplorationId][] = [
  ['HBM', 'hbm'], ['GPU', 'gpu'], ['인공지능', 'ai'],
  ...SECTORS.map(sector => [sector.name, sectorOverview(sector.id)] as [string, ExplorationId]),
];

function sameStock(left: string, right: string) {
  const a = left.trim().toUpperCase(), b = right.trim().toUpperCase();
  if (a === b) return true;
  const qualified = [a, b].find(symbol => /^[A-Z0-9]{6}\.(KS|KQ)$/.test(symbol) && /\d/.test(symbol.slice(0, 6)));
  return !!qualified && [a, b].includes(qualified.slice(0, 6));
}

function sameRef(a: ReadingRef, b: ReadingRef) {
  return a.kind === b.kind && (a.kind === 'stock' ? sameStock(a.id, b.id) : a.id === b.id);
}

function distinctLinks(ref: ReadingRef, links: (ReadingLink | undefined)[]) {
  const result: ReadingLink[] = [];
  for (const link of links) {
    if (link && !sameRef(ref, link.ref) && !result.some(item => sameRef(item.ref, link.ref))) result.push(link);
  }
  return result;
}

function topicLink(id: ExplorationId, reason?: string): ReadingLink {
  const topic = topics.get(id)!;
  // 이어 읽기 화면은 확인 질문에 이유 문장을 붙이지 않지만, 따로 열리는 읽기 문서의 링크 카드는 이유가 있어야 한다.
  const text = reason ?? explorationFollowupReason(undefined, id);
  return { ref: { kind: 'topic', id }, title: topic.title, shortTitle: topic.shortTitle, reason: text || '이 분야를 읽을 때 함께 짚어 볼 점이에요.' };
}

function termLink(term: FinancialTerm, reason = term.meaning): ReadingLink {
  return { ref: { kind: 'term', id: term.id }, title: term.title.split(' · ')[0], reason };
}

function termById(id: string, reason?: string) {
  const term = financialTerm(id);
  return term && termLink(term, reason);
}

function stockName(symbol: string, context?: ReadingContext) {
  return companyDisplayName(symbol, [context?.name, explorationCompany(symbol)?.name,
    STOCK_KR[symbol], context?.profile?.classification?.name, context?.profile?.identityName, fundProfile(symbol)?.name]);
}

function stockLink(symbol: string, reason: string): ReadingLink {
  return { ref: { kind: 'stock', id: symbol }, title: stockName(symbol), reason };
}

function roleLink(symbol: string) {
  const company = explorationCompany(symbol);
  const role = explorationRole(symbol)?.role;
  if (company) return stockLink(symbol, role ?? company.business);
}

function fundPage(ref: ReadingRef, context: ReadingContext | undefined, fund?: FundProfile): ReadingPage {
  const links: (ReadingLink | undefined)[] = [];
  const sources: ReadingPage['sources'] = [];
  const sections: ReadingPage['sections'] = [];
  if (fund) {
    const benchmark = benchmarkLesson(fund);
    if (benchmark) {
      links.push(termById(benchmark.name === 'NYSE 반도체지수' ? 'nyse-semiconductor' : 'benchmark:' + benchmark.name,
        '이 상품의 수익률을 어떤 기준과 비교하는지 읽어요.'));
      sources.push({ label: benchmark.name + ' 설명 자료', url: benchmark.source });
    }
    if (fund.underlyingSymbol) links.push(stockLink(fund.underlyingSymbol, '이 상품이 하루 수익률의 기준으로 삼는 주식이에요.'));
    const questions = fundQuestions(fund);
    sections.push({ title: questions.pitfall.title, body: questions.pitfall.paragraphs.join(' ') });
    sources.unshift({ label: fund.symbol + ' 운용사 자료', url: fund.issuerUrl });
    for (const company of fundBusinessLinks(fund.symbol).slice(0, 2)) {
      links.push(stockLink(company.symbol, '산업을 이해하는 기업 사례 · ' + company.label));
    }
    // 영어 상품명만 덩그러니 보이지 않게 '비교해 읽기 · VT'로 부르고(티커는 글자로도 낱말로도 읽혀 조사를 붙이지 않는다: HACK=핵), 비교 이유가 없으면 그 상품이 담는 대상을 설명으로 쓴다.
    for (const other of relatedFunds(fund).slice(0, 2)) links.push({ ...stockLink(other.symbol, fundComparisonReason(fund, other) || fundTargetSentence(other)), shortTitle: `비교해 읽기 · ${other.symbol}` });
  }
  if (fund) links.push(termById('etf'), termById('index'), termById('return'));
  else links.push(termById('return', '가격 변화와 받은 현금을 함께 보는 수익률의 뜻을 읽어요.'), termById('index'), termById('benchmark'));
  return {
    ref, title: stockName(ref.id, context), kindLabel: fund ? 'ETF·상품' : '상장상품',
    summary: fund ? fundSummary(fund) : '상품의 투자 대상과 운용 방식은 아직 확인하지 못했어요. 수익률을 읽을 때 쓰는 기본 개념부터 살펴보세요.',
    sections, sources: sources.filter((source, i) => sources.findIndex(item => item.url === source.url) === i),
    links: distinctLinks(ref, links),
  };
}

function stockPage(ref: ReadingRef, context?: ReadingContext): ReadingPage {
  const profile = context?.profile;
  const fund = fundProfile(ref.id);
  if (fund || context?.isFund || isDetailEtp(profile)) return fundPage(ref, context, fund);
  const business = companyBusinessProfile(ref.id, profile?.classification, profile?.business ?? {
    symbol: ref.id, level: 'missing', sources: [], origin: 'engine', availability: 'loading',
  });
  const restricted = business.level === 'restricted';
  const classification = classifiedSectors(ref.id, profile);
  const story = business.level === 'detailed' && business.summary && !business.origin ? companyStory(ref.id) : undefined;
  const chipRole = !restricted && SEMICONDUCTOR_COMPANIES.find(item => sameStock(item.symbol, ref.id));
  const links: (ReadingLink | undefined)[] = [];
  if (chipRole) links.push(topicLink(chipRole.related[0]));
  if (story === JUSUNG_STORY) {
    links.push(topicLink('atomic-layer-deposition'), topicLink('equipment-orders'), topicLink('semiconductors'));
  }
  const sector = !restricted && story !== JUSUNG_STORY && classification.sectors[0];
  if (sector) {
    links.push(topicLink(sectorOverview(sector.id), sector.intro));
    const peer = sector.companies.find(symbol => !sameStock(symbol, ref.id));
    if (peer && classification.basis === 'reviewed') links.push(roleLink(peer));
  }
  if (business.summary) {
    for (const { id } of financialTermMatches(business.summary).slice(0, 2)) links.push(termById(id));
  }
  if (!restricted && business.summary) links.push(topicLink('earnings', '사업 설명에 나온 판매와 이익을 실적 자료에서 읽는 법이에요.'));
  links.push(termById('chart-volume', '이 종목의 차트에서 거래량을 읽는 법이에요.'),
    termById('chart-candle', '시세 화면의 5분봉에서 읽을 수 있는 값이에요.'));
  const sections: ReadingPage['sections'] = [];
  if (business.customers) sections.push({ title: '누가 쓰나요?', body: business.customers });
  if (business.revenue) sections.push({ title: '어떻게 돈을 버나요?', body: business.revenue });
  if (business.watch) sections.push({ title: '실적에서 확인할 점', body: business.watch });
  if (story) sections.push(...story.questions.map(({ question, answer }) => ({ title: question, body: answer })));
  return {
    ref, title: stockName(ref.id, context), kindLabel: restricted || (!profile?.classification && !business.summary) ? '종목' : '기업',
    summary: business.summary ?? (restricted ? '증권의 종류와 발행 조건을 먼저 확인해야 해요. 차트에서 공통으로 쓰는 개념을 살펴보세요.'
      : business.availability === 'loading' ? '사업 설명의 공개 상태를 확인하고 있어요.'
      : business.availability === 'unavailable' ? '사업 설명을 불러오지 못했어요. 다른 자료를 먼저 읽을 수 있어요.'
      : business.availability === 'rechecking' ? '사업 설명의 출처를 다시 확인하고 있어요.'
      : '이 회사의 사업 설명은 현재 확인할 수 없어요. 차트에서 쓰는 기본 개념을 이어 읽을 수 있어요.'),
    sections, sources: business.sources, links: distinctLinks(ref, links),
  };
}

const topicForTerm: Record<string, ExplorationId> = {
  revenue: 'earnings', 'concept:순이익': 'earnings', 'concept:이익률': 'earnings', 'concept:가이던스': 'earnings',
  fx: 'currency', interest: 'rates', bond: 'rates', 'asset:treasury': 'rates', 'nyse-semiconductor': 'semiconductors',
};
const fundForTerm: Record<string, string> = {
  etf: 'SPY', index: 'QQQ', 'benchmark:나스닥100': 'QQQ', 'benchmark:S&P 500': 'SPY',
  'benchmark:MSCI Korea 25/50': 'EWY', 'nyse-semiconductor': 'SOXX', 'underlying-stock': 'TSLL',
};

function relatedLessonTerms(term: FinancialTerm) {
  const parent = LEARNING_TERMS.find(([word]) => term.aliases.includes(word));
  if (!parent) return [];
  return (LEARNING_LINKS[parent[1]] ?? []).map(([lesson, reason]) => {
    const next = LEARNING_TERMS.find(([, id]) => id === lesson);
    const match = next && financialTermMatches(next[0])[0];
    return match && termById(match.id, reason);
  });
}

function termPage(ref: ReadingRef, term: FinancialTerm): ReadingPage {
  const follow = topicForTerm[term.id];
  const exampleFund = fundForTerm[term.id];
  const related = (term.related ?? []).map(id => termById(id));
  const text = term.meaning + ' ' + (term.example ?? '');
  const mentions = financialTermMatches(text, term.id).map(({ id }) => termById(id));
  const links = distinctLinks(ref, [
    ...related.slice(0, 2), follow && topicLink(follow), exampleFund ? stockLink(exampleFund, '운용사 자료에서 이 개념을 확인할 수 있는 상품이에요.') : undefined,
    ...related.slice(2), ...relatedLessonTerms(term), ...mentions,
  ]);
  // A standalone dictionary entry can still lead back to reading a chart or comparing companies.
  if (links.length < 2) {
    const other = term.id.startsWith('chart-') ? 'chart-candle' : 'compare';
    links.push(...distinctLinks(ref, [other === 'compare' ? topicLink('compare') : termById(other), termById('return')])
      .filter(link => !links.some(existing => sameRef(link.ref, existing.ref))));
  }
  return {
    ref, title: term.title.split(' · ')[0], kindLabel: '주식 용어', summary: term.meaning,
    sections: term.example ? [{ title: '예를 들어', body: term.example }] : [],
    sources: [{ label: new URL(term.source).hostname.replace(/^www\./, ''), url: term.source }], links,
  };
}

export function getStockReadingPage(ref: ReadingRef, context: ReadingContext, peerProfile?: DetailCompanyProfile): ReadingPage | null {
  if (ref.kind === 'stock') {
    const symbol = ref.id.trim().toUpperCase();
    if (!/^[A-Z0-9.^=-]{1,32}$/.test(symbol)) return null;
    const isOrigin = sameStock(symbol, context.symbol);
    if (!isOrigin && !explorationCompany(symbol) && !fundProfile(symbol) && !companyStory(symbol)) return null;
    const target = isOrigin ? context : { symbol, profile: peerProfile };
    const profile = target.profile;
    const identities = [symbol, target.symbol, profile?.classification?.symbol, profile?.business?.symbol, profile?.resolvedSymbol]
      .filter((id): id is string => !!id);
    const listing = identities.find(id => /\.(KS|KQ)$/i.test(id)) ?? symbol;
    const matching = identities.every(id => sameStock(listing, id));
    return stockPage({ kind: 'stock', id: symbol }, matching ? target : { symbol, profile: readDetailCompanyProfile(symbol, 0) });
  }
  if (ref.kind === 'term') {
    const term = financialTerm(ref.id);
    return term ? termPage(ref, term) : null;
  }
  const topic = topics.get(ref.id);
  if (!topic) return null;
  const section = sectorForTopic(topic.id);
  const companies = topic.companies.map(roleLink).filter(link => !!link);
  const related = topic.related.map(id => topicLink(id, explorationFollowupReason(topic.id, id)));
  // 이어 읽는 화면(ContextExploration)은 앞 화면과 겹치지 않게 산업 요약·확인할 것을 한 화면에만 둔다.
  // 따로 열리는 읽기 문서는 한 편으로 완결돼야 하므로 비워 둔 요약은 산업 소개나 첫 항목으로, 확인할 것은 산업 기준으로 채운다.
  const sectorText = section && 'watch' in section ? section : undefined;
  const leadFromStep = !topic.summary && !topic.id.endsWith(':driver') && topic.steps.length > 1;
  const lead = topic.summary || (topic.id.endsWith(':driver') ? sectorText?.intro ?? '' : leadFromStep ? topic.steps[0].body : '');
  const steps = leadFromStep ? topic.steps.slice(1) : topic.steps;
  const watch = topic.watch || sectorText?.watch || '';
  return {
    ref, title: topic.title, kindLabel: section ? '산업 이야기' : '투자 개념', summary: lead,
    sections: [...steps, ...(watch ? [{ kind: 'watch' as const, title: '다음에 확인할 점', body: watch }] : []), { kind: 'scope', title: '해석할 때', body: topic.condition }],
    sources: topic.sources,
    links: distinctLinks(ref, [related[0], companies[0], related[1], companies[1], ...related.slice(2), ...companies.slice(2)]),
  };
}

export interface ReadingMention { start: number; end: number; link: ReadingLink }

const names = new Map<string, ReadingLink>();
for (const symbol of new Set(EXPLORATION_TOPICS.flatMap(topic => topic.companies))) {
  const link = roleLink(symbol);
  if (link) names.set(link.title, link);
}
for (const [identity, story] of Object.entries(COMPANY_STORIES)) {
  if (!names.has(story.name)) names.set(story.name, stockLink(story.listing ?? identity.replace(/^KR:/, ''), story.headline));
}
for (const [word, topic] of topicAliases) if (!names.has(word)) names.set(word, topicLink(topic));
const tokens = [...names.keys()].filter(word => word.length >= 2).sort((a, b) => b.length - a.length);
const namePattern = new RegExp(tokens.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu');

export function readingMentions(text: string, page: ReadingPage): ReadingMention[] {
  const mentions: ReadingMention[] = financialTermMatches(text, page.ref.kind === 'term' ? page.ref.id : undefined)
    .map(({ id, index, word }) => ({ start: index, end: index + word.length, link: termById(id)! }));
  // A ticker can also be an ordinary word. Only link uppercase symbols explicitly associated with this article.
  for (const match of text.matchAll(/(?<![\p{L}\d])[A-Z]{2,5}(?![a-zA-Z\d])/gu)) {
    const link = page.links.find(candidate => candidate.ref.kind === 'stock' && candidate.ref.id === match[0]);
    if (link) mentions.push({ start: match.index!, end: match.index! + match[0].length, link });
  }
  for (const match of text.matchAll(namePattern)) {
    const word = match[0], start = match.index!, end = start + word.length;
    // An English acronym inside another name and a Korean company name inside a longer issuer name are unrelated.
    if (/[\p{L}\d]/u.test(text[start - 1] ?? '')) continue;
    const suffix = text.slice(end);
    if (/^[a-z\d]/i.test(suffix) || (/^[가-힣]/.test(suffix) && !/^(?:은|는|이|가|을|를|와|과|의|에|로|도|부터|까지|처럼|에서|으로)(?:$|[^\p{L}\d])/u.test(suffix))) continue;
    const link = names.get(word) ?? names.get(word.toUpperCase());
    if (link && !sameRef(link.ref, page.ref)) mentions.push({ start, end, link });
  }
  const selected: ReadingMention[] = [];
  for (const mention of mentions.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (mention.start < (selected.at(-1)?.end ?? 0) || selected.some(item => sameRef(item.link.ref, mention.link.ref))) continue;
    selected.push(mention);
  }
  return selected;
}
