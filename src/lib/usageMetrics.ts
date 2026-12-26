export const USAGE_FEATURES = ['portfolio', 'analysis', 'chart', 'news', 'fundamentals', 'assistant', 'learning', 'company', 'insights', 'other', 'about', 'signup'] as const;
export type UsageFeature = typeof USAGE_FEATURES[number];
export const USAGE_LABELS: Record<UsageFeature, string> = {
  portfolio: '내 투자', analysis: '종목 탐색', chart: '차트', news: '뉴스', fundamentals: '기업 지표',
  assistant: '주비 질문·노트', learning: '배우기', company: '기업·산업 설명', insights: '시장 해설', other: '기타',
  about: '소개 화면', signup: '가입 창',
};
export const USAGE_EVENTS = ['view', 'explore_step', 'related_company', 'brief_read', 'fresh_news_open', 'learning_open', 'learning_read', 'learning_continue',
  // 방문자가 어디까지 갔다가 멈추는지 보는 단계(2026-12-22). 종목·질문 글·주소는 싣지 않는다.
  'about_pick', 'about_brief', 'about_ask', 'about_start', 'about_signup', 'about_app',
  'ask_open', 'ask_sent', 'guest_limit', 'signup_open', 'kakao_click'] as const;
export type UsageEvent = typeof USAGE_EVENTS[number];
export interface UsageSample {
  id: string; session_id: string; started_at: string; ended_at: string;
  active_ms: number; feature: UsageFeature; event: UsageEvent | null;
}
export interface UsageRow extends UsageSample { user_id: string | null; visitor_id: string | null }
export const kstDay = (time: string | number) => new Date(new Date(time).getTime() + 9 * 3600000).toISOString().slice(0, 10);
export const shiftDay = (day: string, offset: number) => new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);

/** Only completed target days qualify; activity on signup day is never a return. */
export function retention(users: { user_id: string; created_at: string }[], active: Map<string, Set<string>>, today: string, lag: number) {
  const first = shiftDay(today, -lag - 7);
  const last = shiftDay(today, -lag - 1);
  const cohort = users.filter(u => { const day = kstDay(u.created_at); return day >= first && day <= last; });
  const returned = cohort.filter(u => active.get(shiftDay(kstDay(u.created_at), lag))?.has(u.user_id)).length;
  return { eligible: cohort.length, returned, rate: cohort.length ? Math.round(returned / cohort.length * 100) : null };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function parseUsagePayload(body: unknown, now = Date.now()): { visitorId: string; samples: UsageSample[] } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.visitorId !== 'string' || !uuid.test(b.visitorId) || !Array.isArray(b.samples) || !b.samples.length || b.samples.length > 20) return null;
  const samples: UsageSample[] = [];
  for (const value of b.samples) {
    if (!value || typeof value !== 'object') return null;
    const s = value as Record<string, unknown>;
    if (typeof s.id !== 'string' || !uuid.test(s.id) || typeof s.session_id !== 'string' || !uuid.test(s.session_id)
      || typeof s.started_at !== 'string' || typeof s.ended_at !== 'string'
      || !USAGE_FEATURES.includes(s.feature as UsageFeature)
      || (s.event !== null && !USAGE_EVENTS.includes(s.event as UsageEvent))) return null;
    const start = Date.parse(s.started_at), end = Date.parse(s.ended_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < now - 600000 || end > now + 30000 || end < start || end - start > 60000
      || typeof s.active_ms !== 'number' || !Number.isInteger(s.active_ms) || s.active_ms < 0 || s.active_ms > end - start
      || (s.active_ms === 0 && s.event === null)) return null;
    if (s.active_ms > 0 && kstDay(start) !== kstDay(end - 1)) return null;
    samples.push({ id: s.id, session_id: s.session_id, started_at: new Date(start).toISOString(), ended_at: new Date(end).toISOString(),
      active_ms: s.active_ms, feature: s.feature as UsageFeature, event: s.event as UsageEvent | null });
  }
  if (new Set(samples.map(s => s.id)).size !== samples.length) return null;
  return { visitorId: b.visitorId, samples };
}

/**
 * 세지 않기로 한 브라우저(/visit-off)의 지난 방문을 빼는 표시. 표에 칸을 늘리지 않으려고, 방문 번호 자리에 브라우저 번호를 그대로 적은 행 하나를 쓴다
 * (보통 행의 방문 번호는 따로 뽑은 무작위 값이라 같을 수 없다). 지난 기록보다 늦게 남으므로 30일 정리 때도 먼저 지워지지 않는다.
 */
