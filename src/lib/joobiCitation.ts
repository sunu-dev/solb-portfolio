import type { ConversationAnswer } from './joobiConversation';
import type { JoobiPricePreview } from './joobiProgress';
import type { AssistantEvidence, AssistantEvidencePacket, PriceComparison } from './assistantEvidence';
import { getUsTradingSession } from '@/utils/usTradingSession';

export interface SavedReportedMove {
  symbol: string; day: string; sourceId: string; passage: string; title: string; publisher: string; url: string;
  publishedInstant?: string;
}

const upward = /급등|상승|상한가|반등|올랐|뛰었다|\b(?:rose|rise[sd]?|jump(?:s|ed)?|surg(?:e[sd]?|ing)|rallied|climbed|gained)\b/i;
const downward = /하락|급락|하한가|내렸다|밀렸다|떨어졌|\b(?:fell|falls?|drop(?:s|ped)?|slid|slumped|tumbled|declined)\b/i;
export function reportedDirectionMatches(text: string, change: number) {
  return change > 0 ? upward.test(text) && !downward.test(text) : change < 0 && downward.test(text) && !upward.test(text);
}

export function dailyPriceForMove(packet: AssistantEvidencePacket, other: boolean) {
  if (packet.period !== '1d' || !packet.price || packet.price.symbol !== packet.symbol) return;
  if (!other) return packet.price;
  const window = packet.otherWindow;
  if (window?.period === '1d' && window.price.symbol === packet.symbol && window.price.currency === packet.price.currency
    && window.price.day !== packet.price.day) return window.price;
}

export function sourceUrl(value: unknown, allowHttp = false) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

const localDay = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const krDay = localDay('Asia/Seoul'), usDay = localDay('America/New_York');
export function sourceDay(value: unknown, symbol?: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return undefined;
  const day = value.slice(0, 10);
  const stamp = Date.parse(day);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== day) return;
  if (value === day) return day;
  const instant = Date.parse(value);
  if (!Number.isFinite(instant) || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return;
  if (!symbol) return day;
  return (/\.(?:KS|KQ)$|^\d{6}$|^\^(?:KS11|KQ11)$/.test(symbol) ? krDay : usDay).format(instant);
}

export function quoteCutoff(price: Pick<PriceComparison, 'at' | 'day' | 'symbol' | 'currency' | 'timeBasis' | 'sessionState'>) {
  if (price.timeBasis !== 'retrieval') return sourceDay(price.at, price.symbol) === price.day && price.at?.includes('T') ? Date.parse(price.at) : undefined;
  // Historical bars carry the time of retrieval, which can be days after the market close.
  if (price.sessionState !== 'closed') return;
  if (price.currency === 'KRW' && /\.(?:KS|KQ)$|^\d{6}$|^\^(?:KS11|KQ11)$/.test(price.symbol)) return Date.parse(`${price.day}T15:30:00+09:00`);
  if (price.currency === 'USD') {
    const session = getUsTradingSession(new Date(`${price.day}T17:00:00Z`));
    if (session.phase === 'open' || session.phase === 'post') return session.closeAt;
  }
}

/** A source's timing flag was computed against the primary quote only. */
export function articleMatchesPriceTime(source: AssistantEvidence, price: PriceComparison, other: boolean) {
  if (sourceDay(source.publishedAt, price.symbol) !== price.day || !other && source.timing === 'after-price') return false;
  const instant = source.publishedInstant ?? (source.publishedAt.includes('T') ? source.publishedAt : undefined);
  if (!instant) return !other && (price.sessionState !== 'intraday' || source.timing === 'before-price');
  if (sourceDay(instant, price.symbol) !== price.day || !instant.includes('T')) return false;
  const cutoff = quoteCutoff(price);
  return cutoff !== undefined && Date.parse(instant) <= cutoff;
}

