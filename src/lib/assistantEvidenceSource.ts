import { assistantPricePremise, assistantSectorOutlook, assistantSectorPriceQuestion, type AssistantQuestion } from './assistantQuestion';
import { questionPriceWindows, type PriceWindow } from './assistantPeriod';
import { readMarketWatch } from './marketWatchStore';
import { readOfficialPolicies } from './marketCause/officialPublication';
import { getStoredIndustry } from './storedIndustry';
import { industryGroup } from './industryRegistry';
import { companyName, companyNewsRule, isPrivateLife, usCompanyNames } from './companyNewsRule';
import { fundProfile } from './fundExploration';
import { needsSecondSearch, withSecondSearch } from './newsRank';
import { leadStories } from './newsStories';
import { loadFeed, type NewsItem } from './serverNewsFeed';
import { readCompanyExplanations } from './marketCause/companyPublication';
import { KR_INDUSTRY_BENCHMARKS, ASSISTANT_INDUSTRIES, ASSISTANT_INDUSTRY_BENCHMARKS, comparablePrices, parseAssistantPrice, type AssistantEvidence, type AssistantEvidencePacket, type AssistantIndustry, type AssistantPeriod, type PriceComparison } from './assistantEvidence';
import { assistantSessionSelection, type AssistantSessionReference, type AssistantSessionSelection } from './assistantSession';
import { withEulReul } from '@/utils/koreanJosa';
import { getEarningsReports, type EarningsReport } from './earningsEvents';
import { earningsResultLines } from './stockEarningsSchedule';

const SECTOR_BENCHMARKS: Record<string, [string, string]> = {
  ...ASSISTANT_INDUSTRY_BENCHMARKS,
  communication: ['XLC', '미국 통신·미디어 기업을 담은 XLC'], 'consumer-discretionary': ['XLY', '미국 경기소비재 기업을 담은 XLY'],
  'consumer-staples': ['XLP', '미국 필수소비재 기업을 담은 XLP'], energy: ['XLE', '미국 에너지 기업을 담은 XLE'],
  financials: ['XLF', '미국 금융 기업을 담은 XLF'], healthcare: ['XLV', '미국 건강관리 기업을 담은 XLV'],
  industrials: ['XLI', '미국 산업재 기업을 담은 XLI'], materials: ['XLB', '미국 소재 기업을 담은 XLB'],
  'real-estate': ['XLRE', '미국 부동산 기업을 담은 XLRE'], utilities: ['XLU', '미국 공익사업 기업을 담은 XLU'],
};
/**
 * What the price actually did in the window used for the answer: 상승, 하락, or 움직임 (flat or unknown).
 * Evidence notes and gaps must follow this, so an up day is never described as a fall (2026-12-02 re-check).
 */
export function priceMoveNoun(changePercent: number | undefined): '상승' | '하락' | '움직임' {
  if (typeof changePercent !== 'number' || !Number.isFinite(changePercent) || changePercent === 0) return '움직임';
  return changePercent > 0 ? '상승' : '하락';
}
const moveCause = (noun: ReturnType<typeof priceMoveNoun>) => noun === '움직임' ? '주가 움직임의 원인' : `주가 ${noun} 원인`;
/** One-minute, bounded process cache: public inputs only. Never caches questions or answers. */
async function bounded<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise.catch(() => fallback), new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), 5000); })]); }
  finally { if (timer) clearTimeout(timer); }
}
interface WindowComparison {
  other: PriceWindow;
  // Only for an unqualified sector move. An explicit date always wins.
  direction?: 'up' | 'down' | 'unspecified';
}

const cache = new Map<string, { expires: number; promise: Promise<AssistantEvidencePacket> }>();
export function collectAssistantEvidence(symbol: string, period: AssistantPeriod, fund = false, sessionReference: AssistantSessionReference = 'latest', industryFocus: AssistantIndustry[] = [], comparison?: WindowComparison): Promise<AssistantEvidencePacket> {
  const now = Date.now(), session = assistantSessionSelection(symbol, sessionReference, now);
  const requestedIndustries = ['^KS11', '^GSPC', '^IXIC'].includes(symbol) ? ASSISTANT_INDUSTRIES.filter(industry => industryFocus.includes(industry)) : [];
  if (sessionReference !== 'latest' && !session) return Promise.resolve({ version: 1, symbol, period, checkedAt: new Date(now).toISOString(), sessionUnavailable: true, comparisons: [], evidence: [], gaps: ['요청한 거래일의 거래 일정을 확인하지 못했어요. 최신 장중 자료로 대신하지 않았어요.'] });
  const otherSession = comparison && assistantSessionSelection(symbol, comparison.other.reference, now);
  const key = [symbol, period, fund, sessionReference, session?.fromDay, session?.throughDay, requestedIndustries.join(','), comparison?.other.period,
    comparison?.other.reference, otherSession?.throughDay, comparison?.direction].join(':');
  const cached = cache.get(key);
  if (cached && cached.expires > now) return cached.promise;
  for (const [k, item] of cache) if (item.expires <= now) cache.delete(k);
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  const promise = collect(symbol, period, fund, now, session, requestedIndustries, comparison, otherSession);
  cache.set(key, { expires: now + 60_000, promise });
  void promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key); });
  return promise;
}

