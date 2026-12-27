import { unstable_cache } from 'next/cache';
import snapshot from '@/data/economic-schedule.json';
import { MARKET_HOLIDAYS } from '@/config/marketHolidays';
import { BLS_RELEASE_SCHEDULES, BOK_BASE_RATE_URL, SOURCES, inspectFedCalendar, isOwnFomcStatement, parseBlsReleaseSchedule, parseBokBaseRates, parseBokCalendar, parseCalendarIcs, parseFredHistory } from './economicSources';
import type { EconomicEvent, EconomicFeed, EconomicResult } from './economicEvents';
import { boundedFetch } from './boundedFetch';
import { withDeadline } from './withDeadline';

async function text(url: string) {
  return boundedFetch(url, 4500, response => response.text(), { cache: 'no-store', headers: {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36',
    Accept: 'text/html, text/calendar, text/csv, */*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9',
  } });
}
export async function readEconomicSchedule(source: keyof typeof SOURCES): Promise<EconomicEvent[]> {
  if (source === 'bls') {
    const parts = await Promise.all((Object.keys(BLS_RELEASE_SCHEDULES) as (keyof typeof BLS_RELEASE_SCHEDULES)[])
      .map(async kind => {
        const events = parseBlsReleaseSchedule(await text(BLS_RELEASE_SCHEDULES[kind]), kind);
        if (!events.length) throw new Error(`empty BLS ${kind} release table`);
        return events;
      }));
    return parts.flat();
  }
  const raw = await text(SOURCES[source]);
  if (source === 'fed') {
    // A misread page must not replace the reviewed snapshot; the rejection is logged by the feed and the snapshot is served.
    const { events, problems } = inspectFedCalendar(raw);
    if (problems.length) throw new Error(`Fed calendar rejected (${problems.length}): ${problems.slice(0, 6).join('; ')}`);
    return events;
  }
  const events = source === 'bok' ? parseBokCalendar(raw) : parseCalendarIcs(raw, source);
  if (!events.length) throw new Error('empty calendar');
  return events;
}
// v3: entries written by the v2 Fed parser (every year read as the first panel's year) must not be served again.
// v4: meetings now carry their first day and whether projections come with them.
const schedules = unstable_cache(readEconomicSchedule, ['economic-schedules-v4'], { revalidate: 3600 });
const history = unstable_cache(async (series: string) => {
  // 1년 전과 비교한 값을 1년 치 보이려면 26개월이 필요하다(마지막 달은 한 달쯤 늦게 나온다).
  const start = new Date(); start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 26);
  const rows = parseFredHistory(await text(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}&cosd=${start.toISOString().slice(0,10)}`), series);
  if (!rows.size) throw new Error('empty observations');
  return [...rows];
}, ['economic-history-v1'], { revalidate: 900 });
/** FOMC target range by effective date from the New York Fed (FRED fails from Vercel — 2026-12-11: the 12/9 decision
 * showed no rate for 34 hours). Used only where the FRED series has no value for that date. */
const nyFedTargets = unstable_cache(async () => {
  const res = await boundedFetch('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/60.json', 4500, r => r.json(), { cache: 'no-store', headers: { Accept: 'application/json' } }) as { refRates?: unknown };
  const rows = Array.isArray(res?.refRates) ? res.refRates : [];
  const targets = rows.flatMap(row => {
    const r = row as Record<string, unknown>;
    return typeof r.effectiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.effectiveDate) && Number.isFinite(r.targetRateFrom) && Number.isFinite(r.targetRateTo)
      ? [[r.effectiveDate, r.targetRateFrom as number, r.targetRateTo as number] as const] : [];
  });
  if (!targets.length) throw new Error('empty New York Fed rates');
  return targets;
}, ['nyfed-targets-v1'], { revalidate: 900 });
const bokBaseRates = unstable_cache(async () => {
  const rows = parseBokBaseRates(await text(BOK_BASE_RATE_URL));
  if (!rows.length) throw new Error('empty Bank of Korea base rates');
  return rows;
}, ['bok-base-rates-v1'], { revalidate: 3600 });
/** 한국은행 기준금리가 바뀐 날과 그때의 연 이율. 공개 일정 화면용. 읽지 못하면 빈 목록(화면은 그 칸을 뺀다). */
export async function getBokBaseRates(): Promise<[string, number][]> {
  return withDeadline(bokBaseRates(), 5500).catch(() => []);
}
/** 공개 일정 화면의 '최근 흐름'에 쓰는 공식 시계열. 읽지 못한 것은 빈 Map으로 준다. */
export async function getMacroHistory(ids: readonly string[]): Promise<Map<string, number>[]> {
  return Promise.all(ids.map(id => withDeadline(history(id), 5500).then(rows => new Map(rows), () => new Map<string, number>())));
}
const shiftMonth = (period: string, delta: number) => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + delta); return d.toISOString().slice(0,10); };
const pct = (n: number) => `${n.toFixed(1)}%`;
export function attachEconomicResult(event: EconomicEvent, series: Record<string, Map<string, number>>, now: number): EconomicEvent {
  if (Date.parse(event.at) > now) return { ...event, result: undefined };
  // A statement dated for another meeting or year never makes this decision a result.
  if (event.kind === 'fomc' && event.result && !isOwnFomcStatement(event, event.result.sourceUrl)) return { ...event, result: undefined };
  const period = event.period;
  let result: EconomicResult | undefined;
  if (['cpi','pce'].includes(event.kind) && period) {
    const id = event.kind === 'cpi' ? 'CPIAUCNS' : 'PCEPI';
    const values = series[id];
    const current = values?.get(`${period}-01`), yearAgo = values?.get(shiftMonth(period,-12));
    const previous = values?.get(shiftMonth(period,-1)), previousYear = values?.get(shiftMonth(period,-13));
    if (current !== undefined && yearAgo && current > 0) {
      const yoy = (current/yearAgo-1)*100;
      result = { headline: `${Number(period.slice(5))}월 ${event.kind === 'cpi' ? '소비자물가' : '소비지출 물가'}는 1년 전보다 ${pct(Math.abs(yoy))} ${yoy < 0 ? '하락' : '상승'}했어요.`, actual: pct(yoy),
        previous: previous !== undefined && previousYear ? pct((previous/previousYear-1)*100) : undefined,
        meaning: previous !== undefined && previousYear ? (Number(pct(yoy).slice(0,-1)) < Number(pct((previous/previousYear-1)*100).slice(0,-1)) ? '전월 발표 대상보다 물가 상승 속도가 낮아졌어요. 금리 부담이 완화될 가능성을 살펴볼 신호지만, 한 번의 수치만으로 금리 인하를 뜻하지는 않아요.' : Number(pct(yoy).slice(0,-1)) > Number(pct((previous/previousYear-1)*100).slice(0,-1)) ? '전월 발표 대상보다 물가 상승 속도가 높아졌어요. 금리가 높은 수준에 머물 가능성과 기업의 비용 부담을 함께 살펴볼 때예요.' : '전월 발표 대상과 같은 물가 상승률이에요. 물가가 안정됐는지는 여러 달의 흐름과 근원 지표까지 함께 봐야 해요.') : undefined,
        sourceUrl: `https://fred.stlouisfed.org/series/${id}`, note: '전년 동월 대비. 공식 시계열의 현재 확인값으로, 최초 발표 이후 수정치가 포함될 수 있어요.' };
    }
  } else if (event.kind === 'jobs' && period) {
    const rate = series.UNRATE?.get(`${period}-01`), prev = series.UNRATE?.get(shiftMonth(period,-1));
    const jobs = series.PAYEMS?.get(`${period}-01`), prevJobs = series.PAYEMS?.get(shiftMonth(period,-1));
    if (rate !== undefined) result = { headline: `${Number(period.slice(5))}월 미국 실업률은 ${pct(rate)}예요.`, actual: pct(rate), previous: prev === undefined ? undefined : pct(prev), sourceUrl: 'https://fred.stlouisfed.org/series/UNRATE',
      meaning: prev === undefined ? undefined : rate > prev ? '실업률이 이전 달보다 높아졌어요. 소비와 기업 매출이 약해질 가능성, 금리 전망의 변화를 함께 살펴보세요.' : rate < prev ? '실업률이 이전 달보다 낮아졌어요. 고용 상황에는 긍정적일 수 있지만, 금리 인하 기대와는 다르게 작용할 수 있어요.' : '실업률은 이전 달과 같아요. 취업자 수와 임금 변화를 함께 봐야 고용 흐름을 더 잘 이해할 수 있어요.',
      note: `실업률 기준. ${jobs !== undefined && prevJobs !== undefined ? `비농업 고용은 전월보다 ${Math.abs(Math.round((jobs-prevJobs)*1000)).toLocaleString('ko-KR')}명 ${jobs >= prevJobs ? '증가' : '감소'}했어요. ` : ''}공식 시계열의 수정치가 포함될 수 있어요.` };
  } else if (event.kind === 'fomc' && event.result) {
    const date = event.at.slice(0,10), next = new Date(`${date}T00:00:00Z`); next.setUTCDate(next.getUTCDate()+1);
    const effective = next.toISOString().slice(0,10);
    const lo = series.DFEDTARL?.get(effective), hi = series.DFEDTARU?.get(effective);
    const oldLo = series.DFEDTARL?.get(date), oldHi = series.DFEDTARU?.get(date);
    if (lo !== undefined && hi !== undefined && hi >= lo) result = { headline: `발표 다음 날 미국 목표금리는 ${lo.toFixed(2)}~${hi.toFixed(2)}%예요.`, actual: `${lo.toFixed(2)}~${hi.toFixed(2)}%`, previous: oldLo !== undefined && oldHi !== undefined ? `${oldLo.toFixed(2)}~${oldHi.toFixed(2)}%` : undefined,
      meaning: oldHi === undefined ? undefined : hi > oldHi ? '목표금리 상단이 발표일보다 높아졌어요. 기업의 자금 조달 비용과 성장주의 가치 평가에 부담이 될 수 있어요. 실제 주가 반응은 시장이 예상한 결정과의 차이에도 달려 있어요.' : hi < oldHi ? '목표금리 상단이 발표일보다 낮아졌어요. 기업의 이자 부담에는 도움이 될 수 있지만, 경기 둔화에 대응한 결정인지는 연준의 설명을 함께 봐야 해요.' : '목표금리는 발표일과 같아요. 동결 자체보다 앞으로 얼마나 오래 유지할지에 대한 연준의 설명이 중요해요.',
      sourceUrl: event.result.sourceUrl, note: '금리 수치는 발표일·다음 날 목표금리 기준이에요(FRED·뉴욕 연준). 점도표와 향후 정책 설명은 연준 결정문을 함께 확인해보세요.' };
  }
  return result ? { ...event, result } : event;
}
/** The official Fed calendar replaces the snapshot for the years it lists, so a moved meeting does not linger twice. */
function applyCalendar(items: Map<string, EconomicEvent>, source: keyof typeof SOURCES, events: EconomicEvent[]) {
  if (source === 'fed') {
    const years = new Set(events.map(e => e.key.slice(5, 9)));
    for (const [key, e] of items) if (e.kind === 'fomc' && years.has(key.slice(5, 9))) items.delete(key);
  }
  events.forEach(e => items.set(e.key, e));
}

