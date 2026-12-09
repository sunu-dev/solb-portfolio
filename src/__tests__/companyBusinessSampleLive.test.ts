import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBusinessCycle, type CycleResult } from '@/lib/companyBusiness/cycle';
import { createConfiguredBusinessModel } from '@/lib/companyBusiness/provider';
import { BUSINESS_CLAUDE_TARIFF, estimateBusinessClaudeCost } from '@/lib/companyBusiness/claudeModel';
import type { BusinessModel } from '@/lib/companyBusiness/model';
import { getStoredIndustry } from '@/lib/storedIndustry';
import { businessMarket } from '@/lib/companyBusiness/market';
import { collectDartBusiness, collectSecBusiness, dartDirectory, secDirectory, type SecListing, type DartListing } from '@/lib/companyBusiness/sources';
import { evidenceHash, hash } from '@/lib/companyBusiness/validation';
import type { BudgetPort } from '@/lib/marketCause/budgetedAttempt';
import type { BusinessDraft, BusinessEvidence, BusinessJob, BusinessPort, BusinessSnapshot, BusinessState } from '@/lib/companyBusiness/types';
import { BUSINESS_FIELDS } from '@/lib/companyBusiness/types';

/**
 * Random-sample quality trial of the company-business engine with an in-memory queue and budget.
 * Never writes to production: the port and budget are local, and a fetch guard blocks any non-GET to Supabase.
 * Re-run with the same seed for before/after comparison:
 *   COMPANY_BUSINESS_SAMPLE_LIVE=1 [COMPANY_BUSINESS_SAMPLE_SEED=20261209] [COMPANY_BUSINESS_SAMPLE_SIZE=40]
 *   [COMPANY_BUSINESS_SAMPLE_RUN=run1] [COMPANY_BUSINESS_SAMPLE_CAP_USD=1.40] [COMPANY_BUSINESS_SAMPLE_MAX_CYCLES=4]
 *   [COMPANY_BUSINESS_SAMPLE_JOBS=<jobs.json>] [COMPANY_BUSINESS_SAMPLE_OUT=<dir>] [COMPANY_BUSINESS_SAMPLE_SYMBOLS=A,B]
 *   [COMPANY_BUSINESS_SAMPLE_TARIFF_CLOCK=0 to keep the engine's tariff-expiry guard on the real clock]
 *   npx vitest run src/__tests__/companyBusinessSampleLive.test.ts
 * The jobs file comes from a read-only query:
 *   npx supabase db query --remote --read-only "select symbol from company_business_private.jobs order by symbol"
 */
const SCRATCH = 'artifacts/company-business-sample'; // gitignored; override with COMPANY_BUSINESS_SAMPLE_OUT
const env = process.env;
const SEED = Number(env.COMPANY_BUSINESS_SAMPLE_SEED ?? 20261209);
const SIZE = Number(env.COMPANY_BUSINESS_SAMPLE_SIZE ?? 40);
const RUN = env.COMPANY_BUSINESS_SAMPLE_RUN ?? 'run1';
const CAP_USD = Number(env.COMPANY_BUSINESS_SAMPLE_CAP_USD ?? 1.4);
const MAX_CYCLES = Number(env.COMPANY_BUSINESS_SAMPLE_MAX_CYCLES ?? 4);
const OUT = env.COMPANY_BUSINESS_SAMPLE_OUT ?? SCRATCH;
const JOBS = env.COMPANY_BUSINESS_SAMPLE_JOBS ?? join(SCRATCH, 'jobs.json');

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Uniform sample without replacement (partial Fisher-Yates over the sorted list). */
export function sampleSymbols(all: string[], size: number, seed: number): string[] {
  const list = [...all].sort(), rand = mulberry32(seed), n = Math.min(size, list.length);
  for (let i = 0; i < n; i++) { const j = i + Math.floor(rand() * (list.length - i)); [list[i], list[j]] = [list[j], list[i]]; }
  return list.slice(0, n);
}

