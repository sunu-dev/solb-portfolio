import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { requireServiceClient } from '@/lib/supabaseServer';
import { getAiMonthlyBudgetStatus } from '@/lib/aiBudgetGuard';
import { withAbortDeadline } from '@/lib/withAbortDeadline';
import { getAnalysisDay } from '@/utils/analysisQuota';
import { countedRows } from '@/lib/usageMetrics';

/**
 * 관리자 첫 화면 "오늘 한눈에"(2026-12-17 사용자 선택 A안).
 * 예전 통계(/api/admin/overview)는 아홉 가지를 한 번에 읽어 하나만 실패해도 화면 전체가 오류였다.
 * 여기서는 항목마다 따로 읽고 기한을 둔다. 실패한 항목은 null로 돌려주고 failed에 이름을 남긴다.
 * 개인 식별 정보(이메일·계정 id)는 돌려주지 않는다.
 */
const PART_DEADLINE_MS = 4000;
const ANALYSIS_USAGE_FILTER = 'mentor_id.is.null,mentor_id.not.in.(ai-chok,ocr-import)';
type Db = ReturnType<typeof requireServiceClient>;

const kstMidnightIso = (day: string) => new Date(`${day}T00:00:00+09:00`).toISOString();
const count = (result: { count: number | null; error: unknown }) => {
  if (result.error || typeof result.count !== 'number') throw new Error('count_unavailable');
  return result.count;
};

async function signups(db: Db, today: string) {
  // 가입자 수가 아직 적다(2026-12 기준 수 명). 1,000명을 넘으면 페이지를 나눠 세도록 바꾼다.
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  const todayStart = Date.parse(kstMidnightIso(today));
  const yesterdayStart = todayStart - 86_400_000;
  let todayCount = 0, yesterdayCount = 0;
  for (const user of data.users) {
    const created = Date.parse(user.created_at);
    if (created >= todayStart) todayCount++;
    else if (created >= yesterdayStart) yesterdayCount++;
  }
  return { today: todayCount, yesterday: yesterdayCount, total: data.users.length };
}

async function visitors(db: Db, today: string, signal: AbortSignal) {
  const { data, error } = await db.from('usage_samples').select('session_id, visitor_id, user_id')
    .gte('started_at', kstMidnightIso(today)).limit(5000).abortSignal(signal);
  if (error || !Array.isArray(data)) throw new Error('visitors_unavailable');
  const all = new Set<string>(), members = new Set<string>();
  for (const row of countedRows(data as { session_id: string; visitor_id: string | null; user_id: string | null }[])) {
    if (row.visitor_id) all.add(row.visitor_id);
    if (row.user_id) members.add(row.user_id);
  }
  return { today: all.size, members: members.size };
}

async function aiQuestions(db: Db, today: string, signal: AbortSignal) {
  const [all, guests, symbols] = await Promise.all([
    db.from('ai_usage').select('*', { count: 'exact', head: true }).eq('date', today).or(ANALYSIS_USAGE_FILTER).abortSignal(signal),
    db.from('ai_usage').select('*', { count: 'exact', head: true }).eq('date', today).is('user_id', null).or(ANALYSIS_USAGE_FILTER).abortSignal(signal),
    db.from('ai_usage').select('symbol').eq('date', today).or(ANALYSIS_USAGE_FILTER).not('symbol', 'is', null).limit(2000).abortSignal(signal),
  ]);
  if (symbols.error || !Array.isArray(symbols.data)) throw new Error('symbols_unavailable');
  const tally = new Map<string, number>();
  for (const row of symbols.data as { symbol: string }[]) {
    if (row.symbol && row.symbol !== 'GENERAL') tally.set(row.symbol, (tally.get(row.symbol) ?? 0) + 1);
  }
  const top = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([symbol, n]) => ({ symbol, count: n }));
  return { today: count(all), guests: count(guests), topSymbols: top };
}

async function service(db: Db, signal: AbortSignal) {
  const started = Date.now();
  const { data, error } = await db.from('app_config').select('key, value').eq('key', 'service_mode').abortSignal(signal);
  if (error || !Array.isArray(data)) throw new Error('config_unavailable');
  const mode = (data[0] as { value?: unknown } | undefined)?.value;
  // 가장 가벼운 조회 한 번의 왕복 시간으로 DB 응답 속도를 보여 준다(서버 → Supabase).
  return { mode: typeof mode === 'string' ? mode : null, dbLatencyMs: Date.now() - started };
}

async function todo(db: Db, signal: AbortSignal) {
  const [reports, quality, waitlist, listings] = await Promise.all([
    db.from('bug_reports').select('*', { count: 'exact', head: true }).or('status.is.null,status.not.in.(resolved,wontfix)').abortSignal(signal),
    db.from('assistant_quality_cases').select('*', { count: 'exact', head: true }).eq('review_status', 'new').abortSignal(signal),
    db.from('signup_waitlist').select('*', { count: 'exact', head: true }).is('admitted_at', null).abortSignal(signal),
    db.from('stock_listings').select('*', { count: 'exact', head: true }).eq('status', 'eligible').abortSignal(signal),
  ]);
  return { reports: count(reports), quality: count(quality), waitlist: count(waitlist), listings: count(listings) };
}

export const GET = defineRoute({
  name: '/api/admin/today',
  auth: 'admin',
  handler: async () => {
    const db = requireServiceClient();
    const today = getAnalysisDay();
    const run = <T,>(work: (signal: AbortSignal) => Promise<T>) => withAbortDeadline(work, PART_DEADLINE_MS);
    const parts = {
      signups: run(() => signups(db, today)),
      visitors: run(signal => visitors(db, today, signal)),
      ai: run(signal => aiQuestions(db, today, signal)),
      service: run(signal => service(db, signal)),
      todo: run(signal => todo(db, signal)),
      budget: getAiMonthlyBudgetStatus(),
    };
    const names = Object.keys(parts) as (keyof typeof parts)[];
    const settled = await Promise.allSettled(names.map(name => parts[name]));
    const body: Record<string, unknown> = { day: today, at: new Date().toISOString(), failed: [] as string[] };
    settled.forEach((result, index) => {
      const name = names[index];
      if (result.status === 'fulfilled') body[name] = result.value;
      else { body[name] = null; (body.failed as string[]).push(name); }
    });
    const budget = body.budget as Awaited<typeof parts.budget> | null;
    if (budget) body.budget = { enabled: budget.enabled, allowed: budget.allowed, budgetUsd: budget.budgetUsd, stopAtUsd: budget.stopAtUsd, spentUsd: budget.spentUsd, reason: budget.reason ?? null };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  },
});