function compactExcerpt(value: unknown, symbol: string, day?: string): SavedReportedMove | undefined {
  if (!value || typeof value !== 'object') return;
  const text = value as Partial<SavedReportedMove>;
  const url = sourceUrl(text.url);
  if (!day || sourceDay(day) !== day || text.day !== day || text.symbol !== symbol || !url || url.length > 2048
    || typeof text.passage !== 'string' || !text.passage.trim() || text.passage.length > 160 || text.passage.trim().split(/\s+/).length > 20
    || typeof text.title !== 'string' || !text.title.trim() || text.title.length > 300
    || typeof text.publisher !== 'string' || !text.publisher.trim() || text.publisher.length > 100
    || typeof text.sourceId !== 'string' || !/^[\w.-]{1,64}$/.test(text.sourceId)) return;
  const instant = text.publishedInstant;
  if (instant !== undefined && (typeof instant !== 'string' || instant.length > 35 || !instant.includes('T') || sourceDay(instant, symbol) !== day)) return;
  return { symbol, day, sourceId: text.sourceId, passage: text.passage, title: text.title, publisher: text.publisher, url, ...(instant ? { publishedInstant: instant } : {}) };
}

export function savedReportedMove(value: unknown, symbol: string, preview: JoobiPricePreview | undefined, sources: { url: string; title: string }[], other = false) {
  if (preview?.prices[0]?.symbol !== symbol || preview.period && preview.period !== '1d') return;
  const window = other ? preview.otherWindow : preview;
  if (!window || other && (preview.period !== '1d' || preview.otherWindow?.symbol !== symbol || window.period !== '1d' || window.day === preview.day)) return;
  const note = compactExcerpt(value, symbol, window.day);
  if (!note || !sources.some(source => sourceUrl(source.url) === note.url && source.title === note.title)) return;
  const change = other ? preview.otherWindow!.changePercent : preview.prices[0].changePercent;
  if (!reportedDirectionMatches(note.passage, change)) return;
  if (other) {
    if (!note.publishedInstant || !preview.marketZone) return;
    const cutoff = quoteCutoff({ symbol, day: window.day, at: window.quoteAt ?? '', sessionState: window.sessionState,
      timeBasis: window.quoteAt ? undefined : 'retrieval', currency: preview.marketZone === 'Asia/Seoul' ? 'KRW' : 'USD' });
    if (cutoff === undefined || Date.parse(note.publishedInstant) > cutoff) return;
  }
  return note;
}

/** Match the server's source ID, instrument and original trading day. Article popularity and word overlap are irrelevant. */
export function answerReportedMove(answer: ConversationAnswer, other = false): SavedReportedMove | undefined {
  if (answer.local) return;
  const packet = answer.assistantEvidence;
  if (!packet) return savedReportedMove(other ? answer.savedOtherReportedMove : answer.savedReportedMove, answer.symbol, answer.pricePreview, answer.savedSources ?? [], other);
  const note = other ? packet.otherReportedMove : packet.reportedMove;
  const price = dailyPriceForMove(packet, other);
  if (!note || !price || note.symbol !== answer.symbol || note.symbol !== packet.symbol
    || packet.companyResearch || packet.sessionUnavailable || !Array.isArray(packet.evidence)) return;
  if (answer.pricePreview) {
    const preview = answer.pricePreview, window = other ? preview.otherWindow : preview;
    const quote = other ? preview.otherWindow : preview.prices[0];
    if (!window || !quote || quote.symbol !== price.symbol || quote.changePercent !== price.changePercent
      || window.day !== price.day || window.baselineDay !== price.baselineDay || window.period && window.period !== '1d'
      || window.quoteAt && Date.parse(window.quoteAt) !== Date.parse(price.at)) return;
  }
  const matches = packet.evidence.filter(source => source?.id === note.sourceId);
  if (matches.length !== 1) return;
  const [source] = matches;
  if (source.kind !== 'article' || source.scope !== 'company' || !articleMatchesPriceTime(source, price, other)) return;
  const publishedInstant = other ? source.publishedInstant ?? source.publishedAt : undefined;
  return compactExcerpt({ ...note, title: source.title, publisher: source.publisher, url: source.url, publishedInstant }, answer.symbol, price.day);
}

export function answerReportedMoves(answer: ConversationAnswer): SavedReportedMove[] {
  const primary = answerReportedMove(answer);
  const other = answerReportedMove(answer, true);
  const notes = primary ? [primary] : [];
  if (other && other.sourceId !== primary?.sourceId && other.url !== primary?.url) notes.push(other);
  return notes;
}
