import type { CompanyResearch } from './assistantCompanyResearch';
import { repeatedAssistantDetails } from './assistantRepeatedDetails';
import { answerSentences, withoutQuestionHeading } from './answerParagraphs';
import { outlookComparisonIssue } from './assistantOutlookComparison';
import { asksOnlySectorPrices, isOutlookDetailQuestion, isSectorOutlookText } from './assistantSectorOutlook';
/** Public evidence contract. No account information or generated text is evidence. */
import type { AssistantSessionReference, AssistantSessionSelection } from './assistantSession';
import { usCalendarDay } from '@/config/usTradingCalendar';
import { getUsTradingSession } from '@/utils/usTradingSession';
export const ASSISTANT_PERIODS = ['1d', '5d', '1m'] as const;
export type AssistantPeriod = typeof ASSISTANT_PERIODS[number];
export const ASSISTANT_INDUSTRIES = ['semiconductors', 'technology'] as const;
export type AssistantIndustry = typeof ASSISTANT_INDUSTRIES[number];
export const ASSISTANT_INDUSTRY_BENCHMARKS: Record<AssistantIndustry, [string, string]> = {
  semiconductors: ['SOXX', '미국 반도체 기업을 담은 SOXX ETF'],
  technology: ['XLK', '미국 기술주를 담은 XLK ETF'],
};
export const KR_INDUSTRY_BENCHMARKS: Record<AssistantIndustry, [string, string]> = {
  semiconductors: ['091160.KS', 'KODEX 반도체 ETF'],
  technology: ['266370.KS', 'KODEX IT ETF'],
};
export const INDUSTRY_TOPICS = {
  semiconductors: { name: '반도체', englishName: 'semiconductor stocks', reporting: /반도체|semiconductor|chip (?:stocks|shares|sector)/i },
  technology: { name: '기술주', englishName: 'technology stocks', reporting: /기술주|기술\s*업종|정보기술|\bIT\s*(?:주|업종|기업)|tech(?:nology)? (?:stocks|shares|sector)/i },
};
export function industryQuotes(packet: AssistantEvidencePacket) {
  const benchmarks = packet.symbol === '^KS11' ? KR_INDUSTRY_BENCHMARKS : ASSISTANT_INDUSTRY_BENCHMARKS;
  const quotes = [packet.price, ...packet.comparisons];
  return (packet.industryFocus ?? []).map(industry => {
    const [symbol] = benchmarks[industry];
    return { industry, symbol, price: quotes.find(quote => quote?.symbol === symbol) };
  });
}
export const ASSISTANT_PERIOD_LABELS: Record<AssistantPeriod, string> = { '1d': '최근 거래일', '5d': '최근 5거래일', '1m': '최근 20거래일' };
export interface AssistantEvidence {
  id: string; scope?: 'company' | 'industry' | 'market'; timing?: 'before-price' | 'after-price'; kind: 'price' | 'headline' | 'publication' | 'reference' | 'article'; title: string; text: string;
  url: string; publisher: string; publishedAt: string; checkedAt: string;
  /** Publisher clock when independently available alongside the publication date. */
  publishedInstant?: string;
}
export interface PriceComparison {
  symbol: string; label: string; day: string; baselineDay: string; at: string;
  price: number; changePercent: number; currency: string; intradayLowChangePercent?: number; intradayHighChangePercent?: number;
  timeBasis?: 'retrieval';
  sessionState?: 'intraday' | 'closed' | 'unknown';
}
export interface ReportedPriceMove { symbol: string; day: string; sourceId: string; passage: string }
export interface AssistantEvidencePacket {
  /** A forward-looking sector question seeks recent business reporting, irrespective of price direction. */
  sectorOutlook?: true;
  /** Short, attributed excerpt selected by the server before article bodies are removed. */
  reportedMove?: ReportedPriceMove;
  otherReportedMove?: ReportedPriceMove;
  companyResearch?: CompanyResearch;
  version: 1; symbol: string; period: AssistantPeriod; checkedAt: string; subjectName?: string;
  /** 미국 회사를 기사에서 부르는 이름들(서버가 정한다). 기사가 이 회사 이야기인지 확인할 때 쓴다. */
  companyNames?: readonly string[];
  otherWindow?: { period: AssistantPeriod; reference: AssistantSessionReference; price: PriceComparison };
  price?: PriceComparison; latestPrice?: PriceComparison; comparisons: PriceComparison[];
  evidence: AssistantEvidence[]; gaps: string[];
  session?: AssistantSessionSelection;
  sessionUnavailable?: true;
  industryFocus?: AssistantIndustry[];
}
export interface AssistantInsight { kind: 'observation' | 'interpretation'; text: string; evidenceIds: string[] }

