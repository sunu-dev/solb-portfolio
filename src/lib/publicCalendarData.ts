import snapshot from '@/data/economic-schedule.json';
import { kstDate, shortDay, spokenClock } from '@/utils/kstDate';
import type { EconomicEvent } from './economicEvents';
import { getBokBaseRates, getEconomicFeed, getMacroHistory, getReleaseSchedule } from './economicFeed';
import { hasCome, nextIndex } from './nextOccurrence';
import {
  RELEASE_KIND, RELEASE_SLUGS, calendarYear, dayRange, holidayYearCovered, monthName, monthlyLevel, rateOn, releaseEvents, releaseYear, releaseYearCovered,
  shiftMonth, yearEntries, yearOverYear, type CalendarEntry, type ReleaseSlug, type TrendPoint,
} from './publicCalendar';

/** 공개 일정 화면 한 장의 자료. 모두 글자로 바꿔 넘긴다. 지금 시각에 따라 바뀌는 것(다음 발표·남은 날)만 브라우저가 다시 계산한다. */
export interface ReleaseRow {
  key: string; at: string; timeKnown: boolean;
  day: string; time: string;
  subject?: string; mark?: string;
  /** 발표가 끝났으면 결과. 아직이면 없음. */
  result?: { main: string; sub?: string };
  /** 결과가 없을 때 여는 공식 원문. */
  sourceUrl: string;
  /** 화면을 만든 때에 이미 발표 시각이 됐는지. 브라우저가 다시 본다. */
  come: boolean;
}
export interface ReleasePage {
  slug: ReleaseSlug;
  year: number;
  rows: ReleaseRow[];
  /** 만든 때의 다음 발표 자리. 브라우저가 다시 고른다. */
  next: number;
  /** 가장 최근 발표의 결과 한 줄과 그 뜻. */
  latest: { title: string; value: string; detail: string; meaning?: string } | null;
  trend: { points: TrendPoint[]; step: boolean } | null;
  /** 최근 1년 가운데 비교할 숫자가 없는 달. */
  missing: string[];
  checkedOn: string;
}

const PAST_DAYS = 400;
const SOURCE = { cpi: 'bls', jobs: 'bls', pce: 'bea', fomc: 'fed', bok: 'bok' } as const;
const SOURCE_WARNING = { bls: '미국 노동통계국 일정', bea: '미국 경제분석국 일정', fed: '연준 일정', bok: '한국은행 일정' } as const;

const longDate = (key: string) => `${Number(key.slice(0, 4))}년 ${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일`;
/** 공식 일정과 맞춰 본 날. 방금 읽어 왔으면 오늘, 읽지 못했으면 저장해 둔 목록을 확인한 날. */
function checkedOn(kind: keyof typeof SOURCE, warnings: readonly string[], now: number): string {
  const source = SOURCE[kind];
  const stale = warnings.some(warning => warning.startsWith(SOURCE_WARNING[source]));
  return longDate(kstDate(stale ? snapshot.sourceCheckedAt[source] : now).key);
}

/** 119(천 명) → '일자리 11.9만 개 증가' */
export function jobsChange(thousands: number): string {
  const count = Math.round(Math.abs(thousands));
  if (!count) return '일자리 수는 거의 그대로';
  const amount = count >= 10 ? `${(count / 10).toFixed(1).replace(/\.0$/, '')}만` : `${count}천`;
  return `일자리 ${amount} 개 ${thousands > 0 ? '증가' : '감소'}`;
}
export function rateChange(now: number, before: number | null | undefined): string | undefined {
  if (before === null || before === undefined) return undefined;
  const gap = Math.round((now - before) * 100) / 100;
  return gap === 0 ? '그대로' : `${Math.abs(gap)}%포인트 ${gap > 0 ? '올림' : '내림'}`;
}
const upper = (range?: string) => range ? Number(range.replace('%', '').split('~').at(-1)) : undefined;

type Rates = [string, number][];
interface Sources { events: EconomicEvent[]; payrolls: Map<string, number>; rates: Rates; now: number }