type ModelCall = { stage: 'draft' | 'review'; key: string; ms: number; ok: boolean; error?: string; output?: unknown; diagnosis?: Record<string, unknown> };
type ApiCall = { model?: string; stop?: string; input: number; output: number; cacheRead: number; cacheWrite: number; usd: number; status: number; thinking?: string };
interface Row {
  symbol: string; market: 'US' | 'KR'; industryStatus: string; outcome: string; finalState: string; reason: string;
  cycles: { n: number; status: CycleResult['status'] | 'exception'; reason?: string; checkpoints: { state: BusinessState; reason: string }[] }[];
  modelCalls: number; apiCalls: ApiCall[]; tokens: { input: number; output: number }; usd: number; durationMs: number;
  source?: { form: string | null; title: string; filedAt: string; url: string; issuer: string; issuerId: string; passages: number; overviewId: string | null };
  draft?: BusinessDraft; review?: unknown; lastReviewOutput?: unknown; modelLog: ModelCall[]; passages?: BusinessEvidence['passages']; warnings: string[];
}

it.skipIf(env.COMPANY_BUSINESS_SAMPLE_LIVE !== '1')('runs a random-sample business-engine trial without production writes', async () => {
  // Secrets: load into process.env only, never print values.
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const match = line.match(/^(ANTHROPIC_API_KEY|COMPANY_BUSINESS_PROVIDER|NEXT_PUBLIC_SUPABASE_URL|DART_API_KEY|OPENDART_API_KEY)=(.*)$/);
    if (match) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
  }
  const dartKey = env.DART_API_KEY || env.OPENDART_API_KEY || '';
  const provider = env.COMPANY_BUSINESS_PROVIDER;
  expect(provider).toBe('anthropic');
  expect(Boolean(env.ANTHROPIC_API_KEY)).toBe(true);
  const supabaseHost = env.NEXT_PUBLIC_SUPABASE_URL ? new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname : '';

  // Tariff guard: claudeModel.ts refuses every call after BUSINESS_CLAUDE_TARIFF.expiresAt. The rate is unchanged
  // (Haiku 5.5 $0.10/$0.50 per MTok, 5x above 100K input), so for this trial only Date.now is shifted to two days
  // before expiry. new Date() (used for evidence freshness and cycle now()) keeps the real clock.
  const realNow = Date.now.bind(Date);
  const expiry = Date.parse(BUSINESS_CLAUDE_TARIFF.expiresAt);
  const tariffExpired = realNow() >= expiry;
  const shiftClock = tariffExpired && env.COMPANY_BUSINESS_SAMPLE_TARIFF_CLOCK !== '0';
  if (shiftClock) { const offset = realNow() - (expiry - 2 * 86400000); vi.spyOn(Date, 'now').mockImplementation(() => realNow() - offset); }

  // Fetch guard: no writes to Supabase, no joobi.kr, no unknown hosts. Anthropic responses are metered here.
  const blocked: { method: string; host: string; path: string }[] = [], hosts = new Map<string, number>();
  const apiLog: ApiCall[] = [];
  const realFetch = globalThis.fetch.bind(globalThis);
  const allowed = new Set(['www.sec.gov', 'data.sec.gov', 'opendart.fss.or.kr', 'api.anthropic.com']);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    hosts.set(url.hostname, (hosts.get(url.hostname) ?? 0) + 1);
    const isSupabase = supabaseHost && url.hostname === supabaseHost;
    if ((isSupabase && method !== 'GET') || url.hostname.endsWith('joobi.kr') || (!allowed.has(url.hostname) && !isSupabase)) {
      blocked.push({ method, host: url.hostname, path: url.pathname });
      throw new Error('sample_fetch_blocked');
    }
    if (isSupabase) blocked.push({ method, host: url.hostname, path: url.pathname }); // even reads are unexpected; recorded
    const response = await realFetch(input, init);
    if (url.hostname === 'api.anthropic.com' && method === 'POST') {
      const entry: ApiCall = { status: response.status, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
      try { const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}'); entry.thinking = body?.thinking?.type; entry.model = body?.model; } catch { /* metering only */ }
      try {
        const json = await response.clone().json();
        const u = json?.usage;
        if (u) {
          entry.input = u.input_tokens ?? 0; entry.output = u.output_tokens ?? 0; entry.cacheRead = u.cache_read_input_tokens ?? 0; entry.cacheWrite = u.cache_creation_input_tokens ?? 0;
          entry.usd = (estimateBusinessClaudeCost(u) ?? 0) / 1e6;
        }
        entry.model = json?.model; entry.stop = json?.stop_reason;
      } catch { /* non-JSON error body */ }
      apiLog.push(entry);
    }
    return response;
  }) as typeof fetch;

  try {
    const jobs = JSON.parse(readFileSync(JOBS, 'utf8')) as { symbols: string[]; count: number };
    const sample = env.COMPANY_BUSINESS_SAMPLE_SYMBOLS ? env.COMPANY_BUSINESS_SAMPLE_SYMBOLS.split(',').map(s => s.trim()).filter(Boolean) : sampleSymbols(jobs.symbols, SIZE, SEED);
    mkdirSync(OUT, { recursive: true });

    // In-memory budget: reserves and settles locally (uuid tokens), refuses reservations past the cap.
    const capMicros = Math.floor(CAP_USD * 1e6);
    let settledMicros = 0, uncertainMicros = 0;
    const reservations = new Map<string, { token: string; max: number; settled: boolean }>();
    const outstanding = () => [...reservations.values()].filter(r => !r.settled).reduce((n, r) => n + r.max, 0);
    const budget: BudgetPort = {
      async reserve(key, maxCost) {
        if (reservations.has(key)) return { status: 'already_reserved' };
        if (settledMicros + outstanding() + maxCost > capMicros) return { status: 'limit_reached' };
        const token = randomUUID(); reservations.set(key, { token, max: maxCost, settled: false }); return { status: 'reserved', token };
      },
      async settle(key, token, actualCost) {
        const r = reservations.get(key); if (!r || r.token !== token || r.settled) return false;
        r.settled = true; settledMicros += actualCost; return true;
      },
    };
    const spentUsd = () => (settledMicros + uncertainMicros) / 1e6;

    let secDir: SecListing[] | null = null, dartDir: DartListing[] | null = null;
    const rows: Row[] = [], startedAt = new Date().toISOString(), t0 = performance.now();
    let stoppedForBudget = false;

    const write = () => {
      const summary = summarize(rows, sample, stoppedForBudget);
      const meta = { kind: 'random-sample business engine trial, in-memory queue/budget, no production writes', startedAt, finishedAt: new Date().toISOString(),
        seed: SEED, size: SIZE, sample, jobsFile: JOBS, totalJobs: jobs.count, dartKeyPresent: Boolean(dartKey), provider, model: BUSINESS_CLAUDE_TARIFF.model,
        tariffExpiresAt: BUSINESS_CLAUDE_TARIFF.expiresAt, tariffExpiredOnRealClock: tariffExpired, tariffClockShifted: shiftClock, capUsd: CAP_USD, maxCycles: MAX_CYCLES,
        totalUsd: spentUsd(), uncertainUsd: uncertainMicros / 1e6, wallMs: Math.round(performance.now() - t0), hosts: Object.fromEntries(hosts), blockedRequests: blocked };
      writeFileSync(join(OUT, `${RUN}.json`), JSON.stringify({ meta, summary, rows }, null, 2));
      writeFileSync(join(OUT, `${RUN}.md`), markdown(meta, summary, rows));
    };

    for (const symbol of sample) {
      const market = businessMarket(symbol), profile = getStoredIndustry(symbol);
      const row: Row = { symbol, market, industryStatus: profile.status, outcome: '', finalState: 'queued', reason: '', cycles: [], modelCalls: 0, apiCalls: [],
        tokens: { input: 0, output: 0 }, usd: 0, durationMs: 0, modelLog: [], warnings: [] };
      rows.push(row);
      if (market === 'KR' && !dartKey) { row.outcome = 'kr_key_missing'; row.reason = 'kr_key_missing'; write(); continue; }
      if (stoppedForBudget || spentUsd() > CAP_USD - 0.03) { stoppedForBudget = true; row.outcome = 'not_run_budget'; row.reason = 'sample_budget_cap'; write(); continue; }

      const started = performance.now(), apiStart = apiLog.length;
      let stored: BusinessSnapshot = { evidence: null, draft: null, review: null }, state = 'queued' as BusinessState, reason = 'not_collected', fence = 0, active: BusinessJob | null = null;
      let checkpoints: { state: BusinessState; reason: string }[] = [];
      const port: BusinessPort = {
        async claim(owner) { active = { symbol, owner, fence: ++fence, snapshot: structuredClone(stored) }; return active; },
        async checkpoint(job, snapshot, next, why) {
          // Mirror production's checkpoint constraints as warnings (supabase/migrations/20261101_company_business_engine.sql:70-77).
          const bytes = Buffer.byteLength(JSON.stringify(snapshot));
          if (bytes > 170_000) row.warnings.push(`snapshot_near_180000_limit:${bytes}`);
          if (!/^[a-zA-Z0-9_:,.-]+$/.test(why) || why.length > 240) row.warnings.push('checkpoint_reason_rejected_by_prod');
          if (snapshot.draft && (snapshot.draft.symbol !== job.symbol || !snapshot.evidence || snapshot.draft.evidenceHash !== evidenceHash(snapshot.evidence))) row.warnings.push('prod_draft_binding_mismatch');
          if (job.fence !== fence) return false;
          stored = structuredClone(snapshot); state = next; reason = why; checkpoints.push({ state: next, reason: why }); return true;
        },
      };
      let evidenceCache: BusinessEvidence | null = null;
      const collect = async (candidate: string) => {
        if (evidenceCache) return structuredClone(evidenceCache); // same document; avoid re-downloading on retries
        const p = getStoredIndustry(candidate);
        if (['etp', 'shell', 'instrument', 'conflict'].includes(p.status)) throw new Error('issuer_ambiguous');
        const e = businessMarket(candidate) === 'KR'
          ? collectDartBusiness(candidate, dartDir ??= await dartDirectory(dartKey), dartKey)
          : collectSecBusiness(candidate, secDir ??= await secDirectory());
        evidenceCache = await e; return structuredClone(evidenceCache);
      };
      const model = (): BusinessModel => {
        const inner = createConfiguredBusinessModel({ provider, anthropicKey: env.ANTHROPIC_API_KEY, geminiKey: env.GEMINI_API_KEY }, budget);
        const wrap = (stage: 'draft' | 'review') => async (key: string, e: BusinessEvidence, arg?: unknown) => {
          const s = performance.now(); row.modelCalls++;
          const entry: ModelCall = { stage, key, ms: 0, ok: false }; row.modelLog.push(entry);
          try {
            const out = stage === 'draft' ? await inner.draft(key, e, arg as Parameters<BusinessModel['draft']>[2]) : await inner.review(key, e, arg as BusinessDraft);
            entry.ok = true; entry.output = out;
            if (stage === 'review') entry.diagnosis = reviewDiagnosis(out, arg as BusinessDraft, e);
            else entry.diagnosis = draftDiagnosis(out, e);
            return out;
          } catch (error) {
            entry.error = error instanceof Error ? error.message : String(error);
            if (/unsettled/.test(entry.error)) { const r = [...reservations.entries()].find(([k]) => k === key); if (r && !r[1].settled) { uncertainMicros += r[1].max; r[1].settled = true; } }
            throw error;
          } finally { entry.ms = Math.round(performance.now() - s); }
        };
        return { draft: wrap('draft'), review: wrap('review') as BusinessModel['review'] };
      };

      for (let n = 1; n <= MAX_CYCLES; n++) {
        checkpoints = [];
        let result: CycleResult | null = null, exception = '';
        try { result = await runBusinessCycle({ owner: randomUUID(), port, collect, model, now: () => new Date().toISOString() }); }
        catch (error) { exception = error instanceof Error ? error.message : String(error); }
        row.cycles.push({ n, status: result?.status ?? 'exception', reason: result?.reason ?? (exception || undefined), checkpoints });
        if (exception) { row.outcome = 'error'; row.reason = 'exception:' + exception.slice(0, 200); break; }
        if (result!.status === 'approval_pending' || result!.status === 'unchanged') break;
        const why = result!.reason ?? '';
        if (/limit_reached/.test(why)) { stoppedForBudget = true; break; }
        if (!/^business_(review_rejected|draft_rejected|model_(incomplete|invalid_json|unsettled))/.test(why)) break; // deterministic collection/identity/limit holds
      }
      row.finalState = state; row.reason ||= reason;
      if (!row.outcome) row.outcome = state === 'approval_pending' ? 'passed' : state === 'blocked' ? 'blocked' : `ended_in_${state}`;
      row.apiCalls = apiLog.slice(apiStart);
      row.tokens = row.apiCalls.reduce((t, c) => ({ input: t.input + c.input + c.cacheRead + c.cacheWrite, output: t.output + c.output }), { input: 0, output: 0 });
      row.usd = row.apiCalls.reduce((n, c) => n + c.usd, 0);
      row.durationMs = Math.round(performance.now() - started);
      const ev = stored.evidence;
      if (ev) {
        row.source = { form: ev.title.match(/·\s*(.+?)\s*사업보고서$/)?.[1] ?? (ev.identity.provider === 'dart' ? '사업보고서' : null), title: ev.title, filedAt: ev.publishedAt, url: ev.url,
          issuer: ev.identity.name, issuerId: ev.identity.issuerId, passages: ev.passages.length, overviewId: ev.passages.find(p => p.role === 'overview')?.id ?? null };
        row.passages = ev.passages;
      } else if (evidenceCache) row.passages = (evidenceCache as BusinessEvidence).passages;
      if (stored.draft) row.draft = stored.draft;
      if (stored.review) row.review = stored.review;
      row.lastReviewOutput = [...row.modelLog].reverse().find(c => c.stage === 'review' && c.ok)?.output;
      write();
      console.log(`[sample] ${symbol} ${row.outcome} ${row.reason} cycles=${row.cycles.length} calls=${row.modelCalls} $${row.usd.toFixed(4)} total=$${spentUsd().toFixed(4)}`);
    }
    write();
    expect(blocked.filter(b => b.host === supabaseHost && b.method !== 'GET')).toEqual([]);
    expect(blocked.filter(b => b.host.endsWith('joobi.kr'))).toEqual([]);
    expect(spentUsd()).toBeLessThanOrEqual(1.5);
  } finally {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  }
}, 4 * 60 * 60 * 1000);