export function outlookTopicMatches(industry: AssistantIndustry, text: string) {
  if (INDUSTRY_TOPICS[industry].reporting.test(text)) return true;
  return industry === 'semiconductors' ? /\bchip\s*(?:makers?|industry)\b/i.test(text)
    : /(?:정보\s*기술|기술)\s*기업|\bIT\s*(?:수출|산업)|\b(?:tech|technology)\s+(?:companies|firms|industry)\b/i.test(text);
}

/** A market wrap can contain one relevant paragraph amid unrelated index and flow statistics. */
export function sectorOutlookReporting(packet: AssistantEvidencePacket | undefined, focus: AssistantIndustry[]) {
  const matches = (text: string) => focus.some(industry => outlookTopicMatches(industry, text));
  return (packet?.evidence ?? []).flatMap(source => {
    if (source.kind !== 'article' && source.kind !== 'publication') return [];
    const passages = source.text.split(/\n+|(?<=[.!?。])\s+(?=[가-힣A-Z])/).map(line => line.trim());
    const body = passages.filter(line => line.length > 0 && line !== source.title
      && (matches(line) || !(/코스피|코스닥|유가증권시장|증시\s*전체|시장\s*전체/.test(line) && /순매수|순매도|순유입|순유출/.test(line))));
    if (!body.length) return [];
    if (source.scope === 'industry' && matches(source.title) && body.some(matches)) return [{ ...source, text: body.join('\n') }];
    const relevant = body.filter((line, index) => matches(line) || (index > 0 && matches(body[index - 1])
      && /^(?:다만|아직|그러나|하지만|반면|However\b|But\b)/i.test(line)));
    return relevant.length ? [{ ...source, text: relevant.join('\n') }] : [];
  });
}
export function comparablePrices(target: PriceComparison, comparison: PriceComparison) {
  return target.day === comparison.day && target.baselineDay === comparison.baselineDay
    && target.currency === comparison.currency
    && (target.sessionState === 'closed' && comparison.sessionState === 'closed'
      || Math.abs(Date.parse(target.at) - Date.parse(comparison.at)) <= 30 * 60_000);
}

/** Unadjusted close-to-close prices; reject split windows instead of misreading splits as crashes. */
/** With `fromDay`, the window is every session from `fromDay` through `throughDay` (a calendar week or month):
 * the baseline is the last close before `fromDay`, never a fixed session count. */
