import { comparablePrices, type AssistantEvidencePacket, type AssistantPeriod, type PriceComparison } from './assistantEvidence';
import { isAssistantCalendarReference, type AssistantCalendarReference } from './assistantSession';
import { isKoreanStockSymbol } from '@/utils/stockCurrency';
export const JOOBI_STAGES = {
  checking: '질문을 보낼 준비를 하고 있어요',
  sources: '종목과 시장 자료를 확인하고 있어요',
  articles: '관련 보도를 읽고 있어요',
  supplement: '빠진 배경을 더 찾아보고 있어요',
  writing: '자료를 연결해 설명을 정리하고 있어요',
  validating: '답변과 근거를 확인하고 있어요',
} as const;
export type JoobiStage = keyof typeof JOOBI_STAGES;
export type JoobiProgress = (stage: JoobiStage) => void;

/** 설명을 쓰는 동안 먼저 보여주는 가격 비교. 서버가 받은 가격 자료만 싣고, 모델이 쓴 글은 싣지 않는다. */
export interface JoobiPriceWindow {
  day: string;
  baselineDay: string;
  sessionState?: PriceComparison['sessionState'];
  period?: AssistantPeriod;
  /** 지난주·지난달처럼 달력으로 정한 기간. 없으면 최근 거래일 기준이다. */
  calendar?: AssistantCalendarReference;
  quoteAt?: string;
}

export interface JoobiPricePreview extends JoobiPriceWindow {
  prices: { symbol: string; label: string; changePercent: number }[];
  otherWindow?: JoobiPriceWindow & { symbol: string; changePercent: number };
  marketZone?: 'Asia/Seoul' | 'America/New_York';
  /** The exchange-local date when the answer was prepared, including for restored answers. */
  answerDay?: string;
}

function priceWindow(price: PriceComparison, period: AssistantPeriod): JoobiPriceWindow {
  return {
    day: price.day, baselineDay: price.baselineDay, sessionState: price.sessionState, period,
    ...(price.sessionState === 'intraday' && price.timeBasis !== 'retrieval' ? { quoteAt: price.at } : {}),
  };
}

export function pricePreviewFromEvidence(packet?: AssistantEvidencePacket): JoobiPricePreview | undefined {
  if (!packet?.price) return undefined;
  const { price, comparisons, otherWindow } = packet;
  const kr = price.currency === 'KRW' && (isKoreanStockSymbol(price.symbol) || ['^KS11', '^KQ11'].includes(price.symbol));
  const us = price.currency === 'USD' && (/^[A-Z][A-Z0-9.-]*$/.test(price.symbol) || ['^GSPC', '^IXIC'].includes(price.symbol));
  const marketZone = kr ? 'Asia/Seoul' : us ? 'America/New_York' : undefined;
  const at = Date.parse(packet.checkedAt);
  const answerDay = marketZone && Number.isFinite(at)
    ? new Intl.DateTimeFormat('en-CA', { timeZone: marketZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
    : undefined;
  const peers = comparisons.filter(comparison => comparablePrices(price, comparison));
  const calendar = packet.session?.reference;
  return {
    ...priceWindow(price, packet.period), ...(isAssistantCalendarReference(calendar) ? { calendar } : {}), marketZone, answerDay,
    prices: [price, ...peers].slice(0, 4).map(({ symbol, label, changePercent }) => ({ symbol, label, changePercent })),
    ...(otherWindow?.price.symbol === price.symbol ? { otherWindow: {
      ...priceWindow(otherWindow.price, otherWindow.period), symbol: price.symbol, changePercent: otherWindow.price.changePercent,
    } } : {}),
  };
}

export type JoobiPreview = (preview: JoobiPricePreview) => void;
function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function readWindow(value: Partial<JoobiPriceWindow>): JoobiPriceWindow | null {
  if (!validDay(value.day) || !validDay(value.baselineDay) || value.baselineDay >= value.day) return null;
  if (value.sessionState !== undefined && !['intraday', 'closed', 'unknown'].includes(value.sessionState)) return null;
  const { period, quoteAt, calendar } = value;
  return {
    day: value.day, baselineDay: value.baselineDay,
    ...(value.sessionState ? { sessionState: value.sessionState } : {}),
    ...(period === '1d' || period === '5d' || period === '1m' ? { period } : {}),
    ...(isAssistantCalendarReference(calendar) ? { calendar } : {}),
    ...(value.sessionState === 'intraday' && typeof quoteAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(quoteAt) && Number.isFinite(Date.parse(quoteAt)) ? { quoteAt } : {}),
  };
}

/** 화면에 그리기 전에 모양을 다시 확인한다. 어긋난 자료는 보여주지 않는다. */
export function parseJoobiPricePreview(value: unknown): JoobiPricePreview | null {
  const preview = value as Partial<JoobiPricePreview> | null;
  if (!preview || typeof preview !== 'object' || !Array.isArray(preview.prices) || !preview.prices.length || preview.prices.length > 4) return null;
  const window = readWindow(preview);
  if (!window) return null;
  const prices: JoobiPricePreview['prices'] = [];
  for (const p of preview.prices) {
    if (!p || typeof p.symbol !== 'string' || !p.symbol.trim() || p.symbol.length > 32 || prices.some(price => price.symbol === p.symbol)
      || typeof p.label !== 'string' || !p.label.trim() || p.label.length > 60 || !Number.isFinite(p.changePercent) || Math.abs(p.changePercent) > 1000) return null;
    prices.push({ symbol: p.symbol, label: p.label, changePercent: p.changePercent });
  }
  const other = preview.otherWindow;
  const otherDates = other && readWindow(other);
  const marketZone = preview.marketZone;
  return {
    ...window, prices,
    ...(marketZone === 'Asia/Seoul' || marketZone === 'America/New_York' ? { marketZone } : {}),
    ...(validDay(preview.answerDay) ? { answerDay: preview.answerDay } : {}),
    ...(other && otherDates && other.symbol === prices[0].symbol && Number.isFinite(other.changePercent) && Math.abs(other.changePercent) <= 1000
      && (otherDates.day !== window.day || otherDates.baselineDay !== window.baselineDay)
      ? { otherWindow: { ...otherDates, symbol: other.symbol, changePercent: other.changePercent } } : {}),
  };
}
/** Stream real server stages, then one validated result. No unvalidated model text. */
export function joobiProgressResponse(run: (progress: JoobiProgress, preview: JoobiPreview) => Promise<Response>) {
  const encoder = new TextEncoder(); let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown) => { if (!closed) controller.enqueue(encoder.encode(JSON.stringify(value) + '\n')); };
      const started = performance.now(), stages: { stage: JoobiStage; atMs: number }[] = [];
      try {
        const response = await run(stage => { stages.push({ stage, atMs: Math.round(performance.now() - started) }); send({ type: 'stage', stage }); },
          preview => send({ type: 'preview', preview }));
        const body = await response.json();
        send({ type: 'result', status: response.status, body });
        console.info('[joobi-timing]', JSON.stringify({ status: response.status, code: typeof body.code === 'string' ? body.code : undefined, totalMs: Math.round(performance.now() - started), stages }));
      } catch {
        send({ type: 'result', status: 500, body: { success: false, error: '답변 연결에 문제가 생겼어요. 질문은 그대로 남겨뒀어요.' } });
      } finally { if (!closed) { closed = true; controller.close(); } }
    },
    cancel() { closed = true; },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
