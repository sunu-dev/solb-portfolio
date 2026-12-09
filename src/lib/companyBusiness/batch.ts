/**
 * CLI batch for company explanations under the 2026-12-09 AI-review policy (driver: scripts/company-business-batch.cjs).
 *
 *   collect  → <dir>/<batch>/evidence/<SYMBOL>.json  (official source passages + the engine's own draft prompt)
 *              drafts are then written by a Claude Code drafting agent to <dir>/<batch>/drafts/<SYMBOL>.json
 *   packets  → <dir>/<batch>/packets/<SYMBOL>.json  (the engine's own review prompt for a valid draft)
 *              a separate reviewing agent writes <dir>/<batch>/reviews/<SYMBOL>.json
 *              and <dir>/<batch>/agents.json records { "drafter": "...", "reviewer": "..." } (must differ)
 *   validate → validateDraft + validateReview with exact hash binding → pass/fail per company in progress.json
 *   publish  → only for passed companies, only with COMPANY_BUSINESS_PUBLISH_CONFIRM=yes: re-confirm the latest annual
 *              filing with SEC, then call publish_company_business_ai (the database recomputes both fingerprints).
 *
 * progress.json makes every mode resumable: published companies are never touched again, failures are kept with the
 * exact input fingerprint so unchanged files are not re-evaluated, and progress is saved after each company.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUSINESS_SYSTEM, businessDisplayName, businessPrompt, businessSchemas } from './model';
import { evidenceHash, hash, validateDraft, validateReview } from './validation';
import { businessMarket } from './market';
import { AI_REVIEW_POLICY_DATE, BUSINESS_POLICY, type BusinessAiReviewRecord, type BusinessDraft, type BusinessEvidence, type BusinessReview } from './types';

export const BATCH_SIZE = 25;
export const PUBLISH_CONFIRM_ENV = 'COMPANY_BUSINESS_PUBLISH_CONFIRM';
export type BatchStage = 'collected' | 'collect_failed' | 'passed' | 'failed' | 'published' | 'publish_failed';
export interface CompanyProgress {
  batch: string; stage: BatchStage; at: string; reasons?: string[];
  inputHash?: string; evidenceHash?: string; draftHash?: string; approvedAt?: string;
}
export interface BatchManifest { policy: 'company-business-batch-v1'; createdAt: string; batchSize: number; batches: { id: string; symbols: string[] }[] }
export interface BatchProgress { updatedAt: string; companies: Record<string, CompanyProgress> }
export type JobListName = 'priority-us' | 'requeued-us';
export interface BatchDeps {
  dir: string; env: Record<string, string | undefined>; now(): string; log(line: string): void;
  /** Read-only list of queued jobs (production read via the Supabase CLI in the driver). */
  jobList?(name: JobListName): Promise<{ symbol: string; state: string }[]>;
  collect?(symbol: string): Promise<BusinessEvidence>;
  latestAnnual?(symbol: string, issuerId: string): Promise<{ accession: string }>;
  publish?(symbol: string, snapshot: { evidence: BusinessEvidence; draft: BusinessDraft; review: BusinessReview }, record: BusinessAiReviewRecord): Promise<{ approvedAt: string }>;
}
const SYMBOL = /^[A-Z0-9^.=-]{1,32}$/, AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9 _.:@/+-]{2,119}$/;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);

function readJson<T>(file: string): T | null { try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return null; } }
function writeJson(file: string, value: unknown) { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(value, null, 2)); renameSync(tmp, file); }
const paths = (dir: string, batch: string, symbol: string) => ({
  evidence: join(dir, batch, 'evidence', `${symbol}.json`), draft: join(dir, batch, 'drafts', `${symbol}.json`),
  packet: join(dir, batch, 'packets', `${symbol}.json`), review: join(dir, batch, 'reviews', `${symbol}.json`), agents: join(dir, batch, 'agents.json'),
});
function loadState(dir: string, now: string) {
  const manifest = readJson<BatchManifest>(join(dir, 'manifest.json')) ?? { policy: 'company-business-batch-v1', createdAt: now, batchSize: BATCH_SIZE, batches: [] };
  const progress = readJson<BatchProgress>(join(dir, 'progress.json')) ?? { updatedAt: now, companies: {} };
  return { manifest, progress };
}
function saveProgress(dir: string, progress: BatchProgress, now: string) { progress.updatedAt = now; writeJson(join(dir, 'progress.json'), progress); }
function set(progress: BatchProgress, symbol: string, entry: Omit<CompanyProgress, 'at'>, now: string) { progress.companies[symbol] = { ...entry, at: now }; }