export function parseAssistantPrice(symbol: string, label: string, input: unknown, period: AssistantPeriod, now = Date.now(), throughDay?: string, fromDay?: string): PriceComparison | null {
  const result = (input as { chart?: { result?: Array<{
    meta?: { regularMarketTime?: number; regularMarketPrice?: number; currency?: string; exchangeTimezoneName?: string };
    timestamp?: number[]; indicators?: { quote?: Array<{ close?: (number | null)[]; low?: (number | null)[]; high?: (number | null)[] }> };
    events?: { splits?: Record<string, { date?: number }> };
  }> } })?.chart?.result?.[0];
  const meta = result?.meta, times = result?.timestamp, closes = result?.indicators?.quote?.[0]?.close;
  const currency = meta?.currency || ({ '^GSPC': 'USD', '^IXIC': 'USD', '^KS11': 'KRW', '^KQ11': 'KRW' } as Record<string, string>)[symbol];
  if (!meta?.regularMarketTime || !currency || !meta.exchangeTimezoneName || !times || !closes || times.length !== closes.length) return null;
  const at = meta.regularMarketTime * 1000;
  if (at > now + 60_000 || now - at > 7 * 86400_000) return null;
  const date = (seconds: number) => new Intl.DateTimeFormat('en-CA', { timeZone: meta.exchangeTimezoneName, year: 'numeric', month: '2-digit', day: '2-digit' }).format(seconds * 1000);
  try {
    if (times.some((t, i) => !Number.isFinite(t) || t * 1000 > now + 60_000 || i > 0 && t <= times[i - 1])) return null;
    const rows = times.map((t, i) => ({ t, c: closes[i], index: i }));
    if (!rows.length || date(rows.at(-1)!.t) !== date(meta.regularMarketTime)) return null;
    // 한국 장 마감 뒤 자정 무렵에는 마지막 일봉의 종가가 비어서 오는 일이 있다. 같은 거래일의
    // 마지막 체결가(regularMarketPrice)가 있으면 그 값으로 채운다. 다른 날의 가격으로 대신하지 않는다.
    const lastRow = rows.at(-1)!;
    if (lastRow.c == null && typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0) lastRow.c = meta.regularMarketPrice;
    const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
    if (throughDay !== undefined && !validDay(throughDay)) return null;
    if (fromDay !== undefined && (!throughDay || !validDay(fromDay) || fromDay > throughDay)) return null;
    const selected = throughDay ? rows.filter(row => date(row.t) <= throughDay) : rows;
    const count = fromDay ? selected.filter(row => date(row.t) >= fromDay).length : period === '1d' ? 1 : period === '5d' ? 5 : 20;
    // A calendar window without a single session (a holiday week) has nothing to compare.
    if (count < 1 || selected.length <= count) return null;
    const window = selected.slice(-count - 1), first = window[0], last = window.at(-1)!;
    // A fixed past window can end more than a week ago; the feed itself must still be current (checked above).
    if (!fromDay && now - last.t * 1000 > 7 * 86400_000) return null;
    if (window.some(r => typeof r.c !== 'number' || !Number.isFinite(r.c) || r.c <= 0)) return null;
    // Missing sessions/suspended quotes cannot silently stretch a short comparison into months.
    if (window.some((r, i) => i > 0 && r.t - window[i - 1].t > 7 * 86400)) return null;
    if (new Set(window.map(r => date(r.t))).size !== window.length) return null;
    if (Object.values(result?.events?.splits ?? {}).some(s => !s.date || date(s.date) > date(first.t) && date(s.date) <= date(last.t))) return null;
    // A missing split event is not proof of a real collapse. Quarantine extreme
    // daily discontinuities until independently verified, even inside a longer window.
    if (window.some((r, i) => i > 0 && (r.c! / window[i - 1].c! < 0.5 || r.c! / window[i - 1].c! > 2))) return null;
    const priorClose = rows[last.index - 1]?.c;
    const low = result?.indicators?.quote?.[0]?.low?.[last.index], high = result?.indicators?.quote?.[0]?.high?.[last.index];
    const range = typeof low === 'number' && Number.isFinite(low) && low > 0 && typeof high === 'number' && Number.isFinite(high) && high >= low && last.c! >= low && last.c! <= high && typeof priorClose === 'number' && priorClose > 0
      ? { intradayLowChangePercent: Number(((low / priorClose - 1) * 100).toFixed(2)), intradayHighChangePercent: Number(((high / priorClose - 1) * 100).toFixed(2)) } : {};
    const selectedDay = date(last.t);
    const usSession = meta.exchangeTimezoneName === 'America/New_York' ? getUsTradingSession(new Date(at)) : undefined;
    const calendar = usCalendarDay(selectedDay);
    // The latest daily bar can still be forming. A post-close fetch does not
    // turn a delayed intraday quote into a confirmed closing price.
    // 한국 정규장은 15:30에 끝난다. 마지막 체결이 그 시각 이후거나 그날 18시가 지났으면 마감으로 본다
    // (개장이 늦춰지는 날에도 장중을 마감으로 부르지 않기 위한 여유).
    const krClose = meta.exchangeTimezoneName === 'Asia/Seoul' ? Date.parse(`${selectedDay}T15:30:00+09:00`) : undefined;
    const sessionState = krClose !== undefined
      ? at >= krClose || now >= krClose + 150 * 60_000 ? 'closed' : now >= Date.parse(`${selectedDay}T09:00:00+09:00`) ? 'intraday' : 'unknown'
      : usSession && calendar.known && !calendar.holiday
      ? selectedDay < date(meta.regularMarketTime) || usSession.phase === 'post' ? 'closed' : usSession.phase === 'open' ? 'intraday' : 'unknown'
      : 'unknown';
    return { ...range, sessionState, ...(throughDay ? { timeBasis: 'retrieval' as const } : {}), symbol, label, day: selectedDay, baselineDay: date(first.t), at: new Date(throughDay ? now : at).toISOString(), price: last.c!,
      changePercent: Number(((last.c! / first.c! - 1) * 100).toFixed(2)), currency };
  } catch { return null; }
}
export function validateAssistantInsights(value: unknown, packet?: AssistantEvidencePacket): value is AssistantInsight[] {
  if (!Array.isArray(value) || value.length > 3) return false;
  return value.every(item => item && ['observation', 'interpretation'].includes(item.kind)
    && typeof item.text === 'string' && item.text.trim().length > 0 && item.text.length <= 350
    && Array.isArray(item.evidenceIds) && item.evidenceIds.length >= 1 && item.evidenceIds.length <= 3
    && new Set(item.evidenceIds).size === item.evidenceIds.length
    && item.evidenceIds.every((id: unknown) => typeof id === 'string' && packet?.evidence.some(e => e.id === id)));
}