/** 금통위 결과. 표에 그날 바뀐 기록이 있거나, 기록이 늦을 수 있는 사흘이 지났을 때만 '그대로'라고 말한다. */
function bokResult(event: EconomicEvent, { rates, now }: Pick<Sources, 'rates' | 'now'>): ReleaseRow['result'] {
  const date = kstDate(event.at).key, value = rateOn(rates, date);
  if (value === null || kstDate(now).key < date) return undefined;
  const changed = rates.some(([day]) => day === date);
  if (!changed && now - Date.parse(event.at) < 4 * 86400000) return undefined;
  const before = rateOn(rates, kstDate(Date.parse(event.at) - 86400000).key);
  return { main: `${value.toFixed(2)}%`, sub: rateChange(value, before) };
}
function resultOf(event: EconomicEvent, sources: Sources): ReleaseRow['result'] {
  if (event.kind === 'bok') return bokResult(event, sources);
  if (!event.result?.actual) return undefined;
  if (event.kind === 'fomc') return { main: event.result.actual, sub: rateChange(upper(event.result.actual)!, upper(event.result.previous)) };
  if (event.kind !== 'jobs' || !event.period) return { main: event.result.actual };
  const jobs = sources.payrolls.get(`${event.period}-01`), before = sources.payrolls.get(`${shiftMonth(event.period, -1)}-01`);
  return { main: `실업률 ${event.result.actual}`, sub: jobs !== undefined && before !== undefined ? jobsChange(jobs - before) : undefined };
}
function subjectOf(event: EconomicEvent): string | undefined {
  if (event.meeting) return dayRange(event.meeting.from, event.key.slice(5));
  return event.period ? monthName(event.period) : undefined;
}
function toRow(event: EconomicEvent, year: number, sources: Sources): ReleaseRow {
  const when = kstDate(event.at), result = resultOf(event, sources);
  return {
    key: event.key, at: event.at, timeKnown: event.timeKnown,
    day: `${when.year === year ? '' : `${when.year}년 `}${shortDay(when)}`,
    time: event.timeKnown ? spokenClock(when) : '오전',
    subject: subjectOf(event),
    ...(event.meeting?.projections ? { mark: '점도표' } : {}),
    ...(result ? { result } : {}),
    sourceUrl: event.result?.sourceUrl ?? event.sourceUrl, come: hasCome(event, sources.now),
  };
}

/** 바로 앞 숫자와 견준 한 문장. 비교할 수 없는 달은 건너뛰고 어느 달인지 밝힌다. */
function comparison(kind: 'cpi' | 'pce' | 'jobs', points: readonly TrendPoint[], period: string): string | undefined {
  const at = points.findIndex(point => point.label === monthName(period)), now = points[at];
  const before = points.slice(0, Math.max(at, 0)).findLast(point => point.value !== null);
  if (!now || now.value === null || !before) return undefined;
  const gap = parseFloat(now.text) - parseFloat(before.text), name = `${before.short}(${before.text})`;
  if (kind === 'jobs') return gap === 0 ? `${name}과 같은 실업률이에요.` : `${name}보다 ${gap > 0 ? '높아졌어요' : '낮아졌어요'}.`;
  return gap === 0 ? `${name}과 같은 속도로 올랐어요.`
    : gap > 0 ? `${name}보다 오르는 속도가 빨라졌어요.` : `${name}보다 오르는 속도가 느려졌어요. 물가가 내려갔다는 뜻은 아니에요.`;
}
const LATEST_TITLE = { cpi: '물가', pce: '물가', jobs: '고용' } as const;
function latestOf(events: EconomicEvent[], sources: Sources, trend: ReleasePage['trend']): ReleasePage['latest'] {
  const last = events.findLast(event => Date.parse(event.at) <= sources.now && resultOf(event, sources));
  if (!last) return null;
  const result = resultOf(last, sources)!, when = kstDate(last.at);
  if (last.kind === 'fomc' || last.kind === 'bok') {
    const change = result.sub === '그대로' ? '지난 결정과 같아요.' : result.sub ? `지난 결정보다 ${result.sub.replace(/올림$/, '올렸어요').replace(/내림$/, '내렸어요')}.` : undefined;
    return { title: `${when.month}월 ${when.day}일 결정`, value: result.main, detail: '', meaning: change };
  }
  const kind = last.kind as keyof typeof LATEST_TITLE;
  return {
    title: `${monthName(last.period!)} ${LATEST_TITLE[kind]}`, value: result.main,
    detail: [result.sub, `${when.month}월 ${when.day}일 발표`].filter(Boolean).join(' · '),
    meaning: trend ? comparison(kind, trend.points, last.period!) : undefined,
  };
}

