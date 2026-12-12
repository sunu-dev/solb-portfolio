import { runBusinessRecheck, type RecheckPort, type RecheckProvider, type RecheckSummary } from './recheck';

/** Result per source in the daily recheck cron response. */
export type ProviderRecheckResult = RecheckSummary | { skipped: 'dart_not_configured' } | { error: string };
export interface RecheckCronDeps {
  env?: Record<string, string | undefined>;
  port(provider: RecheckProvider): RecheckPort;
  sec(symbol: string, issuerId: string): Promise<{ accession: string }>;
  dart(symbol: string, issuerId: string, key: string): Promise<{ accession: string }>;
  log?: Pick<Console, 'warn' | 'error'>;
  limit?: number; deadlineMs?: number; clock?: () => number;
}

/** DART_API_KEY first, then OPENDART_API_KEY — the same order as the collector (worker.ts). The value is never logged. */
export function dartRecheckKey(env: Record<string, string | undefined> = process.env): string | null {
  const key = env.DART_API_KEY || env.OPENDART_API_KEY || '';
  return /^[a-f0-9]{40}$/i.test(key) ? key : null;
}

async function runProvider(provider: RecheckProvider, dartKey: string | null, deps: RecheckCronDeps): Promise<ProviderRecheckResult> {
  const log = deps.log ?? console;
  if (provider === 'dart' && !dartKey) {
    // No check time is refreshed, so Korean explanations are withheld 14 days after their last confirmed check — never falsely kept fresh.
    log.warn('[company-business-recheck] OpenDART key (DART_API_KEY/OPENDART_API_KEY) missing or malformed — skipping Korean rechecks; '
      + 'Korean explanations are withheld 14 days after their last confirmed check.');
    return { skipped: 'dart_not_configured' };
  }
  try {
    return await runBusinessRecheck({ provider, port: deps.port(provider), limit: deps.limit ?? 100, deadlineMs: deps.deadlineMs ?? 180_000, clock: deps.clock,
      latestAnnual: provider === 'sec' ? deps.sec : (symbol, issuerId) => deps.dart(symbol, issuerId, dartKey!) });
  } catch (error) {
    // Listing failed (e.g. the DART listing function is not deployed yet). Nothing was written.
    const code = error instanceof Error && /^[a-z_]{3,60}$/.test(error.message) ? error.message : 'recheck_failed';
    log.error(`[company-business-recheck] ${provider} recheck could not start: ${code}`);
    return { error: code };
  }
}

/** US (SEC) and Korean (OpenDART) rechecks run concurrently: different hosts, each keeps its own 1.1 s spacing and time budget. */
export async function runDailyBusinessRecheck(deps: RecheckCronDeps): Promise<{ status: 200 | 503; body: { us: ProviderRecheckResult; kr: ProviderRecheckResult } }> {
  const dartKey = dartRecheckKey(deps.env ?? process.env);
  const [us, kr] = await Promise.all([runProvider('sec', dartKey, deps), runProvider('dart', dartKey, deps)]);
  const summaries = [us, kr].filter((r): r is RecheckSummary => 'listed' in r);
  const failed = summaries.reduce((n, r) => n + r.failed, 0), done = summaries.reduce((n, r) => n + r.confirmed + r.withdrawn, 0);
  // 503 when a source could not be listed at all, or when every attempted check failed. A missing DART key alone is not an outage.
  const unhealthy = [us, kr].some(r => 'error' in r) || (failed > 0 && done === 0);
  return { status: unhealthy ? 503 : 200, body: { us, kr } };
}