/** Reject the observed sign inversion and invented percentage figures; this is not universal fact verification. */
export function assistantPriceClaimIssue(report: Record<string, unknown>, packet?: AssistantEvidencePacket) {
  const texts = [report.currentStatus, report.outlookDetailQuestion, ...(Array.isArray(report.keyAdvice) ? report.keyAdvice : []),
    ...(Array.isArray(report.assistantInsights) ? report.assistantInsights.map(item => item?.text) : [])].filter((v): v is string => typeof v === 'string');
  if (texts.some(text => /\b[APNMDFRE]\d+\b/.test(text))) return 'unknown_evidence_id';
  if (!packet?.price) return undefined;
  if (packet.latestPrice && texts.some(text => /(?:내리고|떨어지고)\s*있지\s*않/.test(text))) return 'unsupported_intraday_denial';
  if (packet.price.sessionState === 'intraday' && texts.some(text => /(?:상승|하락|보합)\s*마감(?:했|한|하|이|으로)|마감\s*기준(?:으로|으론)?\s*(?:올|오|내|떨|하락|상승|[+-]?\d)/.test(text))) return 'intraday_described_as_close';
  const prices = [packet.price, ...packet.comparisons, ...[packet.latestPrice, packet.otherWindow?.price].filter((price): price is PriceComparison => !!price)];
  // Restrict "only X fell" to the compared subjects. A generic Korean word
  // ending in 만 also matched conjunctions such as "다만" and "하지만".
  const subjectNames = [...new Set(prices.flatMap(price => [price.symbol, price.label, price.label.split(/[\s(]/)[0]]))]
    .filter(Boolean).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const onlySubject = new RegExp(`(?:이\\s*(?:회사|종목)|해당\\s*종목|(?<![가-힣A-Za-z0-9])(?:${subjectNames.join('|')}))만(?![의큼]).{0,12}(?:떨어|하락|내려|급락)`);
  if (packet.price.changePercent < 0 && packet.comparisons.some(price => price.changePercent < 0)
    && texts.some(text => onlySubject.test(text) && !/(?:떨어진|하락한|내려간|급락한)\s*(?:것은|것이|건)?\s*(?:아니|아닙)/.test(text))) return 'unsupported_exclusive_decline';
  const values = prices.flatMap(q => [q.changePercent, q.intradayLowChangePercent, q.intradayHighChangePercent]).filter((n): n is number => typeof n === 'number');
  for (const text of texts) {
    if (/^(?:예를 들어|가령|가상 예|가정한 예)/.test(text)) continue;
    for (const match of text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*%(?!포인트)([^.!?。%]{0,16})/g)) {
      const number = Number(match[1]), tail = match[2];
      const precision = match[1].split('.')[1]?.length ?? 0;
      const candidates = values.filter(v => Math.abs(Number(Math.abs(v).toFixed(precision)) - Math.abs(number)) < .000001);
      // Headline figures are reported claims, not verified quotes; do not invent absent percentages.
      if (!candidates.length) {
        if (!packet.evidence.some(e => e.kind !== 'price' && `${e.title} ${e.text}`.includes(match[1] + '%'))) return 'unverified_percentage';
        continue;
      }
      if ((/^\s*(?:까지\s*)?(?:하락|내려|내렸|낮|떨어|빠졌)/.test(tail) || match[1].startsWith('-')) && candidates.every(n => n > 0)) return 'inverted_decline';
      if ((/^\s*(?:까지\s*)?(?:상승|올라|올랐|높)/.test(tail) || match[1].startsWith('+')) && candidates.every(n => n < 0)) return 'inverted_rise';
    }
  }
  return undefined;
}