export async function collectAssistantQuestionEvidence(question: AssistantQuestion, fund = false): Promise<AssistantEvidencePacket> {
  const symbol = question.symbol ?? (question.market === 'us' ? '^GSPC' : '^KS11');
  const { primary, other, unsupported } = questionPriceWindows(question.text);
  const reference = primary?.reference ?? question.sessionReference ?? 'latest';
  const period = primary?.period ?? question.period ?? '1d';
  // The chat answers these on screen. A request that still arrives is never answered with another day's price.
  if (unsupported) return { version: 1, symbol, period, checkedAt: new Date().toISOString(), sessionUnavailable: true, comparisons: [], evidence: [],
    gaps: [`질문한 기간(${unsupported.label})의 주가는 따로 확인하지 못해요. 다른 날짜의 가격으로 대신 답하지 않았어요.`] };
  const outlook = assistantSectorOutlook(question);
  let comparison: WindowComparison | undefined;
  if (other) comparison = { other: { period: other.period, reference: other.reference } };
  else if (!primary && !question.symbol && question.industryFocus?.length && period === '1d' && !outlook && !assistantSectorPriceQuestion(question)) {
    comparison = { other: { period: '5d', reference }, direction: assistantPricePremise(question) };
  }
  const packet = await collectAssistantEvidence(symbol, period, fund, reference, question.industryFocus, comparison);
  return outlook ? { ...packet, sectorOutlook: true } : packet;
}