/** Scheduled release dates only (no published figures): the same reviewed list as the 경제 일정 page, for assistant answers
 * and the "다음 발표" line (FOMC·CPI·jobs) and for the link preview pictures (every calendar).
 * Never throws; a slow or failed calendar leaves the snapshot. */
export async function getReleaseSchedule(deadlineMs = 3000, sources: readonly (keyof typeof SOURCES)[] = ['fed', 'bls']): Promise<EconomicEvent[]> {
  const items = new Map((snapshot.events as EconomicEvent[]).map(e => [e.key, e]));
  const calendars = await Promise.allSettled(sources.map(key => withDeadline(schedules(key), deadlineMs)));
  calendars.forEach((res, i) => { if (res.status === 'fulfilled') applyCalendar(items, sources[i], res.value); });
  return [...items.values()];
}

/** `pastDays`: 지난 발표를 며칠 전까지 담을지. 앱 화면은 120일, 한 해 일정을 보이는 공개 화면은 더 길게 쓴다. */
export async function getEconomicFeed({ pastDays = 120 }: { pastDays?: number } = {}): Promise<EconomicFeed> {
  const warnings: string[] = [];
  const items = new Map((snapshot.events as EconomicEvent[]).map(e => [e.key, e]));
  const ids = ['DFEDTARL','DFEDTARU','CPIAUCNS','PCEPI','UNRATE','PAYEMS'];
  const [calendars, rows, nyFed] = await Promise.all([
    Promise.allSettled((Object.keys(SOURCES) as (keyof typeof SOURCES)[]).map(key => withDeadline(schedules(key), 5500))),
    Promise.allSettled(ids.map(id => withDeadline(history(id), 5500))),
    withDeadline(nyFedTargets(), 5500).catch(() => [] as Awaited<ReturnType<typeof nyFedTargets>>),
  ]);
  calendars.forEach((res, i) => {
    const source = (Object.keys(SOURCES) as (keyof typeof SOURCES)[])[i];
    if (res.status === 'fulfilled') applyCalendar(items, source, res.value);
    else {
      const reason = res.reason instanceof Error ? res.reason.message : 'unknown';
      // A misread official page needs a parser or snapshot update, unlike a passing outage.
      (reason.startsWith('Fed calendar rejected') ? console.error : console.warn)('Economic schedule source unavailable:', { source, reason });
      const checked = (snapshot.sourceCheckedAt as Partial<Record<string, string>>)[source] ?? snapshot.checkedAt;
      warnings.push(`${['연준','미국 노동통계국','미국 경제분석국','한국은행'][i]} 일정: ${checked.slice(0,10)}에 확인한 목록이에요. 변경 여부는 공식 일정을 확인해주세요.`);
    }
  });
  const data: Record<string, Map<string, number>> = {};
  rows.forEach((res,i) => { if (res.status === 'fulfilled') data[ids[i]] = new Map(res.value); });
  for (const [date, lower, upper] of nyFed) {
    if (!(data.DFEDTARL ??= new Map()).has(date)) data.DFEDTARL.set(date, lower);
    if (!(data.DFEDTARU ??= new Map()).has(date)) data.DFEDTARU.set(date, upper);
  }
  if (rows.some(row => row.status === 'rejected')) warnings.push('일부 발표 수치를 확인하지 못했어요. 미확인 결과는 브리핑에 넣지 않아요.');
  const now = Date.now();
  const events = [...items.values()].filter(e => Date.parse(e.at) > now - pastDays * 86400000).map(e => attachEconomicResult(e,data,now));
  for (const h of MARKET_HOLIDAYS) events.push({ key: `holiday:${h.market}:${h.date}`, kind: 'holiday', title: `${h.market === 'US' ? '미국' : h.market === 'KR' ? '국내' : '국내·미국'} 휴장 · ${h.label}`, at: `${h.date}T00:00:00+09:00`, timeKnown: false, timingNote: '휴장', sourceUrl: h.market === 'US' ? 'https://www.nyse.com/markets/hours-calendars' : 'https://global.krx.co.kr/' });
  return { events: events.sort((a,b) => Date.parse(a.at)-Date.parse(b.at)), checkedAt: new Date(now).toISOString(), warnings };
}
