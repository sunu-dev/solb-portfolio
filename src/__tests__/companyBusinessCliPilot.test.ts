/**
 * CLI-drafted company explanations, checked by the engine's own rules. No production writes.
 *
 *   COMPANY_BUSINESS_CLI=collect COMPANY_BUSINESS_CLI_DIR=<dir> COMPANY_BUSINESS_CLI_SYMBOLS=A,B npx vitest run src/__tests__/companyBusinessCliPilot.test.ts
 *     → <dir>/evidence/<SYMBOL>.json (identity, passages, display name, writing rules)
 *   (drafts are written by Claude Code subagents to <dir>/drafts-<variant>/<SYMBOL>.json)
 *   COMPANY_BUSINESS_CLI=check COMPANY_BUSINESS_CLI_DIR=<dir> COMPANY_BUSINESS_CLI_VARIANT=sonnet npx vitest run …
 *     → validateDraft + the production Haiku review (in-memory budget) → <dir>/check-<variant>.json
 */
import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectSecBusiness, secDirectory } from '@/lib/companyBusiness/sources';
import { businessDisplayName, businessPrompt } from '@/lib/companyBusiness/model';
import { createClaudeBusinessModel } from '@/lib/companyBusiness/claudeModel';
import { evidenceHash, validateDraft, validateReview } from '@/lib/companyBusiness/validation';
import { BUSINESS_POLICY, type BusinessEvidence } from '@/lib/companyBusiness/types';
import type { BudgetPort } from '@/lib/marketCause/budgetedAttempt';

const env = process.env, MODE = env.COMPANY_BUSINESS_CLI, DIR = env.COMPANY_BUSINESS_CLI_DIR ?? '';

it.skipIf(!MODE)('CLI pilot: collect evidence or check CLI drafts', async () => {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const match = line.match(/^(ANTHROPIC_API_KEY)=(.*)$/);
    if (match) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
  }
  const now = () => new Date().toISOString();
  if (MODE === 'collect') {
    const symbols = (env.COMPANY_BUSINESS_CLI_SYMBOLS ?? '').split(',').map(s => s.trim()).filter(Boolean);
    mkdirSync(join(DIR, 'evidence'), { recursive: true });
    const directory = await secDirectory();
    const failures: Record<string, string> = {};
    for (const symbol of symbols) {
      try {
        const evidence = await collectSecBusiness(symbol, directory);
        // The writing task is the engine's own draft prompt, so CLI drafts follow the same rules as the API path.
        writeFileSync(join(DIR, 'evidence', `${symbol}.json`), JSON.stringify({
          symbol, displayName: businessDisplayName(symbol, evidence.identity.name),
          binding: { policy: BUSINESS_POLICY, symbol, evidenceHash: evidenceHash(evidence) },
          prompt: JSON.parse(businessPrompt(evidence)), evidence,
        }, null, 2));
      } catch (error) { failures[symbol] = error instanceof Error ? error.message : String(error); }
    }
    writeFileSync(join(DIR, 'collect-failures.json'), JSON.stringify(failures, null, 2));
    return;
  }
  const variant = env.COMPANY_BUSINESS_CLI_VARIANT ?? 'cli';
  const draftsDir = join(DIR, `drafts-${variant}`);
  expect(existsSync(draftsDir)).toBe(true);
  if (MODE === 'packets' || MODE === 'reviews') {
    // CLI review: a separate agent reviews with the engine's own review prompt; the engine's validators decide.
    const packetsDir = join(DIR, `review-packets-${variant}`), reviewsDir = join(DIR, `reviews-${variant}`);
    mkdirSync(packetsDir, { recursive: true }); mkdirSync(reviewsDir, { recursive: true });
    const results: Record<string, unknown> = {};
    for (const file of readdirSync(draftsDir).filter(name => name.endsWith('.json'))) {
      const symbol = file.replace(/\.json$/, '');
      const { evidence } = JSON.parse(readFileSync(join(DIR, 'evidence', `${symbol}.json`), 'utf8')) as { evidence: BusinessEvidence };
      const checked = validateDraft(JSON.parse(readFileSync(join(draftsDir, file), 'utf8')), evidence, now());
      if (!checked.draft) { results[symbol] = { stage: 'draft', ok: false, reasons: checked.reasons }; continue; }
      if (MODE === 'packets') { writeFileSync(join(packetsDir, file), JSON.stringify(JSON.parse(businessPrompt(evidence, checked.draft)), null, 2)); continue; }
      const reviewFile = join(reviewsDir, file);
      if (!existsSync(reviewFile)) { results[symbol] = { stage: 'review', ok: false, reasons: ['review_missing'] }; continue; }
      let review: unknown; try { review = JSON.parse(readFileSync(reviewFile, 'utf8')); } catch { results[symbol] = { stage: 'review', ok: false, reasons: ['review_parse'] }; continue; }
      const verdict = validateReview(review, checked.draft, evidence);
      results[symbol] = { stage: 'review', ok: !!verdict.review, reasons: verdict.reasons, review, draft: checked.draft };
    }
    if (MODE === 'reviews') {
      const passed = Object.values(results).filter(r => (r as { ok: boolean }).ok).length;
      writeFileSync(join(DIR, `cli-review-${variant}.json`), JSON.stringify({ variant, passed, total: Object.keys(results).length, results }, null, 2));
    }
    return;
  }
  let spent = 0;
  const reservations = new Map<string, number>();
  const budget: BudgetPort = {
    reserve: async (key, maxCost) => { if (reservations.has(key)) return { status: 'already_reserved' }; reservations.set(key, maxCost); return { status: 'reserved', token: randomUUID() }; },
    settle: async (_key, _token, actual) => { spent += actual; return true; },
  };
  const reviewer = createClaudeBusinessModel(process.env.ANTHROPIC_API_KEY ?? '', budget);
  const results: Record<string, unknown> = {};
  for (const file of readdirSync(draftsDir).filter(name => name.endsWith('.json'))) {
    const symbol = file.replace(/\.json$/, '');
    const { evidence } = JSON.parse(readFileSync(join(DIR, 'evidence', `${symbol}.json`), 'utf8')) as { evidence: BusinessEvidence };
    let draft: unknown;
    try { draft = JSON.parse(readFileSync(join(draftsDir, file), 'utf8')); } catch { results[symbol] = { stage: 'parse', ok: false }; continue; }
    const checked = validateDraft(draft, evidence, now());
    if (!checked.draft) { results[symbol] = { stage: 'draft', ok: false, reasons: checked.reasons, draft }; continue; }
    try {
      const review = await reviewer.review(`cli:${variant}:${symbol}:${randomUUID()}`, evidence, checked.draft);
      const verdict = validateReview(review, checked.draft, evidence);
      results[symbol] = { stage: 'review', ok: !!verdict.review, reasons: verdict.reasons, review, draft: checked.draft };
    } catch (error) { results[symbol] = { stage: 'review', ok: false, reasons: [error instanceof Error ? error.message : String(error)], draft: checked.draft }; }
  }
  const passed = Object.values(results).filter(r => (r as { ok: boolean }).ok).length;
  writeFileSync(join(DIR, `check-${variant}.json`), JSON.stringify({ variant, passed, total: Object.keys(results).length, reviewUsd: spent / 1e6, results }, null, 2));
}, 1_800_000);