export function offMark(visitorId: string, now = new Date().toISOString()): UsageSample {
  return { id: crypto.randomUUID(), session_id: visitorId, started_at: now, ended_at: now, active_ms: 0, feature: 'other', event: 'view' };
}
export function countedRows<T extends { session_id: string; visitor_id: string | null }>(rows: T[]): T[] {
  const off = new Set(rows.filter(r => r.visitor_id && r.session_id === r.visitor_id).map(r => r.visitor_id));
  return off.size ? rows.filter(r => !off.has(r.visitor_id)) : rows;
}

/** A delayed/background timer never fills the suspended interval with activity. */
export function activeElapsed(previous: number, now: number, lastInteraction: number, foreground: boolean): number {
  if (!foreground || now < previous || now - previous > 10000) return 0;
  return Math.max(0, Math.min(now, lastInteraction + 60000) - previous);
}

export function aggregateUsage(rows: UsageRow[], today: string, days: number) {
  const since = shiftDay(today, 1 - days);
  const periods = (length: number, guest: boolean) => new Set(rows.filter(r => r.active_ms > 0 && kstDay(r.started_at) >= shiftDay(today, 1 - length)
    && kstDay(r.started_at) <= today && (guest ? !r.user_id : !!r.user_id)).map(r => guest ? r.visitor_id : r.user_id)).size;
  const selected = rows.filter(r => kstDay(r.started_at) >= since && kstDay(r.started_at) <= today);
  const sessions = new Map<string, { ms: number; user: string; guest: boolean; dates: Set<string>; viewed: boolean; related: boolean; continued: boolean }>();
  const discoveryEvents = ['brief_read','fresh_news_open','learning_open','learning_read','learning_continue'] as const;
  const discoverySessions = Object.fromEntries(discoveryEvents.map(event=>[event,new Set<string>()])) as Record<typeof discoveryEvents[number],Set<string>>;
  const feature = new Map<UsageFeature, { ms: number; users: Set<string>; sessions: Set<string> }>();
  const daily = new Map<string, { ms: number; members: Set<string>; guests: Set<string>; sessions: Set<string> }>();
  for (let i = days - 1; i >= 0; i--) daily.set(shiftDay(today, -i), { ms: 0, members: new Set(), guests: new Set(), sessions: new Set() });
  for (const r of selected.sort((a, b) => a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id))) {
    const user = r.user_id ? `u:${r.user_id}` : `g:${r.visitor_id}`;
    const key = `${user}:${r.session_id}`;
    if (r.event && discoveryEvents.includes(r.event as typeof discoveryEvents[number])) discoverySessions[r.event as typeof discoveryEvents[number]].add(key);
    const s = sessions.get(key) ?? { ms: 0, user, guest: !r.user_id, dates: new Set<string>(), viewed: false, related: false, continued: false };
    if (s.related && r.event === 'explore_step') s.continued = true;
    if (r.feature === 'company') s.viewed = true;
    if (s.viewed && r.event === 'related_company') s.related = true;
    s.ms += r.active_ms;
    if (r.active_ms > 0) s.dates.add(kstDay(r.started_at));
    sessions.set(key, s);
    if (!r.active_ms) continue;
    const f = feature.get(r.feature) ?? { ms: 0, users: new Set<string>(), sessions: new Set<string>() };
    f.ms += r.active_ms; f.users.add(user); f.sessions.add(key); feature.set(r.feature, f);
    const d = daily.get(kstDay(r.started_at))!;
    d.ms += r.active_ms; (s.guest ? d.guests : d.members).add(user); d.sessions.add(key);
  }
  const durations = [...sessions.values()].filter(s => s.ms > 0).map(s => s.ms).sort((a,b) => a-b);
  const totalMs = durations.reduce((a,b) => a+b, 0);
  const mid = Math.floor(durations.length / 2);
  const visitorDays = new Map<string, Set<string>>();
  for (const s of sessions.values()) if (s.ms) { const set = visitorDays.get(s.user) ?? new Set<string>(); s.dates.forEach(d => set.add(d)); visitorDays.set(s.user, set); }
  const viewed = [...sessions.values()].filter(s => s.viewed).length;
  const related = [...sessions.values()].filter(s => s.related).length;
  const continued = [...sessions.values()].filter(s => s.continued).length;
  return {
    discovery: Object.fromEntries(discoveryEvents.map(event=>[event,discoverySessions[event].size])) as Record<typeof discoveryEvents[number],number>,
    members: { dau: periods(1, false), wau: periods(7, false), mau: periods(30, false) },
    guests: { dau: periods(1, true), wau: periods(7, true), mau: periods(30, true) },
    sessions: durations.length, totalMs, averageMs: durations.length ? Math.round(totalMs / durations.length) : null,
    medianMs: durations.length ? (durations.length % 2 ? durations[mid] : (durations[mid-1]+durations[mid])/2) : null,
    visitsPerVisitor: visitorDays.size ? durations.length / visitorDays.size : null,
    daysPerVisitor: visitorDays.size ? [...visitorDays.values()].reduce((n,s) => n+s.size,0) / visitorDays.size : null,
    features: [...feature].map(([id,f]) => ({ id, activeMs: f.ms, visitors: f.users.size, sessions: f.sessions.size })).sort((a,b) => b.activeMs-a.activeMs),
    daily: [...daily].map(([date,d]) => ({ date, activeMs: d.ms, members: d.members.size, guests: d.guests.size, sessions: d.sessions.size })),
    exploration: { viewed, related, continued, rate: viewed ? Math.round(continued / viewed * 100) : null },
  };
}
export type UsageSummary = ReturnType<typeof aggregateUsage>;

