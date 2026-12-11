/**
 * 사전의 경제 발표 용어 ↔ 경제 일정 연결 (2026-12-11).
 * 날짜는 경제 일정과 같은 검수된 일정(/api/economic-events)에서 가져오고, 결과는 headline만 그대로 쓴다(해석 추가 없음).
 */
import { eventTime, kstDay, type EconomicEvent, type EconomicFeed, type EconomicKind } from './economicEvents';
import { dayLabelKo } from '@/utils/koreanDate';

/** 사전 용어 id → 경제 일정의 발표 종류. 목록에 없는 용어는 일정을 보여주지 않는다. */
export const DICTIONARY_EVENT_KIND: Readonly<Record<string, EconomicKind>> = {
  fomc: 'fomc', 'policy-rate': 'fomc', 'dot-plot': 'fomc', fed: 'fomc', cpi: 'cpi',
};
export const dictionaryEventKind = (termId: string): EconomicKind | undefined =>
  Object.hasOwn(DICTIONARY_EVENT_KIND, termId) ? DICTIONARY_EVENT_KIND[termId] : undefined;

/** 점도표(경제 전망 요약)는 3·6·9·12월 FOMC 회의 때만 함께 공개된다. 회의 날짜는 미국 동부 시간 기준 월로 본다. */
const DOT_PLOT_MONTHS = new Set([3, 6, 9, 12]);
const nyMonth = (at: string) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric' }).format(new Date(at)));

export interface DictionaryScheduleLines { title: string; recent?: EconomicEvent; next?: EconomicEvent }

/** 이미 발표 시각이 지난 가장 최근 일정과 아직 오지 않은 가장 가까운 일정. 둘 다 없으면 undefined. */
export function dictionarySchedule(termId: string, events: readonly EconomicEvent[], now: number): DictionaryScheduleLines | undefined {
  const kind = dictionaryEventKind(termId);
  if (!kind || !Number.isFinite(now) || now <= 0) return undefined;
  const matching = events
    .filter(event => event.kind === kind && Number.isFinite(Date.parse(event.at)))
    .filter(event => termId !== 'dot-plot' || DOT_PLOT_MONTHS.has(nyMonth(event.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const recent = matching.filter(event => Date.parse(event.at) <= now).at(-1);
  const next = matching.find(event => Date.parse(event.at) > now);
  const title = (next ?? recent)?.title;
  return title ? { title, recent, next } : undefined;
}

/** "12월 10일 04:00 (한국 시간)" — 시각이 확인되지 않은 일정은 없는 정밀도를 만들지 않는다. */
export function scheduleDateLabel(event: EconomicEvent): string {
  const day = dayLabelKo(kstDay(event.at));
  if (event.timingNote) return `${day} · ${event.timingNote}`;
  return event.timeKnown ? `${day} ${eventTime(event)} (한국 시간)` : `${day} · 시각 미정`;
}

/** 발표 결과 한 줄. 확인된 headline이 있을 때만, 손대지 않고 그대로. */
export const scheduleResultLine = (event: EconomicEvent): string | undefined => event.result?.headline?.trim() || undefined;

// 세션 메모리 캐시: 경제 발표 용어를 처음 열 때만 요청하고, 성공한 응답은 탭이 열려 있는 동안 재사용한다.
let cached: EconomicFeed | undefined;
let pending: Promise<EconomicFeed | null> | undefined;
export const cachedScheduleFeed = () => cached;
export function loadScheduleFeed(fetcher: typeof fetch = fetch): Promise<EconomicFeed | null> {
  if (cached) return Promise.resolve(cached);
  pending ??= fetcher('/api/economic-events', { signal: AbortSignal.timeout(10000) })
    .then(async response => {
      if (!response.ok) return null;
      const data = await response.json() as EconomicFeed;
      if (!Array.isArray(data?.events)) return null;
      cached = data;
      return data;
    })
    .catch(() => null)
    .finally(() => { pending = undefined; });
  return pending;
}
/** 테스트 전용. */
export function resetScheduleFeedCache() { cached = undefined; pending = undefined; }