export function assistantPriceClaimsMatch(report: Record<string, unknown>, packet?: AssistantEvidencePacket) {
  return assistantPriceClaimIssue(report, packet) === undefined;
}

/** Catch the observed midterm-to-presidential-election substitution; this is not a general fact checker. */
export function assistantElectionClaimsMatch(report: Record<string, unknown>, packet?: AssistantEvidencePacket) {
  if (!packet) return true;
  const source = packet.evidence.filter(e => e.kind === 'article').map(e => `${e.title} ${e.text}`).join(' ');
  const midterm = /중간\s*선거|midterm/i.test(source);
  const presidential = /대통령\s*선거|대선|presidential\s*election/i;
  if (!midterm || presidential.test(source)) return true;
  const text = [report.currentStatus, report.outlookDetailQuestion, ...(Array.isArray(report.keyAdvice) ? report.keyAdvice : []),
    ...(Array.isArray(report.assistantInsights) ? report.assistantInsights.map(item => item?.text) : [])].filter(value => typeof value === 'string').join(' ');
  return !presidential.test(text);
}

/** Validate explicit money amounts against supplied sources, without inventing an exchange rate. */
export function assistantMoneyClaimsMatch(report: Record<string, unknown>, packet?: AssistantEvidencePacket) {
  if (!packet) return true;
  const money = (text: string) => {
    const values: Array<{ currency: string; amount: number }> = [];
    const pattern = /(?:(US\$|\$|USD|KRW|₩)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(trillion|billion|million|bn|조|억|만|천)?\s*(달러|원|USD|KRW|dollars?)?/gi;
    const factors: Record<string, number> = { trillion: 1e12, billion: 1e9, million: 1e6, bn: 1e9, 조: 1e12, 억: 1e8, 만: 1e4, 천: 1e3 };
    // "3조4000억원"은 하나의 금액이다. 조와 억을 따로 읽으면 같은 값을 "3.4조 원"으로 쓴 답을 틀렸다고 거절한다.
    text = text.replace(/(\d[\d,]*(?:\.\d+)?)\s*조\s*(\d[\d,]*(?:\.\d+)?)\s*억\s*(달러|원)/g, (_, trillions: string, hundredMillions: string, unit: string) => {
      values.push({ currency: unit === '원' ? 'KRW' : 'USD', amount: Number(trillions.replaceAll(',', '')) * 1e12 + Number(hundredMillions.replaceAll(',', '')) * 1e8 });
      return ' ';
    });
    for (const match of text.matchAll(pattern)) {
      const unit = match[1] || match[4];
      if (!unit) continue;
      values.push({ currency: /KRW|₩|원/i.test(unit) ? 'KRW' : 'USD', amount: Number(match[2].replaceAll(',', '')) * (factors[match[3]?.toLowerCase()] ?? 1) });
    }
    return values;
  };
  const sourceAmounts = packet.evidence.filter(e => e.kind !== 'headline').flatMap(e => money(e.title + '\n' + e.text));
  for (const price of [packet.price, packet.latestPrice, packet.otherWindow?.price, ...packet.comparisons]) if (price) sourceAmounts.push({ currency: price.currency, amount: price.price });
  const texts = [report.currentStatus, report.outlookDetailQuestion, ...(Array.isArray(report.keyAdvice) ? report.keyAdvice : []),
    ...(Array.isArray(report.assistantInsights) ? report.assistantInsights.map(item => item?.text) : [])].filter((value): value is string => typeof value === 'string');
  return texts.every(text => /^(?:예를 들어|가령|가상 예|가정한 예)/.test(text) || money(text).every(claim => sourceAmounts.some(source => source.currency === claim.currency && Math.abs(source.amount - claim.amount) <= Math.max(0.01, Math.abs(source.amount) * 0.000001))));
}

/** Check only the opening the reader can trace directly to its displayed sources. */
export function outlookOpeningIssue(report: Record<string, unknown>, packet?: AssistantEvidencePacket) {
  if (!packet?.sectorOutlook || !packet.industryFocus?.length || typeof report.currentStatus !== 'string') return;
  const sentences = answerSentences(report.currentStatus);
  if (sentences.length > 2 || report.currentStatus.length > 180) return 'outlook_opening';
  const reporting = sectorOutlookReporting(packet, packet.industryFocus);
  if (!reporting.length || !validateAssistantInsights(report.assistantInsights, packet)) return;
  const lead = sentences[0];
  const claims = report.assistantInsights.filter(item => item.text === lead);
  if (claims.length !== 1 || claims[0].kind !== 'observation') return 'outlook_source';
  const ids = claims[0].evidenceIds;
  const cited = reporting.filter(source => ids.includes(source.id));
  if (cited.length !== ids.length) return 'outlook_source';
  const articleText = cited.map(source => source.title + '\n' + source.text).join('\n').replaceAll(',', '');
  const percentValues = (text: string) => Array.from(text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi), m => Number(m[1]));
  const supportedRates = percentValues(articleText);
  if (percentValues(lead).some(rate => !supportedRates.includes(rate))
    || !assistantMoneyClaimsMatch({ currentStatus: lead }, { ...packet, evidence: cited, comparisons: [], price: undefined, latestPrice: undefined, otherWindow: undefined })) return 'outlook_source';
  // A quantified change needs its baseline. Do not apply this to the level of a margin or a market share.
  const change = /(?:%|배)(?:가량|\s*정도|\s*가까이)?\s*(?:나|가|로|는|넘게)?\s*(?:늘|증가|줄|감소|커졌|뛰)|(?:두|세|네|\d+(?:\.\d+)?)\s*배(?:였|예요|에\s*달)/;
  if (change.test(lead)) {
    const baselines = [
      /전년|지난해|작년|1년\s*전|year.over.year|year.earlier/i,
      /전월|지난달|한\s*달\s*전|month.over.month|previous\s+month/i,
      /전\s*분기|지난\s*분기|직전\s*분기|quarter.over.quarter|previous\s+quarter/i,
    ];
    const available = baselines.filter(basis => basis.test(articleText));
    if (available.length && !available.some(basis => basis.test(lead))) return 'outlook_comparison';
  }
  return outlookComparisonIssue(report, lead, cited, reporting);
}

