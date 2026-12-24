import type { StockEarningsEntry } from '@/lib/stockEarningsSchedule';
import { withEunNeun } from '@/utils/koreanJosa';

/**
 * 소개 화면의 "내 종목 골라 보기" — 고른 종목이 오늘 어땠는지 한 장으로 보여 주는 자료와 순수 함수.
 * 서버(/api/stock-glance)와 화면이 함께 쓴다. 서버 전용 모듈을 가져오지 않는다.
 *
 * 원칙: 관찰한 사실(가격·기사 제목·매체·실적 일정)과 검수된 회사 설명만 보여 준다. 오른 이유를 주비가 단정하지 않고
 * "○○이 보도했어요"로 남긴다. 사고팔 종목을 권하지 않는다(§6).
 */
export interface GlanceTerm { id: string; title: string; meaning: string }
export interface GlanceNews {
  title: string; source: string; at: string; url: string; terms: GlanceTerm[];
  /** 회사에 있었던 일을 말하는 한글 제목(가격·전망·권유만 말하는 제목이 아님). 서버가 정한다. */
  event?: boolean;
}
export interface GlanceQuote { price: number; change: number; changePct: number; asOf: string }
export interface StockGlance {
  symbol: string;
  name: string;
  market: 'kr' | 'us';
  quote: GlanceQuote | null;
  /** 검수를 거친 회사 설명의 첫 문장. 없으면 null. */
  summary: string | null;
  news: GlanceNews[];
  newsStatus: 'ok' | 'empty' | 'unavailable';
  /** /api/stock-earnings와 같은 모양(미국 종목만). */
  earnings: StockEarningsEntry[];
  checkedAt: string;
}

export const GLANCE_SYMBOL = /^(?:\d{6}\.K[SQ]|[A-Z][A-Z0-9.-]{0,9})$/;

export function glanceMarket(symbol: string): 'kr' | 'us' {
  return /\.K[SQ]$/.test(symbol) ? 'kr' : 'us';
}

/** 회사 설명은 카드에 첫 문장만 둔다. 괄호 안 마침표나 소수점에서 자르지 않는다. */
export function firstSentence(text: string | null | undefined): string | null {
  const value = text?.trim();
  if (!value) return null;
  const match = value.match(/^.+?(?:요|다)\.(?=\s|$)/);
  return (match ? match[0] : value).trim();
}

/** 여러 종목 이름이 함께 나온 기사(같은 소식으로 이어진 종목). 이름 두 개 이상이 들어간 제목 중 이름이 많고 최근인 것. */
export function sharedStory(glances: readonly Pick<StockGlance, 'symbol' | 'name' | 'news'>[]): { news: GlanceNews; symbols: string[] } | null {
  if (glances.length < 2) return null;
  const compact = (value: string) => value.replace(/\s+/g, '').toLowerCase();
  const seen = new Map<string, GlanceNews>();
  for (const glance of glances) for (const item of glance.news) if (!seen.has(item.title)) seen.set(item.title, item);
  let best: { news: GlanceNews; symbols: string[] } | null = null;
  for (const item of seen.values()) {
    const title = compact(item.title);
    const symbols = glances.filter(glance => glance.name.length >= 2 && title.includes(compact(glance.name))).map(glance => glance.symbol);
    if (symbols.length < 2) continue;
    if (!best || symbols.length > best.symbols.length || (symbols.length === best.symbols.length && Date.parse(item.at) > Date.parse(best.news.at))) best = { news: item, symbols };
  }
  return best;
}

/**
 * 종목 카드마다 보일 기사. 묶음 칸(shownTitle)이나 앞 카드에 이미 나온 기사는 건너뛰고 다음 '있었던 일' 기사를 고른다.
 * 남은 기사가 가격·전망뿐이면 바꾸지 않는다 — 같은 기사를 한 번 더 보는 편이 낫다.
 */
export function cardStories(glances: readonly Pick<StockGlance, 'symbol' | 'news'>[], shownTitle?: string): Record<string, GlanceNews | undefined> {
  const shown = new Set(shownTitle ? [shownTitle] : []);
  return Object.fromEntries(glances.map(({ symbol, news }) => {
    const story = news[0] && shown.has(news[0].title) ? news.find(item => item.event && !shown.has(item.title)) ?? news[0] : news[0];
    if (story) shown.add(story.title);
    return [symbol, story];
  }));
}

/** 카드의 "주비에게 물어보기" 질문. 크게 움직였으면 이유를, 실적이 가까우면 볼 점을, 아니면 돈 버는 방법을 묻는다. */
export function glanceQuestion(glance: Pick<StockGlance, 'name' | 'quote' | 'earnings'>, now: number): string {
  const move = glance.quote?.changePct ?? 0;
  if (Math.abs(move) >= 2) return `${glance.name} 왜 ${move > 0 ? '올랐어' : '내렸어'}?`;
  const soon = glance.earnings.some(event => !event.reported && Date.parse(event.at) > now && Date.parse(event.at) - now < 45 * 86400000);
  if (soon) return `${glance.name} 실적 발표에서 뭘 보면 돼?`;
  return `${withEunNeun(glance.name)} 어떻게 돈을 벌어?`;
}

export function priceText(quote: GlanceQuote, market: 'kr' | 'us'): string {
  return market === 'kr'
    ? `${Math.round(quote.price).toLocaleString('ko-KR')}원`
    : `$${quote.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function changeText(changePct: number): string {
  const rounded = Math.round(changePct * 100) / 100;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(2)}%`;
}

function parts(at: number, timeZone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at).map(part => [part.type, part.value]));
  return { month: Number(values.month), day: Number(values.day), time: `${values.hour}:${values.minute}` };
}

/** 국내는 한국 시간, 미국은 미국 동부 시간으로 시세 기준 시각을 적는다(종목 상세와 같은 방식). */
export function quoteTimeLabel(asOf: string, market: 'kr' | 'us'): string {
  const at = Date.parse(asOf);
  if (!Number.isFinite(at)) return '';
  const p = parts(at, market === 'kr' ? 'Asia/Seoul' : 'America/New_York');
  return market === 'kr' ? `${p.month}월 ${p.day}일 ${p.time} 기준` : `미국 ${p.month}월 ${p.day}일 ${p.time} 기준`;
}

export function newsAgeLabel(at: string, now: number): string {
  const time = Date.parse(at);
  if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  if (minutes < 60) return `${Math.max(1, minutes)}분 전`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)}시간 전`;
  const p = parts(time, 'Asia/Seoul');
  return `${p.month}월 ${p.day}일`;
}

/** "주비가 챙긴 오늘 · 12월 22일" — 한국 날짜. */
export function koreanDayLabel(now: number): string {
  const p = parts(now, 'Asia/Seoul');
  return `${p.month}월 ${p.day}일`;
}