function trendOf(events: EconomicEvent[], sources: Sources, series: Map<string, number>): ReleasePage['trend'] {
  const kind = events[0]?.kind;
  if (kind === 'cpi' || kind === 'pce' || kind === 'jobs') {
    const points = kind === 'jobs' ? monthlyLevel(series, 13) : yearOverYear(series, 13);
    return points.filter(point => point.value !== null).length >= 4 ? { points, step: false } : null;
  }
  const points = events.flatMap((event): TrendPoint[] => {
    const result = Date.parse(event.at) <= sources.now ? resultOf(event, sources) : undefined;
    if (!result) return [];
    const when = kstDate(event.at);
    return [{ label: `${when.year}년 ${when.month}월 ${when.day}일`, short: `${when.month}월`, value: upper(result.main)!, text: result.main }];
  }).slice(-9);
  return points.length >= 4 ? { points, step: true } : null;
}

const SERIES = { cpi: 'CPIAUCNS', pce: 'PCEPI', jobs: 'UNRATE' } as const;
export function buildReleasePage(slug: ReleaseSlug, sources: Sources & { series: Map<string, number>; warnings: readonly string[] }): ReleasePage {
  const kind = RELEASE_KIND[slug], { events, now } = sources;
  const year = releaseYear(events, kind, now);
  const rows = releaseEvents(events, kind, year, now).map(event => toRow(event, year, sources));
  const all = events.filter(event => event.kind === kind).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const trend = trendOf(all, sources, sources.series);
  return {
    slug, year, rows, next: nextIndex(rows, now), latest: latestOf(all, sources, trend), trend,
    missing: trend?.points.filter(point => point.value === null).map(point => point.label) ?? [],
    checkedOn: checkedOn(kind, sources.warnings, now),
  };
}

export async function loadReleasePage(slug: ReleaseSlug): Promise<ReleasePage> {
  const kind = RELEASE_KIND[slug], id = kind in SERIES ? SERIES[kind as keyof typeof SERIES] : null;
  const [feed, history, rates] = await Promise.all([
    getEconomicFeed({ pastDays: PAST_DAYS }),
    getMacroHistory(id === 'UNRATE' ? [id, 'PAYEMS'] : id ? [id] : []),
    kind === 'bok' ? getBokBaseRates() : Promise.resolve<Rates>([]),
  ]);
  return buildReleasePage(slug, { events: feed.events, series: history[0] ?? new Map(), payrolls: history[1] ?? new Map(), rates, warnings: feed.warnings, now: Date.now() });
}

/** 날짜만 쓰는 곳(모아 보기 화면, 링크 미리보기 그림)이 읽는 일정. 발표 수치는 15분마다 새로 읽으므로, 함께 읽으면 그만큼 자주 다시 만들게 된다. */
const releaseDates = () => getReleaseSchedule(5500, ['bls', 'bea', 'fed', 'bok']);
export async function loadReleaseDates(slug: ReleaseSlug): Promise<Pick<ReleasePage, 'year' | 'rows'>> {
  return buildReleasePage(slug, { events: await releaseDates(), series: new Map(), payrolls: new Map(), rates: [], warnings: [], now: Date.now() });
}

export interface YearPage {
  year: number; entries: CalendarEntry[]; next: number; checkedOn: string;
  /** 주제별 다음 일정. 일정 카드의 달력 한 장에 적는다. */
  topics: Record<ReleaseSlug, { at: string; timeKnown: boolean; time: string }[]>;
}
export function buildYearPage(events: readonly EconomicEvent[], now: number): YearPage {
  const today = kstDate(now);
  const year = calendarYear(now, y => holidayYearCovered('KR', y) && Object.values(RELEASE_KIND).every(kind => releaseYearCovered(events, kind, y)));
  // 다음 해를 보이는 12월에는 올해 남은 일정을 앞에 붙인다.
  const rest = year > today.year ? yearEntries(events, today.year).filter(entry => entry.date >= today.key) : [];
  const entries = [...rest, ...yearEntries(events, year)];
  const topics = Object.fromEntries(RELEASE_SLUGS.map(slug => [slug, entries.filter(entry => entry.slug === slug).map(({ at, timeKnown, time }) => ({ at, timeKnown, time }))])) as YearPage['topics'];
  // 휴장일은 손으로 대조한 목록이라 '오늘 맞춰 봤다'고 하지 않는다. 저장한 일정 가운데 가장 먼저 확인한 날을 적는다.
  const checked = Object.values(snapshot.sourceCheckedAt).sort()[0];
  return { year, entries, next: nextIndex(entries, now), checkedOn: longDate(kstDate(checked).key), topics };
}
export async function loadYearPage(): Promise<YearPage & { now: number }> {
  const events = await releaseDates(), now = Date.now();
  return { ...buildYearPage(events, now), now };
}