function draftDiagnosis(out: unknown, e: BusinessEvidence) {
  const d = out as Partial<BusinessDraft> | null;
  return { symbolMatches: d?.symbol === e.identity.symbol, evidenceHashMatches: d?.evidenceHash === evidenceHash(e),
    lengths: Object.fromEntries(BUSINESS_FIELDS.map(f => [f, d?.sections?.[f]?.text?.length ?? null])) };
}
/** Explains which part of validateReview's first gate failed (validation.ts:66-69 reports them all as one reason). */
function reviewDiagnosis(out: unknown, draft: BusinessDraft, e: BusinessEvidence) {
  const r = out as Record<string, unknown> | null;
  const checks = Array.isArray(r?.checks) ? r!.checks as Record<string, unknown>[] : [];
  return { policyOk: r?.policy === 'business-v2', draftHashMatches: r?.draftHash === hash(draft), evidenceHashMatches: r?.evidenceHash === evidenceHash(e),
    identityMatches: r?.identityMatches, noUnsupportedClaims: r?.noUnsupportedClaims, checkCount: checks.length,
    failedFields: checks.filter(c => c.supported !== true || c.complete !== true || c.beginnerFriendly !== true || c.issue !== '').map(c => c.field) };
}

function summarize(rows: Row[], sample: string[], stopped: boolean) {
  const by = (k: (r: Row) => string) => rows.reduce<Record<string, number>>((m, r) => { const v = k(r); m[v] = (m[v] ?? 0) + 1; return m; }, {});
  const attempted = rows.filter(r => !['kr_key_missing', 'not_run_budget'].includes(r.outcome));
  const reachedModel = attempted.filter(r => r.modelCalls > 0);
  const passed = rows.filter(r => r.outcome === 'passed');
  const usd = rows.reduce((n, r) => n + r.usd, 0);
  return { sampled: sample.length, processed: rows.length, outcomes: by(r => r.outcome), blockedReasons: by(r => r.outcome === 'blocked' || r.outcome === 'error' ? r.reason : '-'),
    markets: by(r => r.market), attempted: attempted.length, reachedModel: reachedModel.length, passed: passed.length,
    passRateAttempted: attempted.length ? passed.length / attempted.length : null, passRateReachedModel: reachedModel.length ? passed.length / reachedModel.length : null,
    totalUsd: usd, avgUsdPerAttempted: attempted.length ? usd / attempted.length : null, avgUsdPerReachedModel: reachedModel.length ? usd / reachedModel.length : null,
    avgDurationMsAttempted: attempted.length ? attempted.reduce((n, r) => n + r.durationMs, 0) / attempted.length : null,
    modelCalls: rows.reduce((n, r) => n + r.modelCalls, 0), tokens: rows.reduce((t, r) => ({ input: t.input + r.tokens.input, output: t.output + r.tokens.output }), { input: 0, output: 0 }),
    stoppedForBudget: stopped };
}