const sourceLabel: Record<AssistantEvidence['kind'], string> = {
  article: '해당 보도', publication: '공개 발표', price: '시세 자료', reference: '참고 자료', headline: '기사 제목 자료',
};
const vowelParticle: Record<string, string> = { 은: '는', 이: '가', 을: '를', 으로: '로', 으로는: '로는', 과: '와' };
const sourceMarker = /([ \t]*)(\[[APNMDFRE]\d+(?:\s*[,·]\s*[APNMDFRE]\d+)*\]|\([APNMDFRE]\d+\)|\b[APNMDFRE]\d+\b)((?:에서는|으로는|에는|에서|에게|으로|은|는|이|가|을|를|에|의|도|로|과|와)(?=\s|[,.!?。]|$))?/g;
// Delete only a complete source-handling aside. A sentence containing a business fact still needs its attribution.
const undatedSourceAside = /(^|[.!?。]\s+|\n+)\[?([APNMDFRE]\d+)\]?(?:은|는)\s*(?:날짜|게시일|발행일)(?:가|이)?\s*없는\s*(?:공식\s*)?(?:회사|기업|제품)\s*소개(?:\s*자료)?(?:라서?|이므로)\s*(?:사업|기업|제품)\s*설명에만\s*(?:써요|사용해요|참고해요|썼어요|사용했어요|참고했어요)\.(?=\s|$)/g;