/** Adds new symbols to batches of 25, filling the last open batch first. Existing assignments never move. */
export function assignBatches(manifest: BatchManifest, symbols: string[]): BatchManifest {
  const known = new Set(manifest.batches.flatMap(b => b.symbols));
  for (const symbol of symbols) {
    if (known.has(symbol)) continue;
    let last = manifest.batches.at(-1);
    if (!last || last.symbols.length >= manifest.batchSize) { last = { id: `b${String(manifest.batches.length + 1).padStart(3, '0')}`, symbols: [] }; manifest.batches.push(last); }
    last.symbols.push(symbol); known.add(symbol);
  }
  return manifest;
}

async function resolveTargets(target: string, deps: BatchDeps): Promise<string[]> {
  if (target === 'priority-us' || target === 'requeued-us') {
    const saved = join(deps.dir, `${target}.json`);
    let rows = readJson<{ symbol: string; state: string }[]>(saved);
    if (!rows) {
      if (!deps.jobList) throw new Error('job_list_unavailable');
      rows = await deps.jobList(target); writeJson(saved, rows);
    }
    const valid = rows.filter(r => typeof r?.symbol === 'string' && SYMBOL.test(r.symbol) && businessMarket(r.symbol) === 'US');
    // Already-published companies (including human editorial approvals) are left alone.
    const open = valid.filter(r => r.state !== 'published');
    deps.log(`${target}: ${rows.length} listed, ${valid.length} US, ${valid.length - open.length} already published`);
    return open.map(r => r.symbol);
  }
  const symbols = target.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  if (!symbols.length || symbols.some(s => !SYMBOL.test(s))) throw new Error('invalid_symbols');
  return symbols;
}

export async function collectBatch(target: string, deps: BatchDeps, options: { retry?: boolean } = {}) {
  if (!deps.collect) throw new Error('collector_unavailable');
  mkdirSync(deps.dir, { recursive: true });
  const symbols = await resolveTargets(target, deps);
  const { manifest, progress } = loadState(deps.dir, deps.now());
  assignBatches(manifest, symbols); writeJson(join(deps.dir, 'manifest.json'), manifest);
  const counts = { collected: 0, failed: 0, skipped: 0 };
  for (const batch of manifest.batches) for (const symbol of batch.symbols) {
    if (!symbols.includes(symbol)) continue;
    const prior = progress.companies[symbol];
    if (prior && !(options.retry && prior.stage === 'collect_failed')) { counts.skipped++; continue; }
    if (businessMarket(symbol) !== 'US') { set(progress, symbol, { batch: batch.id, stage: 'collect_failed', reasons: ['kr_not_supported_in_batch'] }, deps.now()); counts.failed++; saveProgress(deps.dir, progress, deps.now()); continue; }
    try {
      const evidence = await deps.collect(symbol);
      if (evidence.identity.symbol !== symbol) throw new Error('business_evidence_rejected');
      const file = paths(deps.dir, batch.id, symbol).evidence; mkdirSync(join(deps.dir, batch.id, 'evidence'), { recursive: true });
      // The writing task is the engine's own draft prompt, so CLI drafts follow the same rules as the API path.
      writeJson(file, { symbol, displayName: businessDisplayName(symbol, evidence.identity.name),
        binding: { policy: BUSINESS_POLICY, symbol, evidenceHash: evidenceHash(evidence) },
        system: BUSINESS_SYSTEM, prompt: JSON.parse(businessPrompt(evidence)), outputSchema: businessSchemas.draft,
        output: `${batch.id}/drafts/${symbol}.json`, evidence });
      set(progress, symbol, { batch: batch.id, stage: 'collected', evidenceHash: evidenceHash(evidence) }, deps.now()); counts.collected++;
    } catch (error) { set(progress, symbol, { batch: batch.id, stage: 'collect_failed', reasons: [message(error)] }, deps.now()); counts.failed++; }
    saveProgress(deps.dir, progress, deps.now());
  }
  deps.log(JSON.stringify({ mode: 'collect', batches: manifest.batches.length, ...counts }));
  return counts;
}

