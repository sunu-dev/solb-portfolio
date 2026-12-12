/** Daily freshness recheck for published explanations. No model calls and no document downloads:
 * one source request per company (SEC submissions JSON, or OpenDART list.json for Korean issuers) confirms
 * the stored report is still the latest annual filing. */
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
export type RecheckProvider = 'sec' | 'dart';
/** Document and issuer id formats per source: SEC accession + 10-digit CIK, DART 14-digit 접수번호 + 8-digit 고유번호. */
const FORMATS: Record<RecheckProvider, { document: RegExp; issuer: RegExp }> = {
  sec: { document: /^\d{10}-\d{2}-\d{6}$/, issuer: /^\d{10}$/ },
  dart: { document: /^\d{14}$/, issuer: /^\d{8}$/ },
};
export async function runBusinessRecheck(input: {
  port: RecheckPort;
  /** Which source the listed targets come from (default 'sec'). */
  provider?: RecheckProvider;
  /** Latest annual filing id (SEC accession or DART 접수번호) for the issuer; throws 'issuer_mapping_changed' when the ticker left that issuer. */
  latestAnnual(symbol: string, issuerId: string): Promise<{ accession: string }>;
  limit?: number; deadlineMs?: number; clock?: () => number;
}): Promise<RecheckSummary> {
  const clock = input.clock ?? Date.now, started = clock(), deadline = input.deadlineMs ?? 200_000;
  const targets = await input.port.list(input.limit ?? 100);
  const format = FORMATS[input.provider ?? 'sec'];
  const summary: RecheckSummary = { listed: targets.length, confirmed: 0, withdrawn: 0, skipped: 0, failed: 0, stoppedEarly: false, withdrawals: [] };
  for (const target of targets) {
    if (clock() - started > deadline) { summary.stoppedEarly = true; break; }
    if (!format.document.test(target.documentId ?? '') || !format.issuer.test(target.issuerId ?? '')) { summary.skipped++; continue; }
    let outcome: RecheckOutcome, latest: string | undefined;
    try {
      latest = (await input.latestAnnual(target.symbol, target.issuerId)).accession;
      if (!format.document.test(latest)) { summary.failed++; continue; }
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