/** 비회원 단계 — 관리자 이용 현황의 '어디까지 가나요?'. 같은 기간 안에서 단계마다 그 단계를 한 번이라도 지난 브라우저 수를 센다. */
export const ABOUT_STEPS = [
  ['about_view', '소개 화면 방문'], ['about_pick', '종목 고름'], ['about_brief', '결과 봄'],
  ['about_ask', '주비 질문 누름'], ['about_start', '이 종목으로 시작'], ['about_app', '다른 링크로 앱 이동'], ['about_signup', '가입 누름'],
] as const;
export const APP_STEPS = [
  ['app_view', '앱 방문'], ['ask_open', '질문창 열림'], ['ask_sent', '질문 보냄'], ['guest_limit', '비로그인 1회 다 씀'],
  ['signup_open', '로그인·가입 창 열림'], ['kakao_click', '카카오 누름'],
] as const;
const STEP_LABELS: Record<string, string> = Object.fromEntries([...ABOUT_STEPS, ...APP_STEPS]);

function stepOf(row: Pick<UsageRow, 'event' | 'feature'>): string | null {
  if (row.event === 'view') return row.feature === 'about' ? 'about_view' : 'app_view';
  return row.event && row.event in STEP_LABELS ? row.event : null;
}

/** 한 행이 '어디'였는지 — 단계 행은 단계 이름, 시간 행은 기능 이름. */
function placeOf(row: Pick<UsageRow, 'event' | 'feature'>): string {
  const step = stepOf(row);
  return step && step !== 'about_view' && step !== 'app_view' ? STEP_LABELS[step] : USAGE_LABELS[row.feature];
}

/**
 * 비회원 방문의 단계·끝난 곳·최근 방문 흐름. 회원 행은 세지 않는다(가입 뒤 활동은 회원 지표에서 본다).
 * newAccounts는 같은 기간 새 계정 수 — 비회원 기록과 계정을 잇지 않으므로 '같은 사람'이라는 뜻은 아니다.
 */
export function aggregateFunnel(rows: UsageRow[], today: string, days: number, newAccounts: number | null) {
  const since = shiftDay(today, 1 - days);
  const guest = rows.filter(r => r.visitor_id && kstDay(r.started_at) >= since && kstDay(r.started_at) <= today)
    .sort((a, b) => a.ended_at.localeCompare(b.ended_at) || a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id));
  const reached = new Map<string, Set<string>>();
  const sessions = new Map<string, UsageRow[]>();
  for (const r of guest) {
    const step = stepOf(r);
    if (step) { const set = reached.get(step) ?? new Set<string>(); set.add(r.visitor_id!); reached.set(step, set); }
    const key = `${r.visitor_id}:${r.session_id}`;
    sessions.set(key, [...(sessions.get(key) ?? []), r]);
  }
  const count = (steps: readonly (readonly [string, string])[]) => steps.map(([id, label]) => ({ id, label, visitors: reached.get(id)?.size ?? 0 }));
  const exits = new Map<string, number>();
  const recent: { startedAt: string; activeMs: number; path: string[] }[] = [];
  for (const list of sessions.values()) {
    const last = list.at(-1)!;
    const place = last.event === 'kakao_click' ? '카카오 로그인으로 이동' : placeOf(last);
    exits.set(place, (exits.get(place) ?? 0) + 1);
    const path: string[] = [];
    for (const r of list) { const p = placeOf(r); if (path.at(-1) !== p) path.push(p); }
    recent.push({ startedAt: list[0].started_at, activeMs: list.reduce((n, r) => n + r.active_ms, 0), path: path.slice(0, 14) });
  }
  return {
    about: count(ABOUT_STEPS),
    app: count(APP_STEPS),
    newAccounts,
    guestSessions: sessions.size,
    exits: [...exits].map(([place, sessionsEnded]) => ({ place, sessions: sessionsEnded })).sort((a, b) => b.sessions - a.sessions),
    recent: recent.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 15),
  };
}
export type FunnelSummary = ReturnType<typeof aggregateFunnel>;
