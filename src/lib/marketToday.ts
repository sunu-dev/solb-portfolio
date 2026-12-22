import type { MarketFlowBrief } from './marketFlowEngine';

/**
 * 소개 화면(/about)의 "오늘 시장" 카드 — 주비 리포트 맨 위의 시장 흐름 요약(MarketFlowBrief)에서
 * 시장마다 가장 최근 거래일 한 줄만 고른다. 시장 소식 전체(/api/market-watch, gzip 약 220KB)를 소개 화면에서 받지 않기 위해 따로 둔다.
 * 문장은 리포트가 이미 보여 주는 관찰 문장 그대로다(원인 단정·방향 예측 없음).
 */
export interface MarketTodayItem {
  market: 'kr' | 'us';
  sessionDate: string;
  asOf: string;
  headline: string;
  summary: string;
}

function firstSentence(text: string): string {
  const [first] = text.trim().split(/(?<=[.?!])\s+/);
  return first || text.trim();
}

export function pickMarketToday(briefs: readonly MarketFlowBrief[]): MarketTodayItem[] {
  const latest = new Map<'kr' | 'us', MarketFlowBrief>();
  for (const brief of briefs) {
    if (!brief.headline || !brief.summary || !/^\d{4}-\d{2}-\d{2}$/.test(brief.sessionDate)) continue;
    const seen = latest.get(brief.market);
    if (!seen || brief.sessionDate > seen.sessionDate || (brief.sessionDate === seen.sessionDate && brief.asOf > seen.asOf)) latest.set(brief.market, brief);
  }
  return [...latest.values()]
    .sort((a, b) => Date.parse(b.asOf) - Date.parse(a.asOf))
    // 첫 화면 카드에는 숫자 문장 하나만 둔다(업종 ETF 개수 같은 둘째 문장은 리포트에서 이어 읽는다).
    .map(({ market, sessionDate, asOf, headline, summary }) => ({ market, sessionDate, asOf, headline, summary: firstSentence(summary) }));
}

/** "한국 12월 22일 거래일" — 주비 리포트의 날짜 머리말과 같은 표기. */
export function marketTodayLabel(item: Pick<MarketTodayItem, 'market' | 'sessionDate'>): string {
  const [, month, day] = item.sessionDate.split('-').map(Number);
  return `${item.market === 'kr' ? '한국' : '미국'} ${month}월 ${day}일 거래일`;
}
