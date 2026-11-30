import { ASSISTANT_INDUSTRIES, type AssistantIndustry } from './assistantEvidence';
import type { ConversationAnswer } from './joobiConversation';
import { parseJoobiPricePreview, pricePreviewFromEvidence, type JoobiPricePreview } from './joobiProgress';
import { answerReportedMove, savedReportedMove, sourceDay, sourceUrl } from './joobiCitation';
import { outlookDetailCitations, outlookOpening, type OutlookOpening, type OutlookSource } from './joobiOutlookOpening';
import { isOutlookDetailQuestion, isSectorOutlookText } from './assistantSectorOutlook';
import { answerSentences, withoutQuestionHeading } from './answerParagraphs';
export interface HistorySource { title: string; url: string }
export interface HistoryTurn { id: string; seq: number; context: string; createdAt: string; answer: ConversationAnswer }
const strings = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every(x => typeof x === 'string' && x.length <= 12000);
const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
function historyQuestions(value: unknown): Pick<ConversationAnswer, 'followUps'> {
  if (!Array.isArray(value)) return {};
  const followUps: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > 80) continue;
    const question = item.trim().replace(/\s+/g, ' ');
    if (question.length < 2 || /[\u0000-\u001f\u007f-\u009f]/.test(question) || followUps.includes(question)) continue;
    followUps.push(question);
    if (followUps.length === 2) break;
  }
  return followUps.length ? { followUps } : {};
}
export function historySources(value: unknown): HistorySource[] {
  if (!Array.isArray(value)) return [];
  const saved: HistorySource[] = [];
  for (const item of value) {
    const source = object(item);
    if (!source || typeof source.title !== 'string' || typeof source.url !== 'string') continue;
    const url = sourceUrl(source.url.trim(), true);
    const title = source.title.slice(0, 300);
    if (!url || saved.some(row => row.url === url && row.title === title)) continue;
    saved.push({ title, url });
    if (saved.length === 20) break;
  }
  return saved;
}
function historyReportFields(primary: unknown, other: unknown, symbol: string, preview: JoobiPricePreview | undefined, sources: HistorySource[]) {
  const first = savedReportedMove(primary, symbol, preview, sources);
  const second = savedReportedMove(other, symbol, preview, sources, true);
  return {
    ...(first ? { savedReportedMove: first } : {}),
    ...(second && second.url !== first?.url && second.sourceId !== first?.sourceId ? { savedOtherReportedMove: second } : {}),
  };
}

function isArchivedOutlook(answer: ConversationAnswer) {
  return !answer.local && answer.symbol === 'GENERAL' && (answer.market === 'kr' || answer.market === 'us')
    && !!answer.industryFocus?.length && !answer.pricePreview?.otherWindow && isSectorOutlookText(answer.question);
}