/** Public source links retain their IDs; visible prose uses a grammatical source name when the ID was the subject. */
/** "HBM이 뭐야?" needs no "자료에 회사별 매출이 없어서 말할 수 없어요". Keep such notes only when the reader asked about a move or its cause. */
const ASKS_ABOUT_MOVE = /왜|이유|원인|올랐|올라|내렸|내려|떨어|빠졌|하락|상승|움직|급등|급락|뉴스|소식|사도|살까|사면|팔까|팔아/;
const UNASKED_DATA_NOTE = /(?:^|(?<=[.!?。]\s*)|(?<=\n))[^.!?。\n]*(?:자료|근거)(?:에는|에|로는)[^.!?。\n]*(?:없어서|없으므로|(?:담겨\s*있지|들어\s*있지|제공되지|포함되지)\s*않아서)[^.!?。\n]*(?:말할|말씀드릴|확인할|알\s*수)\s*(?:수\s*)?없어요[.!?。]?/g;
export function withoutUnaskedDataNote(text: string, question: string) {
  if (ASKS_ABOUT_MOVE.test(question)) return text;
  const cleaned = text.replace(UNASKED_DATA_NOTE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return cleaned.length >= 20 ? cleaned : text;
}
export function cleanAssistantAnswer(report: Record<string, unknown>, packet?: AssistantEvidencePacket, question?: string): Record<string, unknown> {
  const sources = new Map(packet?.evidence.map(e => [e.id, e]) ?? []);
  const clean = (value: unknown) => {
    if (typeof value !== 'string') return value;
    if (!sources.size) return value.trim();
    const prose = value.replace(undatedSourceAside, (match, prefix: string, id: string) =>
      sources.get(id)?.kind === 'reference' ? prefix.replace(/[ \t]+$/, '') : match);
    return prose.replace(sourceMarker, (match, space: string, marker: string, particle: string | undefined, offset: number) => {
      const ids = marker.match(/[APNMDFRE]\d+/g)!;
      if (!ids.every(id => sources.has(id))) return match;
      if (!particle) return /^[\s.,!?。]|^$/.test(prose.slice(offset + match.length)) ? '' : space;
      const before = prose.slice(0, offset);
      // Inline parentheses interrupting a noun and its particle should simply disappear.
      if (!space && /^[[(]/.test(marker) && /[가-힣A-Za-z0-9]$/.test(before)) return particle;
      const label = ids.length === 1 ? sourceLabel[sources.get(ids[0])!.kind] : '관련 자료';
      return space + label + (vowelParticle[particle] ?? particle);
    }).replace(/\n{3,}/g, '\n\n').trim();
  };
  const currentStatus = clean(question && typeof report.currentStatus === 'string'
    ? withoutUnaskedDataNote(withoutQuestionHeading(report.currentStatus, question), question) : report.currentStatus);
  const advice = Array.isArray(report.keyAdvice) ? report.keyAdvice.map(clean) : report.keyAdvice;
  const insights = Array.isArray(report.assistantInsights) ? report.assistantInsights.map(item => ({ ...item, text: clean(item.text) })) : report.assistantInsights;
  const repeated = typeof currentStatus === 'string' ? repeatedAssistantDetails(currentStatus, sources) : undefined;
  // The reading view attaches a sourced sentence to its occurrence in the opening.
  const outlook = packet?.industryFocus?.length && question && isSectorOutlookText(question);
  const retainedInsights = repeated && validateAssistantInsights(insights, packet) ? insights.filter(item =>
    outlook && item.kind === 'observation' && typeof currentStatus === 'string' && currentStatus.includes(item.text) &&
      item.evidenceIds.some(id => ['article', 'publication'].includes(sources.get(id)?.kind ?? ''))
    || !repeated.repeatedInsight(item)) : insights;
  const caveats = [currentStatus, ...(Array.isArray(retainedInsights) ? retainedInsights.map(item => item.text) : [])].join(' ');
  const cleaned: Record<string, unknown> = { ...report, currentStatus,
    keyAdvice: repeated && Array.isArray(advice) && advice.length <= 2 && advice.every(item => typeof item === 'string' && item.length <= 350)
      ? advice.filter(item => !repeated.repeatedAdvice(item, caveats)) : advice,
    assistantInsights: retainedInsights,
    followUps: Array.isArray(report.followUps) ? report.followUps.map(clean) : report.followUps };
  if (!outlook || !Array.isArray(cleaned.keyAdvice) || !cleaned.keyAdvice.some(item => typeof item === 'string' && item.trim())
    || !isOutlookDetailQuestion(cleaned.outlookDetailQuestion) || cleaned.outlookDetailQuestion === question) delete cleaned.outlookDetailQuestion;
  return cleaned;
}


/** Suggested questions must stay inside the available source capabilities. Filling a button never calls a model. */
export function assistantFollowUps(suggestions: string[], packet?: AssistantEvidencePacket): string[] {
  const unsupported = /시간대|몇\s*시|정확한\s*(?:시간|시각)|다른\s*(?:대형\s*)?회사.*(?:움직|올랐|하락)|날짜.*알려주|과거.*(?:조회|찾아)/;
  // A suggestion is the reader's next question, not Joobi asking them back or questioning its own hedging (2026-12-09 quality run).
  const notReaderQuestion = /(?:알고\s*싶(?:나요|으신가요|으세요|어요\?)|알려\s*드릴까요|궁금하(?:세요|신가요)|궁금해요\?)\??$|단정(?:하기)?\s*(?:어려운|못하는|할\s*수\s*없는)/;
  const usable = suggestions.filter(q => !unsupported.test(q) && !notReaderQuestion.test(q.trim()));
  if (packet?.sectorOutlook && packet.industryFocus?.length === 1 && ['^KS11', '^GSPC'].includes(packet.symbol)
    && !packet.otherWindow && !packet.sessionUnavailable && (!packet.session || packet.period === '1d')
    && industryQuotes(packet)[0]?.price && sectorOutlookReporting(packet, packet.industryFocus).length) {
    const name = packet.industryFocus[0] === 'semiconductors' ? '반도체 주가는' : '기술주는';
    const window = packet.session ? '직전 거래일에' : packet.period === '1d' ? '최근 거래일에' : `${ASSISTANT_PERIOD_LABELS[packet.period]} 동안`;
    return [`그럼 ${window} ${name} 어떻게 움직였어?`, usable.find(q => !asksOnlySectorPrices(q)) ?? '어떤 변화가 생기면 이 전망이 달라질까?'];
  }
  const fallback = ['같은 소식도 회사마다 주가에 다른 영향을 줄 수 있나요?', '전날 종가와 장중 고점 중 무엇과 비교하느냐에 따라 등락이 달라지나요?'];
  return [...new Set([...usable, ...fallback])].slice(0, 2);
}