type Inputs = { evidence: BusinessEvidence; draft: unknown; review: unknown; agents: { drafter?: unknown; reviewer?: unknown } | null; inputHash: string };
function readInputs(dir: string, batch: string, symbol: string, needReview: boolean): Inputs | null {
  const p = paths(dir, batch, symbol);
  if (!existsSync(p.evidence) || !existsSync(p.draft) || needReview && !existsSync(p.review)) return null;
  const raw = [p.evidence, p.draft, p.review, p.agents].map(file => existsSync(file) ? readFileSync(file, 'utf8') : '');
  const parse = (text: string) => { try { return JSON.parse(text) as unknown; } catch { return undefined; } };
  const evidence = (parse(raw[0]) as { evidence?: BusinessEvidence } | undefined)?.evidence;
  if (!evidence) return null;
  return { evidence, draft: parse(raw[1]), review: parse(raw[2]), agents: (parse(raw[3]) as Inputs['agents']) ?? null,
    inputHash: createHash('sha256').update(JSON.stringify(raw)).digest('hex') };
}
/** Engine validators plus the independence rule. Returns reasons; empty means the company may be published. */
type Checked = { reasons: string[]; draft?: BusinessDraft; review?: BusinessReview; drafter?: string; reviewer?: string };
export function checkCompany(input: Inputs, symbol: string, now: string): Checked {
  const reasons: string[] = [];
  if (input.evidence.identity?.symbol !== symbol) return { reasons: ['evidence_symbol_mismatch'] };
  const draft = validateDraft(input.draft, input.evidence, now);
  if (!draft.draft) return { reasons: draft.reasons.length ? draft.reasons : ['draft_invalid'] };
  const review = validateReview(input.review, draft.draft, input.evidence);
  if (!review.review) return { reasons: review.reasons };
  const drafter = input.agents?.drafter, reviewer = input.agents?.reviewer;
  if (typeof drafter !== 'string' || typeof reviewer !== 'string' || !AGENT_ID.test(drafter) || !AGENT_ID.test(reviewer)) reasons.push('agents_unrecorded');
  else if (drafter.toLowerCase() === reviewer.toLowerCase()) reasons.push('reviewer_not_independent');
  return reasons.length ? { reasons } : { reasons, draft: draft.draft, review: review.review, drafter: String(drafter), reviewer: String(reviewer) };
}

export function writePackets(deps: BatchDeps) {
  const { manifest, progress } = loadState(deps.dir, deps.now());
  const counts = { written: 0, invalidDraft: 0, waiting: 0 };
  for (const batch of manifest.batches) {
    const report: Record<string, { ok: boolean; reasons: string[] }> = {};
    for (const symbol of batch.symbols) {
      if (progress.companies[symbol]?.stage === 'published') continue;
      const input = readInputs(deps.dir, batch.id, symbol, false);
      if (!input) { counts.waiting++; continue; }
      const checked = validateDraft(input.draft, input.evidence, deps.now());
      if (!checked.draft) { report[symbol] = { ok: false, reasons: checked.reasons }; counts.invalidDraft++; continue; }
      mkdirSync(join(deps.dir, batch.id, 'packets'), { recursive: true });
      // The reviewing agent gets the engine's own review prompt and schema; its JSON is judged by validateReview.
      writeJson(paths(deps.dir, batch.id, symbol).packet, { system: BUSINESS_SYSTEM, ...JSON.parse(businessPrompt(input.evidence, checked.draft)),
        outputSchema: businessSchemas.review, output: `${batch.id}/reviews/${symbol}.json` });
      report[symbol] = { ok: true, reasons: [] }; counts.written++;
    }
    if (Object.keys(report).length) writeJson(join(deps.dir, batch.id, 'draft-check.json'), report);
  }
  deps.log(JSON.stringify({ mode: 'packets', ...counts }));
  return counts;
}

