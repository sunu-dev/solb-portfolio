import { getServiceClient, requireServiceClient } from '../supabaseServer';
import { getStoredIndustry } from '../storedIndustry';
import type { BusinessPort, BusinessSnapshot, BusinessPublicProfile, BusinessAiReviewRecord, BusinessApprovalKind } from './types';
import type { RecheckPort, RecheckProvider, RecheckTarget } from './recheck';
import { evidenceHash, hash, publicProjection } from './validation';
export function createBusinessPort(market: 'US' | 'KR' | 'all', symbol?: string): BusinessPort {
  const db = requireServiceClient();
  return {
    async claim(owner) {
      const { data, error } = await db.rpc('claim_company_business', { p_owner: owner, p_market: market, p_symbol: symbol ?? null });
      if (error) throw new Error('business_queue_unavailable'); return data ?? null;
    },
    async checkpoint(job, snapshot, state, reason) {
      const { data, error } = await db.rpc('checkpoint_company_business', { p_symbol: job.symbol, p_owner: job.owner, p_fence: job.fence, p_snapshot: snapshot,
        p_state: state, p_reason: reason, p_evidence_hash: snapshot.evidence ? evidenceHash(snapshot.evidence) : null, p_draft_hash: snapshot.draft ? hash(snapshot.draft) : null });
      if (error) throw new Error('business_checkpoint_unavailable'); return data === true;
    },
  };
}
/** Database refusals are our own fixed messages ('ai review binding mismatch', …); anything else is reported generically. */
const refusal = (message: unknown) => typeof message === 'string' && /^[a-z][a-z ]{2,60}$/.test(message) ? message.replaceAll(' ', '_') : 'unavailable';
/** CLI batch publication under the 2026-12-09 AI-review policy. The database recomputes both fingerprints and refuses on mismatch. */
export async function publishBusinessWithAiReview(symbol: string, snapshot: BusinessSnapshot, record: BusinessAiReviewRecord): Promise<{ approvedAt: string }> {
  const { data, error } = await requireServiceClient().rpc('publish_company_business_ai', {
    p_symbol: symbol, p_snapshot: { evidence: snapshot.evidence, draft: snapshot.draft, review: snapshot.review }, p_review_record: record });
  if (error) throw new Error('business_publish_' + refusal(error.message));
  const result = data as { symbol?: string; draftHash?: string; approvedAt?: string } | null;
  if (result?.symbol !== symbol || result.draftHash !== record.draftHash || typeof result.approvedAt !== 'string') throw new Error('business_publish_unconfirmed');
  return { approvedAt: result.approvedAt };
}
/** Daily recheck access through service-role RPCs only; the private tables stay closed to every API role.
 * Korean (DART) jobs are listed by list_company_business_dart_rechecks (migration 20261212000100). */
export function createBusinessRecheckPort(provider: RecheckProvider = 'sec'): RecheckPort {
  const db = requireServiceClient();
  return {
    async list(limit) {
      const { data, error } = await db.rpc(provider === 'dart' ? 'list_company_business_dart_rechecks' : 'list_company_business_rechecks', { p_limit: limit });
      if (error || !Array.isArray(data)) throw new Error('business_recheck_unavailable');
      return data as RecheckTarget[];
    },
    async record(target, outcome, latestDocumentId) {
      const { data, error } = await db.rpc('record_company_business_recheck', { p_symbol: target.symbol, p_document_id: target.documentId,
        p_outcome: outcome, p_latest_document_id: latestDocumentId ?? null });
      if (error || typeof data !== 'string') throw new Error('business_recheck_record_failed');
      return data;
    },
  };
}
const APPROVAL_KINDS: readonly (BusinessApprovalKind | undefined)[] = ['editorial', 'ai-review'];
type BusinessRow = { withheld?: boolean; snapshot?: unknown; approval?: { kind?: string; draftHash?: string; evidenceHash?: string } } | null;
const BUSINESS_READ_BUDGET_MS = 3000, BUSINESS_READ_HEDGE_MS = 350;
/** 읽기 전용 호출 하나가 몇 초씩 멈추는 일이 있다(2026-11-11 실측: 60회 중 1회 2.7초, 중앙값 0.1초).
 * 멈춘 호출이 시간 초과되기를 기다리지 않고, 0.35초 안에 답이 없으면 같은 읽기를 하나 더 보내 먼저 온 성공을 쓴다.
 * 빠르게 실패한 경우에도 한 번은 다시 읽는다. 전체 한도는 이전과 같은 3초이고, 둘 다 실패하면 null이다. */
function readBusinessRow(db: NonNullable<ReturnType<typeof getServiceClient>>, symbol: string): Promise<{ data: BusinessRow } | null> {
  const started = Date.now();
  const read = () => db.rpc('read_company_business', { p_symbol: symbol }).abortSignal(AbortSignal.timeout(Math.max(1, BUSINESS_READ_BUDGET_MS - (Date.now() - started))))
    .then(result => result.error ? null : { data: result.data as BusinessRow }, () => null);
  return new Promise(resolve => {
    let attempts = 0, failures = 0, settled = false;
    const start = () => {
      attempts++;
      void read().then(value => {
        if (settled) return;
        if (value) { settled = true; clearTimeout(hedge); resolve(value); return; }
        failures++;
        if (attempts < 2 && Date.now() - started < BUSINESS_READ_BUDGET_MS) { clearTimeout(hedge); start(); }
        else if (failures === attempts) { settled = true; clearTimeout(hedge); resolve(null); }
      });
    };
    const hedge = setTimeout(() => { if (!settled && attempts < 2) start(); }, BUSINESS_READ_HEDGE_MS);
    start();
  });
}
export type PublishedBusiness = { status: 'published'; profile: BusinessPublicProfile } | { status: 'withheld' | 'none' | 'unavailable' };
export async function readPublishedBusiness(symbol: string, now = new Date().toISOString()): Promise<PublishedBusiness> {
  const resolved = getStoredIndustry(symbol);
  if (['etp', 'instrument', 'shell', 'conflict'].includes(resolved.status)) return { status: 'none' };
  const db = getServiceClient(); if (!db) return { status: 'unavailable' };
  try {
    // Bound the database reads independently of connection and cold-start time on the client.
    // A failure still hides any previously withdrawn story.
    const row = await readBusinessRow(db, resolved.symbol);
    if (!row) return { status: 'unavailable' };
    const data = row.data;
    if (!data) return { status: 'none' };
    if (data.withheld === true) return { status: 'withheld' };
    const snapshot = data.snapshot as BusinessSnapshot;
    if (!snapshot?.evidence || !snapshot.draft || !snapshot.review || snapshot.evidence.identity.symbol !== resolved.symbol
      || !APPROVAL_KINDS.includes(data.approval?.kind as BusinessApprovalKind) || data.approval?.draftHash !== hash(snapshot.draft)
      || data.approval?.evidenceHash !== evidenceHash(snapshot.evidence)) return { status: 'withheld' };
    return { status: 'published', profile: publicProjection(snapshot.evidence, snapshot.draft, snapshot.review, now) };
  } catch { return { status: 'unavailable' }; }
}