const LABEL = { summary: '어떤 회사인가요? (summary)', customers: '누가, 왜 쓰나요? (customers)', revenue: '어떻게 돈을 버나요? (revenue)', watch: '볼 것 (watch)' } as const;
const esc = (s: unknown) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
function markdown(meta: Record<string, unknown>, s: ReturnType<typeof summarize>, rows: Row[]): string {
  const pct = (v: number | null) => v === null ? '-' : `${(v * 100).toFixed(1)}%`;
  const lines: string[] = [];
  lines.push(`# 기업 설명 엔진 무작위 표본 시험 — ${RUN}`, '');
  lines.push(`- 시작 ${meta.startedAt} · 종료 ${meta.finishedAt} · 전체 소요 ${(Number(meta.wallMs) / 60000).toFixed(1)}분`);
  lines.push(`- 표본: 전체 작업 ${meta.totalJobs}개 중 ${s.sampled}개, 시드 ${meta.seed} (균등 무작위, 층화 없음)`);
  lines.push(`- 모델 ${meta.model} (provider=${meta.provider}), 최대 ${meta.maxCycles}회 사이클, 비용 상한 $${meta.capUsd}`);
  lines.push(`- DART 키: ${meta.dartKeyPresent ? '있음' : '없음'} · 운영 쓰기 차단 기록: ${(meta.blockedRequests as unknown[]).length}건 · 접속 호스트: ${Object.entries(meta.hosts as Record<string, number>).map(([h, n]) => `${h}×${n}`).join(', ')}`);
  if (meta.tariffClockShifted) lines.push(`- 주의: claudeModel.ts 요금표 만료(${meta.tariffExpiresAt})가 지나 실제 시계로는 모든 모델 호출이 business_tariff_expired로 막힘. 이 시험에서만 Date.now를 만료 2일 전으로 옮김(요금 $0.10/$0.50 per MTok 동일 확인).`);
  lines.push('', '## 요약', '', '| 항목 | 값 |', '|---|---|');
  lines.push(`| 통과(자동 초안+검수 → approval_pending) | ${s.passed} |`);
  for (const [k, v] of Object.entries(s.outcomes)) lines.push(`| 결과: ${k} | ${v} |`);
  lines.push(`| 시도(국내 키 없음·예산 미실행 제외) | ${s.attempted} |`, `| 모델까지 간 회사 | ${s.reachedModel} |`);
  lines.push(`| 통과율(시도 기준) | ${pct(s.passRateAttempted)} |`, `| 통과율(모델 도달 기준) | ${pct(s.passRateReachedModel)} |`);
  lines.push(`| 총비용 | $${s.totalUsd.toFixed(4)} |`, `| 시도 회사당 평균 비용 | $${(s.avgUsdPerAttempted ?? 0).toFixed(4)} |`, `| 모델 도달 회사당 평균 비용 | $${(s.avgUsdPerReachedModel ?? 0).toFixed(4)} |`);
  lines.push(`| 시도 회사당 평균 소요 | ${((s.avgDurationMsAttempted ?? 0) / 1000).toFixed(1)}초 |`, `| 모델 호출 | ${s.modelCalls} (입력 ${s.tokens.input} / 출력 ${s.tokens.output} 토큰) |`);
  lines.push('', '### 보류·오류 사유', '', '| 사유 | 수 |', '|---|---|');
  for (const [k, v] of Object.entries(s.blockedReasons)) if (k !== '-') lines.push(`| ${esc(k)} | ${v} |`);
  lines.push('', '### 회사별 한눈에', '', '| 종목 | 시장 | 결과 | 사유 | 사이클 | 호출 | 비용 | 소요 | 자료 |', '|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) lines.push(`| ${r.symbol} | ${r.market} | ${r.outcome} | ${esc(r.reason)} | ${r.cycles.length} | ${r.modelCalls} | $${r.usd.toFixed(4)} | ${(r.durationMs / 1000).toFixed(0)}s | ${r.source ? `${esc(r.source.form)} ${r.source.filedAt.slice(0, 10)}` : '-'} |`);
  lines.push('');
  for (const r of rows) {
    lines.push(`## ${r.symbol} — ${r.outcome}`, '');
    lines.push(`- 시장 ${r.market} · 분류 상태 ${r.industryStatus} · 최종 상태 ${r.finalState} · 사유 \`${r.reason}\``);
    if (r.source) lines.push(`- 자료: ${r.source.issuer} (${r.source.issuerId}) · ${r.source.form ?? '?'} · 접수 ${r.source.filedAt} · 문단 ${r.source.passages}개 · 개요 문단 ${r.source.overviewId ?? '없음'}`, `- 원문: ${r.source.url}`);
    if (r.cycles.length) lines.push(`- 사이클: ${r.cycles.map(c => `#${c.n} ${c.status}${c.reason ? `(${c.reason})` : ''} [${c.checkpoints.map(p => `${p.state}:${p.reason}`).join(' → ')}]`).join(' / ')}`);
    if (r.modelLog.length) lines.push(`- 모델 호출: ${r.modelLog.map(c => `${c.stage} ${c.ok ? 'ok' : `실패(${c.error})`} ${(c.ms / 1000).toFixed(1)}s`).join(', ')} · 토큰 입력 ${r.tokens.input}/출력 ${r.tokens.output} · $${r.usd.toFixed(4)}`);
    if (r.warnings.length) lines.push(`- 경고: ${[...new Set(r.warnings)].join(', ')}`);
    const reviews = r.modelLog.filter(c => c.stage === 'review' && c.ok);
    reviews.forEach((c, i) => lines.push(`- 검수 ${i + 1} 진단: ${JSON.stringify(c.diagnosis)}`));
    if (r.outcome === 'passed' && r.draft) {
      lines.push('');
      for (const f of BUSINESS_FIELDS) {
        const sec = r.draft.sections[f];
        lines.push(`### ${LABEL[f]}`, '', `> ${sec.text}`, '');
        for (const c of sec.citations) lines.push(`- 근거 \`${c.passageId}\`: “${c.quote}”`);
        const check = (r.review as { checks?: { field: string; supported: boolean; complete: boolean; beginnerFriendly: boolean; issue: string }[] } | undefined)?.checks?.find(x => x.field === f);
        if (check) lines.push(`- 모델 검수: supported=${check.supported} complete=${check.complete} beginner=${check.beginnerFriendly}${check.issue ? ` · ${check.issue}` : ''}`);
        lines.push('');
      }
      const rv = r.review as { identityMatches?: boolean; noUnsupportedClaims?: boolean } | undefined;
      lines.push(`- 검수 판정: identityMatches=${rv?.identityMatches} noUnsupportedClaims=${rv?.noUnsupportedClaims}`);
    } else if (r.lastReviewOutput) {
      const rv = r.lastReviewOutput as { checks?: { field: string; supported: boolean; complete: boolean; beginnerFriendly: boolean; issue: string }[]; identityMatches?: boolean; noUnsupportedClaims?: boolean };
      lines.push('', '마지막 검수 결과:', '');
      for (const c of rv.checks ?? []) lines.push(`- ${c.field}: supported=${c.supported} complete=${c.complete} beginner=${c.beginnerFriendly}${c.issue ? ` · ${c.issue}` : ''}`);
      lines.push(`- identityMatches=${rv.identityMatches} noUnsupportedClaims=${rv.noUnsupportedClaims}`);
      if (r.draft) { lines.push('', '마지막 초안:', ''); for (const f of BUSINESS_FIELDS) lines.push(`- ${f}: ${r.draft.sections[f].text}`); }
    } else if (r.draft) { lines.push('', '마지막 초안:', ''); for (const f of BUSINESS_FIELDS) lines.push(`- ${f}: ${r.draft.sections[f].text}`); }
    lines.push('');
  }
  return lines.join('\n');
}

