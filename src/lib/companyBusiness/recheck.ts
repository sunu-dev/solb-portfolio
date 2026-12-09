/** Daily freshness recheck for published explanations. No model calls and no document downloads:
 * one SEC submissions request per company confirms the stored report is still the latest annual filing.
 * TODO(KR): Korean (DART) jobs are not listed by list_company_business_rechecks yet; they expire after 14 days
 * without a check until a DART recheck is added. */
export interface RecheckTarget { symbol: string; issuerId: string; documentId: string; checkedAt: string }
export type RecheckOutcome = 'current' | 'newer_annual_report' | 'issuer_mapping_changed';
export interface RecheckPort {
  list(limit: number): Promise<RecheckTarget[]>;
  /** Returns the database result: confirmed | withdrawn | not_published | leased | changed | missing. */
  record(target: RecheckTarget, outcome: RecheckOutcome, latestDocumentId?: string): Promise<string>;
}
export interface RecheckSummary {
  listed: number; confirmed: number; withdrawn: number; skipped: number; failed: number; stoppedEarly: boolean;
  withdrawals: { symbol: string; reason: RecheckOutcome }[];
}
const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;
export async function runBusinessRecheck(input: {
  port: RecheckPort;
  /** Latest annual filing accession for the issuer; throws 'issuer_mapping_changed' when the ticker left that issuer. */
  latestAnnual(symbol: string, issuerId: string): Promise<{ accession: string }>;
  limit?: number; deadlineMs?: number; clock?: () => number;
}): Promise<RecheckSummary> {
  const clock = input.clock ?? Date.now, started = clock(), deadline = input.deadlineMs ?? 200_000;
  const targets = await input.port.list(input.limit ?? 100);
  const summary: RecheckSummary = { listed: targets.length, confirmed: 0, withdrawn: 0, skipped: 0, failed: 0, stoppedEarly: false, withdrawals: [] };
  for (const target of targets) {
    if (clock() - started > deadline) { summary.stoppedEarly = true; break; }
    if (!ACCESSION.test(target.documentId ?? '') || !/^\d{10}$/.test(target.issuerId ?? '')) { summary.skipped++; continue; }
    let outcome: RecheckOutcome, latest: string | undefined;
    try {
      latest = (await input.latestAnnual(target.symbol, target.issuerId)).accession;
      outcome = latest === target.documentId ? 'current' : 'newer_annual_report';
    } catch (error) {
      // A ticker that no longer belongs to this issuer could describe the wrong company: withdraw.
      // Network and format failures write nothing; the check time stays old and reads expire on their own after 14 days.
      if (error instanceof Error && error.message === 'issuer_mapping_changed') { outcome = 'issuer_mapping_changed'; latest = undefined; }
      else { summary.failed++; continue; }
    }
    try {
      const result = await input.port.record(target, outcome, latest);
      if (result === 'confirmed') summary.confirmed++;
      else if (result === 'withdrawn') { summary.withdrawn++; summary.withdrawals.push({ symbol: target.symbol, reason: outcome }); }
      else summary.skipped++;
    } catch { summary.failed++; }
  }
  return summary;
}