export function validateBatch(deps: BatchDeps) {
  const { manifest, progress } = loadState(deps.dir, deps.now());
  const counts = { passed: 0, failed: 0, unchanged: 0, waiting: 0 };
  for (const batch of manifest.batches) for (const symbol of batch.symbols) {
    const prior = progress.companies[symbol];
    if (!prior || prior.stage === 'collect_failed' || prior.stage === 'published') continue;
    const input = readInputs(deps.dir, batch.id, symbol, true);
    if (!input) { counts.waiting++; continue; }
    if ((prior.stage === 'passed' || prior.stage === 'failed') && prior.inputHash === input.inputHash) { counts.unchanged++; continue; }
    const result = checkCompany(input, symbol, deps.now());
    if (result.draft && result.review) {
      set(progress, symbol, { batch: batch.id, stage: 'passed', inputHash: input.inputHash, evidenceHash: evidenceHash(input.evidence), draftHash: hash(result.draft) }, deps.now()); counts.passed++;
    } else { set(progress, symbol, { batch: batch.id, stage: 'failed', inputHash: input.inputHash, reasons: result.reasons }, deps.now()); counts.failed++; }
    saveProgress(deps.dir, progress, deps.now());
  }
  deps.log(JSON.stringify({ mode: 'validate', ...counts }));
  return counts;
}

export async function publishBatch(deps: BatchDeps, options: { retry?: boolean; limit?: number } = {}) {
  // Refuse before reading anything or opening a connection.
  if (deps.env[PUBLISH_CONFIRM_ENV] !== 'yes') throw new Error(`publish_confirmation_required: set ${PUBLISH_CONFIRM_ENV}=yes`);
  if (!deps.publish || !deps.latestAnnual) throw new Error('publisher_unavailable');
  const { manifest, progress } = loadState(deps.dir, deps.now());
  const counts = { published: 0, failed: 0, revalidate: 0 };
  const limit = options.limit ?? Infinity;
  companies: for (const batch of manifest.batches) for (const symbol of batch.symbols) {
    if (counts.published + counts.failed >= limit) break companies;
    const prior = progress.companies[symbol];
    if (!prior || !(prior.stage === 'passed' || options.retry && prior.stage === 'publish_failed')) continue;
    const input = readInputs(deps.dir, batch.id, symbol, true);
    // Files changed after validation are never published without validating them again.
    if (!input || input.inputHash !== prior.inputHash) { counts.revalidate++; continue; }
    const fail = (reasons: string[]) => { set(progress, symbol, { ...prior, batch: batch.id, stage: 'publish_failed', reasons }, deps.now()); counts.failed++; saveProgress(deps.dir, progress, deps.now()); };
    let accession: string;
    try { accession = (await deps.latestAnnual(symbol, input.evidence.identity.issuerId)).accession; }
    catch (error) { fail(['source_recheck_failed', message(error)]); continue; }
    if (accession !== input.evidence.documentId) { fail(['newer_annual_report']); continue; }
    const now = deps.now(), evidence: BusinessEvidence = { ...input.evidence, sourceCheckedAt: now };
    const result = checkCompany({ ...input, evidence }, symbol, now);
    if (!result.draft || !result.review || !result.drafter || !result.reviewer) { fail(result.reasons); continue; }
    const record: BusinessAiReviewRecord = { kind: 'ai-review', symbol, evidenceHash: evidenceHash(evidence), draftHash: hash(result.draft),
      drafter: result.drafter, reviewer: result.reviewer, policyDate: AI_REVIEW_POLICY_DATE, engineChecks: { draft: true, review: true } };
    try {
      const { approvedAt } = await deps.publish(symbol, { evidence, draft: result.draft, review: result.review }, record);
      set(progress, symbol, { batch: batch.id, stage: 'published', inputHash: input.inputHash, evidenceHash: record.evidenceHash, draftHash: record.draftHash, approvedAt }, deps.now());
      counts.published++; saveProgress(deps.dir, progress, deps.now());
    } catch (error) { fail([message(error)]); }
  }
  deps.log(JSON.stringify({ mode: 'publish', ...counts }));
  return counts;
}

export function batchStatus(deps: BatchDeps) {
  const { manifest, progress } = loadState(deps.dir, deps.now());
  const stages: Record<string, number> = {};
  for (const batch of manifest.batches) for (const symbol of batch.symbols) {
    const stage = progress.companies[symbol]?.stage ?? 'pending'; stages[stage] = (stages[stage] ?? 0) + 1;
  }
  const summary = { batches: manifest.batches.length, companies: manifest.batches.reduce((n, b) => n + b.symbols.length, 0), stages };
  deps.log(JSON.stringify({ mode: 'status', ...summary }));
  return summary;
}