function restoredOutlookCitation(value: unknown, allowed: string[], sources: HistorySource[]): OutlookOpening | undefined {
  const saved = object(value);
  if (!saved || typeof saved.text !== 'string' || !allowed.includes(saved.text)
    || !Array.isArray(saved.sources) || !saved.sources.length || saved.sources.length > 3) return;
  const verified: OutlookSource[] = [];
  for (const raw of saved.sources) {
    const row = object(raw);
    if (!row || (row.kind !== 'article' && row.kind !== 'publication') || typeof row.publisher !== 'string'
      || !row.publisher.trim() || row.publisher.length > 140) return;
    const url = sourceUrl(row.url);
    const source = url && sources.find(item => item.url === url && item.title === row.title);
    if (!source || verified.some(item => item.url === url && item.title === row.title)) return;
    verified.push({ ...source, kind: row.kind, publisher: row.publisher, day: sourceDay(row.day) });
  }
  return { text: saved.text, sources: verified };
}
function restoreOutlookCitations(answer: ConversationAnswer, opening: unknown, details: unknown, sources: HistorySource[]) {
  if (!isArchivedOutlook(answer)) return;
  const first = answerSentences(withoutQuestionHeading(answer.currentStatus, answer.question))[0];
  const verified = first && restoredOutlookCitation(opening, [first], sources);
  if (!verified) return;
  answer.savedOutlookOpening = verified;
  if (!Array.isArray(details) || !details.length || details.length > 2) return;
  const sentences = answer.keyAdvice.flatMap(answerSentences);
  const linked = details.flatMap(item => restoredOutlookCitation(item, sentences, sources) ?? []);
  if (linked.length && new Set(linked.map(item => item.text)).size === linked.length) answer.savedOutlookDetails = linked;
}
/** Only the visible reply, source links and its context; no quality receipt, raw articles or model metadata. */
export function historyAnswer(a: ConversationAnswer): ConversationAnswer {
  const prices = a.pricePreview ?? pricePreviewFromEvidence(a.assistantEvidence);
  const primary = answerReportedMove(a), other = answerReportedMove(a, true);
  const sources = historySources(a.savedSources ?? [primary, other, ...(a.assistantEvidence?.evidence ?? []), ...(a._meta?.sourceDetails ?? []).map(s => ({ title: s.name, url: s.url }))]);
  const excerpts = historyReportFields(primary, other, a.symbol, prices, sources);
  const opening = outlookOpening(a);
  const details = a.assistantEvidence ? outlookDetailCitations(a) : [];
  const alreadyShown = new Set([opening?.text, ...details.map(item => item.observation)]);
  const result: ConversationAnswer = { turnId: a.turnId, historyId: a.historyId, createdAt: a.createdAt,
    question: a.question, symbol: a.symbol, market: a.market, period: a.period, local: a.local,
    currentStatus: a.currentStatus, keyAdvice: [...a.keyAdvice, ...(a.assistantInsights ?? []).map(i => i.text).filter(text => !alreadyShown.has(text))],
    conclusion: { desc: a.conclusion.desc }, sessionReference: a.sessionReference, industryFocus: a.industryFocus ?? a.assistantEvidence?.industryFocus,
    ...(prices ? { pricePreview: prices } : {}),
    savedSources: sources, ...excerpts, ...historyQuestions(a.followUps),
  };
  restoreOutlookCitations(result, opening, a.assistantEvidence ? details : a.savedOutlookDetails, sources);
  if (isArchivedOutlook(result) && a.keyAdvice.length && isOutlookDetailQuestion(a.outlookDetailQuestion)) result.outlookDetailQuestion = a.outlookDetailQuestion;
  return result;
}
export function parseHistoryTurn(value: unknown): HistoryTurn | null {
  const r = object(value), a = object(r?.answer), conclusion = object(a?.conclusion);
  if (!r || typeof r.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(r.id) || !Number.isSafeInteger(r.seq)
    || typeof r.context !== 'string' || r.context.length > 100 || typeof r.created_at !== 'string' || !Number.isFinite(Date.parse(r.created_at))
    || !a || typeof a.question !== 'string' || a.question.length > 600 || typeof a.symbol !== 'string' || a.symbol.length > 40
    || typeof a.currentStatus !== 'string' || a.currentStatus.length > 12000 || !strings(a.keyAdvice, 30)
    || !conclusion || typeof conclusion.desc !== 'string' || conclusion.desc.length > 12000) return null;
  const preview = parseJoobiPricePreview(a.pricePreview);
  const sources = historySources(a.savedSources);
  const excerpts = a.local === true ? {} : historyReportFields(a.savedReportedMove, a.savedOtherReportedMove, a.symbol, preview ?? undefined, sources);
  const industries = a.industryFocus;
  const validIndustries = Array.isArray(industries) && industries.length <= ASSISTANT_INDUSTRIES.length
    && new Set(industries).size === industries.length
    && industries.every((item): item is AssistantIndustry => ASSISTANT_INDUSTRIES.includes(item));
  const answer: ConversationAnswer = { turnId: r.seq as number, historyId: r.id, createdAt: r.created_at, question: a.question, symbol: a.symbol,
      currentStatus: a.currentStatus, keyAdvice: a.keyAdvice as string[], conclusion: { desc: conclusion.desc }, local: a.local === true,
      ...(a.market === 'kr' || a.market === 'us' ? { market: a.market } : {}),
      ...(a.period === '1d' || a.period === '5d' || a.period === '1m' ? { period: a.period } : {}),
      ...(a.sessionReference === 'latest' || a.sessionReference === 'previous' ? { sessionReference: a.sessionReference } : {}),
      ...(validIndustries ? { industryFocus: industries } : {}),
      ...(preview ? { pricePreview: preview } : {}), savedSources: sources, ...excerpts, ...historyQuestions(a.followUps),
  };
  restoreOutlookCitations(answer, a.savedOutlookOpening, a.savedOutlookDetails, sources);
  if (isArchivedOutlook(answer) && answer.keyAdvice.length && isOutlookDetailQuestion(a.outlookDetailQuestion)) answer.outlookDetailQuestion = a.outlookDetailQuestion;
  return { id: r.id, seq: r.seq as number, context: r.context, createdAt: r.created_at, answer };
}
export function historyDayLabel(at: string, now = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const key = day(new Date(at));
  if (key === day(now)) return '오늘';
  if (key === day(new Date(now.getTime() - 86400000))) return '어제';
  return key;
}