async function chart(symbol: string): Promise<unknown> {
  try {
    const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d&events=splits&includePrePost=false`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6500), cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}
async function companyNews(symbol: string, days: number) {
  const rule = companyNewsRule(symbol);
  let items: ReturnType<typeof rule.select<NewsItem>> = [];
  let hadFailure = false;
  // 이 회사가 주인공인 기사가 없으면 이름만으로 한 번 더 찾고, 미국 회사는 우리말 기사가 다섯 건이 안 될 때도 영어로 찾아 채운다(newsSearch.ts와 같은 순서).
  for (let i = 0; i < 2 && needsSecondSearch(items, rule.fillsWithEnglish); i++) {
    try {
      const korean = /(?:\.KS|\.KQ)$/.test(symbol) || i === 0;
      const locale = korean ? 'hl=ko&gl=KR&ceid=KR:ko' : 'hl=en&gl=US&ceid=US:en';
      const feed = await loadFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(`${rule.queries[i]} when:${days}d`)}&${locale}`, 3000);
      // 개인 사생활 기사는 답변의 근거로 쓰지 않는다.
      items = withSecondSearch(items, rule.select(feed.filter(item => /^https:\/\//.test(item.link) && !isPrivateLife(item.title))));
    } catch { hadFailure = true; }
  }
  return { items, names: rule.names, unavailable: hadFailure };
}
async function collect(symbol: string, period: AssistantPeriod, fund: boolean, now: number, session?: AssistantSessionSelection, industryFocus: AssistantIndustry[] = [], comparison?: WindowComparison, otherSession?: AssistantSessionSelection): Promise<AssistantEvidencePacket> {
  const stored = getStoredIndustry(symbol), canonical = stored.symbol;
  const kr = /(?:\.KS|\.KQ)$/.test(canonical) || ['^KS11', '^KQ11'].includes(canonical), us = ['^GSPC', '^IXIC'].includes(canonical) || /^[A-Z][A-Z0-9.-]{0,10}$/.test(canonical) && !canonical.includes('.');
  const benchmark: [string, string] | undefined = kr ? ((canonical.endsWith('.KQ') || canonical === '^KQ11') ? ['^KQ11', '코스닥 시장'] : ['^KS11', '코스피 시장']) : us ? ['^GSPC', '미국 대형주 시장(S&P 500)'] : undefined;
  const underlying = fundProfile(canonical)?.underlyingSymbol;
  const newsSymbol = underlying || canonical;
  const company = underlying ? getStoredIndustry(underlying) : stored;
  const group = industryGroup(company.industryId);
  const sectorKey = group && ['Semiconductors', 'Semiconductor Equipment & Materials'].includes(group.raw) ? 'semiconductors' : group?.parent;
  const sector = us && (!fund || underlying) && company.status === 'classified' ? SECTOR_BENCHMARKS[sectorKey ?? ''] : undefined;
  const industryBenchmarks = industryFocus.map(industry => (kr ? KR_INDUSTRY_BENCHMARKS : ASSISTANT_INDUSTRY_BENCHMARKS)[industry]);
  const primarySector = industryBenchmarks[0];
  const primarySymbol = primarySector?.[0] ?? canonical;
  const targets = [...new Map([underlying ? [underlying, companyName(underlying)] : undefined, ...industryBenchmarks, benchmark, sector].filter((v): v is [string, string] => !!v && v[0] !== primarySymbol).map(target => [target[0], target])).values()];
  const label = primarySector?.[1] ?? (({ '^KS11': '코스피', '^KQ11': '코스닥', '^GSPC': '미국 대형주 시장(S&P 500)', '^IXIC': '나스닥 종합지수' } as Record<string, string>)[canonical] || companyName(canonical));
  // 미국 개별 종목만: 최근 실적 발표 결과와 다음 발표일(종목 상세 카드와 같은 Finnhub 자료). 상품·지수·국내는 없다.
  const earningsSymbol = us && !fund && !underlying && !canonical.startsWith('^') ? canonical : undefined;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const [chartData, comparisonCharts, news, publications, marketFeed, policies, earnings] = await Promise.all([
    chart(primarySymbol), Promise.all(targets.map(([ticker]) => chart(ticker))),
    canonical.startsWith('^') ? Promise.resolve({ items: [], names: [], unavailable: false }) : companyNews(newsSymbol, session?.fromDay
      ? Math.min(70, Math.ceil((now - Date.parse(`${session.fromDay}T00:00:00+09:00`)) / 86400_000) + 3) : period === '1d' ? 7 : period === '5d' ? 14 : 35),
    // Reuse only the already-published projection; never launch collection or another model.
    bounded(readCompanyExplanations(), { cards: [], warnings: [] }),
    bounded(readMarketWatch(now), { events: [], runs: [], servedAt: new Date(now).toISOString() }),
    bounded(readOfficialPolicies(), { cards: [], warnings: [] }),
    earningsSymbol ? bounded(getEarningsReports(earningsSymbol, day(now - 20 * 86400_000), day(now + 130 * 86400_000)), [] as EarningsReport[]) : Promise.resolve([] as EarningsReport[]),
  ]);
  const selectedPeriod = period;
  const reference = session?.reference ?? 'latest';
  let price = parseAssistantPrice(primarySymbol, label, chartData, period, now, session?.throughDay, session?.fromDay);
  let otherPrice = comparison && (comparison.other.reference === 'latest' || otherSession)
    ? parseAssistantPrice(primarySymbol, label, chartData, comparison.other.period, now, otherSession?.throughDay, otherSession?.fromDay) : null;
  const differentSessions = comparison && comparison.other.reference !== reference;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: kr ? 'Asia/Seoul' : 'America/New_York' }).format(new Date(now));
  if (differentSessions && reference === 'latest' && price?.day !== today) price = null;
  if (differentSessions && comparison.other.reference === 'latest' && otherPrice?.day !== today) otherPrice = null;
  if (price && otherPrice && (differentSessions ? price.day === otherPrice.day : price.day !== otherPrice.day)) otherPrice = null;

  let otherWindow: AssistantEvidencePacket['otherWindow'];
  if (comparison && otherPrice) {
    const sign = comparison.direction === 'up' ? 1 : comparison.direction === 'down' ? -1 : 0;
    if (price && sign && Math.sign(price.changePercent) !== sign && Math.sign(otherPrice.changePercent) === sign) {
      otherWindow = { period, reference, price };
      period = comparison.other.period;
      price = otherPrice;
    } else {
      otherWindow = { ...comparison.other, price: otherPrice };
    }
  }
  const others = targets.map(([ticker, name], index) => parseAssistantPrice(ticker, name, comparisonCharts[index], period, now, session?.throughDay, session?.fromDay));
  const companyNames = usCompanyNames(newsSymbol);
  const packet: AssistantEvidencePacket = { version: 1, symbol: canonical, subjectName: companyName(newsSymbol), ...(companyNames?.length ? { companyNames } : {}), period, checkedAt: new Date(now).toISOString(),
    ...(price ? { price } : {}), ...(otherWindow ? { otherWindow } : {}), ...(session ? { session } : {}), ...(industryFocus.length ? { industryFocus } : {}), comparisons: [], evidence: [], gaps: [] };
  if (!price) packet.gaps.push(differentSessions && reference === 'latest'
    ? '오늘 날짜의 가격을 확인하지 못했어요. 전 거래일의 등락은 비교 자료로만 사용하세요.'
    : session?.fromDay ? `${session.reference === 'lastMonth' ? '지난달' : '지난주'} 거래일의 가격을 확인하지 못했어요. 다른 날짜의 가격으로 대신하지 않았어요.`
    : '비교할 가격을 확인하지 못했어요. 자료 누락·지연·주식 분할 여부를 확인해야 해요.');
  if (price) {
    packet.comparisons = others.filter((q): q is PriceComparison => !!q && comparablePrices(price, q));
    if (packet.comparisons.length < targets.length) packet.gaps.push('거래일·비교 시작일·시각이 맞지 않거나 받지 못한 비교 자료는 제외했어요.');
    if (!sector && !fund && !canonical.startsWith('^')) packet.gaps.push('이 종목과 비교할 업종 가격은 연결하지 못했어요.');
    for (const [index, q] of [price, ...packet.comparisons].entries()) {
      packet.evidence.push({ id: `P${index + 1}`, kind: 'price', title: q.label,
        text: `${q.baselineDay} 종가 대비 ${q.day} 마지막 정규장 가격의 변화 ${q.changePercent}%. 가격 ${q.price} ${q.symbol.startsWith('^') ? '포인트' : q.currency}. ${q.intradayLowChangePercent !== undefined ? `마지막 거래일의 장중 최저 가격은 전일 종가 대비 ${q.intradayLowChangePercent}%, 최고는 ${q.intradayHighChangePercent}%. 최저 가격은 전일 종가보다 ${q.intradayLowChangePercent < 0 ? '낮았음' : q.intradayLowChangePercent > 0 ? '높았음(하락이 아님)' : '같았음'}. 장중 최저와 마지막 가격을 구분할 것.` : '장중 최저·최고 등락은 확인하지 못함.'} 확인 시각 ${q.at}. ${index ? `대상 종목과의 등락률 차이 ${(price.changePercent - q.changePercent).toFixed(2)}%포인트.` : ''} 배당금 제외. 실시간 보장 없음. 비슷하게 움직였다는 사실만으로 원인을 알 수 없음.`,
        url: `https://finance.yahoo.com/quote/${encodeURIComponent(q.symbol)}/history/`, publisher: 'Yahoo Finance', publishedAt: q.at, checkedAt: packet.checkedAt });
    }
  }
  if (otherWindow) {
    const alternate = otherWindow.price;
    const latestDay = differentSessions && otherWindow.reference === 'latest';
    if (latestDay) packet.latestPrice = alternate;
    const interval = latestDay ? '오늘' : differentSessions ? '직전 거래일' : otherWindow.period === '1d' ? '최근 1거래일' : otherWindow.period === '1m' ? '최근 20거래일' : '최근 5거래일';
    packet.evidence.push({ id: latestDay ? 'P99' : 'P98', kind: 'price', title: `${alternate.label} ${interval}`,
      text: `${alternate.baselineDay} 종가 대비 ${alternate.day} 가격 변화 ${alternate.changePercent}%.`,
      url: `https://finance.yahoo.com/quote/${encodeURIComponent(alternate.symbol)}/history/`, publisher: 'Yahoo Finance', publishedAt: alternate.at, checkedAt: packet.checkedAt });
  } else if (comparison) {
    packet.gaps.push(differentSessions && comparison.other.reference === 'latest' ? '오늘 날짜의 가격 자료를 추가 조회했지만 확인하지 못했어요.' : '함께 비교할 기간의 시세를 확인하지 못했어요.');
  }
  if (selectedPeriod !== period) packet.gaps.push('질문에 기간이 명시되지 않아 하루와 최근 5거래일을 함께 비교했어요. 기사 검색은 질문의 등락 방향과 맞는 기간을 기준으로 했어요.');
  const cutoff = price ? Date.parse(price.at) : now;
  const earliest = price ? Date.parse(price.baselineDay) - 86400_000 : session?.fromDay ? Date.parse(session.fromDay) - 86400_000 : (session ? Date.parse(session.throughDay) : now) - 7 * 86400_000;
  const dayOf = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: kr ? 'Asia/Seoul' : 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  const throughDay = price?.day ?? session?.throughDay;
  const timely = (at: string) => Date.parse(at) >= earliest && Date.parse(at) <= now && (!throughDay || dayOf(at) <= throughDay);
  const relevant = leadStories(news.items.filter(item => timely(item.pubDate)), news.names).slice(0, 5);
  for (const [index, item] of relevant.entries()) packet.evidence.push({ id: `N${index + 1}`, kind: 'headline', scope: 'company', ...(!session ? { timing: Date.parse(item.pubDate) > cutoff ? 'after-price' as const : 'before-price' as const } : {}), title: item.title.slice(0, 400),
    text: `검색에서 받은 기사 제목만 확인함. 본문·보도 사실·${moveCause(priceMoveNoun(price?.changePercent))}은 확인하지 못함.`, url: item.link,
    publisher: item.source.slice(0, 100), publishedAt: new Date(item.pubDate).toISOString(), checkedAt: packet.checkedAt });
  if (!canonical.startsWith('^') && !relevant.length) packet.gaps.push(news.unavailable ? '뉴스 검색을 완료하지 못했어요. 소식이 없다는 뜻은 아니에요.' : '비교 기간과 마지막 가격 확인 시각에 맞는 회사 뉴스 제목을 찾지 못했어요.');
  if (news.items.some(item => Date.parse(item.pubDate) > cutoff)) packet.gaps.push('가격 확인 후 나온 기사도 있어요. 기사가 나온 시각과 사건이 일어난 시각은 다를 수 있어요.');
  for (const [index, card] of publications.cards.filter(card => card.symbol === canonical && timely(card.publishedAt) && Date.parse(card.publishedAt) <= cutoff).slice(0, 2).entries()) {
    const source = card.sources.find(s => /^https:\/\//.test(s.url));
    if (!source) continue;
    packet.evidence.push({ id: `D${index + 1}`, kind: 'publication', title: card.title, text: `${card.summary}\n${card.meaning}\n${card.path}\n${card.condition}`.slice(0, 1800),
      url: source.url, publisher: source.label, publishedAt: card.publishedAt, checkedAt: card.checkedAt });
  }
  const market = kr ? 'kr' : us ? 'us' : undefined;
  const relevance = (title: string) => kr
    ? (/코스피|코스닥|한국\s*증시|국내\s*증시/.test(title) ? 4 : /日\s*증시|일본\s*증시|닛케이/.test(title) ? -4 : 0)
    : /미국\s*증시|뉴욕\s*증시|나스닥|S&P|Wall Street|U\.S\. stocks|Nasdaq/i.test(title) ? 4 : 0;
  const events = marketFeed.events.filter(event => (event.market === market || event.market === 'global' && (event.sectors.includes(sectorKey as never) || industryFocus.some(industry => event.sectors.includes(industry as never))))
    && ['market-news', 'industry-news'].includes(event.kind));
  // Article dates below determine relevance, not the RSS batch's last polling time.
  const marketSources = [...new Map(events.flatMap(event => event.sources.filter(source => source.title && /^https:\/\//.test(source.url) && timely(source.at))
    .map(source => ({ ...source, scope: event.kind === 'industry-news' ? 'industry' as const : 'market' as const }))).map(source => [source.url, source])).values()]
    .filter(source => relevance(source.title ?? '') >= 0)
    .sort((a, b) => relevance(b.title ?? '') - relevance(a.title ?? '') || Date.parse(b.at) - Date.parse(a.at)).slice(0, 4);
  for (const [index, source] of marketSources.entries()) packet.evidence.push({ id: `M${index + 1}`, kind: 'headline', scope: source.scope,
    ...(!session ? { timing: Date.parse(source.at) > cutoff ? 'after-price' as const : 'before-price' as const } : {}), title: source.title!.slice(0, 400), text: '시장·업종 관련 검색에서 수집한 기사 제목. 본문과 주가 변동 원인은 확인하지 못함.',
    url: source.url, publisher: source.label, publishedAt: source.at, checkedAt: marketFeed.servedAt });
  if (!marketSources.length) {
    // Describe the market's own move in the window (the benchmark), falling back to the subject's move.
    const marketMove = priceMoveNoun(packet.comparisons.find(q => q.symbol === benchmark?.[0])?.changePercent ?? price?.changePercent);
    packet.gaps.push(`비교 기간에 맞는 시장 전체 소식을 연결하지 못했어요. 회사 뉴스만으로는 시장 전체의 ${withEulReul(marketMove)} 설명할 수 없어요.`);
  }
  for (const [index, card] of policies.cards.filter(card => (card.market === market || card.market === 'us' && market === 'kr') && timely(card.publishedAt) && Date.parse(card.publishedAt) <= cutoff).entries()) {
    packet.evidence.push({ id: `F${index + 1}`, kind: 'publication', scope: 'market', title: card.title,
      text: `${card.summary} ${card.meaning} ${card.path.join(' ')} ${card.condition}`, url: card.sourceUrl, publisher: card.authority === 'fed' ? '미국 연방준비제도' : '한국은행',
      publishedAt: card.publishedAt, checkedAt: card.checkedAt });
  }
  const earningsSource = earningsEvidence(earnings, now, packet.checkedAt);
  if (earningsSource) packet.evidence.push(earningsSource);
  return packet;
}

const kstLabel = (iso: string) => {
  const kst = new Date(Date.parse(iso) + 9 * 3600_000);
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}`;
};
const usLabel = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
/**
 * 최근 10일 안의 실적 발표 결과(있으면)와 다음 발표일을 근거 하나로 넘긴다.
 * 2026-12-19: 마이크론 발표 다음 날 '오를까?'에 발표 사실도 숫자도 없이 회사 소개만 답했다.
 */
export function earningsEvidence(reports: readonly EarningsReport[], now: number, checkedAt: string): AssistantEvidence | undefined {
  const sorted = [...reports].filter(report => Number.isFinite(Date.parse(report.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const recent = sorted.filter(report => report.epsActual !== null && Date.parse(report.at) <= now && now - Date.parse(report.at) <= 10 * 86400_000).at(-1);
  const next = sorted.find(report => report.epsActual === null && Date.parse(report.at) > now);
  // 분기마다 발표하므로 다음 발표는 보통 100일 안에 있다. '앞으로 무엇을 보면 되나'의 답이 된다.
  if (!recent && !(next && Date.parse(next.at) - now <= 100 * 86400_000)) return undefined;
  const when = (report: EarningsReport) => report.session === 'amc' ? `미국 ${usLabel(report.date)} 장 마감 뒤(한국 시간 ${kstLabel(report.at)} 이후)`
    : report.session === 'bmo' ? `미국 ${usLabel(report.date)} 장 시작 전(한국 시간 ${kstLabel(report.at)} 전)` : `미국 ${usLabel(report.date)}(정확한 시각 미확인)`;
  const period = (report: EarningsReport) => report.year && report.quarter ? `${report.year} 회계연도 ${report.quarter}분기 ` : '';
  const parts: string[] = [];
  if (recent) {
    parts.push(`${when(recent)}에 ${period(recent)}실적을 발표했음.`);
    parts.push(...earningsResultLines({ epsActual: recent.epsActual!, epsEstimate: recent.epsEstimate, revenueActual: recent.revenueActual, revenueEstimate: recent.revenueEstimate }).map(line => line.replace(/어요$/, '음') + '.'));
    parts.push('시장 예상은 발표 전 애널리스트 추정치의 평균. 숫자는 Finnhub 집계이며 회사 발표문과 회계 기준(조정 여부)이 다를 수 있음. 발표 내용(사업별 설명·다음 분기 회사 전망)과 발표 뒤 주가 반응의 이유는 이 자료에 없음.');
  }
  if (next) parts.push(`다음 실적 발표 예정: ${when(next)}. 회사 사정에 따라 바뀔 수 있음.`);
  const subject = (recent ?? next)!;
  return { id: 'E1', kind: 'publication', scope: 'company', title: `${subject.symbol} ${recent ? '최근 실적 발표 결과' : '다음 실적 발표 일정'}`, text: parts.join(' '),
    url: 'https://finnhub.io/calendar', publisher: 'Finnhub 실적 일정', publishedAt: recent?.at ?? checkedAt, checkedAt };
}
