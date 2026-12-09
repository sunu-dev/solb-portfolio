import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { businessValidUntil, evidenceHash, evidenceReasons, hash, publicProjection, validateDraft } from '@/lib/companyBusiness/validation';
import { BUSINESS_FIELDS, BUSINESS_POLICY, type BusinessDraft, type BusinessEvidence, type BusinessReview } from '@/lib/companyBusiness/types';
import { runBusinessRecheck, type RecheckPort, type RecheckTarget } from '@/lib/companyBusiness/recheck';
import { checkSecAnnualFiling } from '@/lib/companyBusiness/sources';
import { assignBatches, collectBatch, publishBatch, validateBatch, PUBLISH_CONFIRM_ENV, type BatchDeps, type BatchManifest } from '@/lib/companyBusiness/batch';

const DAY = 86400000;
const now = '2026-12-09T00:00:00.000Z';
const at = (days: number) => new Date(Date.parse(now) + days * DAY).toISOString();
const passage = 'Our customers use our software services to manage their business operations. We earn revenue from subscriptions to these products and support services. Service delivery costs affect profitability.';
const second = 'We provide products and services to business customers through annual subscriptions and enterprise support contracts.';
function evidence(symbol = 'TEST', retrievedAt = now): BusinessEvidence {
  return { identity: { symbol, name: 'Test Corporation', provider: 'sec', market: 'US', issuerId: '0000000123', verifiedAt: retrievedAt, identityUrl: 'https://data.sec.gov/submissions/CIK0000000123.json' },
    documentId: '0000000123-26-000001', url: 'https://www.sec.gov/Archives/edgar/data/123/000000012326000001/report.htm', title: 'Test Corporation · 10-K',
    publishedAt: '2026-02-01T00:00:00Z', retrievedAt, bodyHash: hash('html'), passages: [{ id: 'p1', text: passage, hash: hash(passage) }, { id: 'p2', text: second, hash: hash(second) }] };
}
function draft(e: BusinessEvidence): BusinessDraft {
  const texts = {
    summary: '기업이 업무 정보를 관리하는 데 쓰는 소프트웨어와 지원 서비스를 제공하는 회사예요.',
    customers: '업무 정보를 관리해야 하는 기업이 고객이에요. 서비스를 이용해 조직의 업무를 운영해요.',
    revenue: '기업 고객이 소프트웨어를 쓰기 위해 내는 구독료와 지원 서비스 비용에서 매출을 얻어요.',
    watch: '구독 서비스 매출과 서비스를 제공하는 비용을 함께 살펴보세요. 매출 증가만으로 이익을 판단하지 않아요.',
  };
  return { policy: BUSINESS_POLICY, symbol: e.identity.symbol, evidenceHash: evidenceHash(e),
    sections: Object.fromEntries(BUSINESS_FIELDS.map(field => [field, { text: texts[field], citations: [{ passageId: 'p1', quote: passage }] }])) as BusinessDraft['sections'] };
}
function review(d: BusinessDraft, e: BusinessEvidence): BusinessReview {
  return { policy: BUSINESS_POLICY, draftHash: hash(d), evidenceHash: evidenceHash(e), identityMatches: true, noUnsupportedClaims: true,
    checks: BUSINESS_FIELDS.map(field => ({ field, supported: true, complete: true, beginnerFriendly: true, issue: '' })) };
}

describe('freshness: latest annual report, checked at least every 14 days, never past 550 days', () => {
  it('keeps an explanation 10 days after retrieval (the old rule hid it after 8) and hides it after 14', () => {
    expect(evidenceReasons(evidence('TEST', at(-10)), now)).toEqual([]);
    expect(evidenceReasons(evidence('TEST', at(-15)), now)).toEqual(expect.arrayContaining(['source_check_expired', 'identity_expired']));
  });
  it('a recent source check keeps old evidence valid without changing its fingerprint', () => {
    const old = evidence('TEST', at(-40)), checked = { ...old, sourceCheckedAt: at(-2) };
    expect(evidenceReasons(checked, now)).toEqual([]);
    expect(evidenceHash(checked)).toBe(evidenceHash(old));
    expect(businessValidUntil(checked)).toBe(at(12));
    const d = draft(checked), p = publicProjection(checked, d, review(d, checked), now);
    expect(p.checkedAt).toBe(at(-2)); expect(p.validUntil).toBe(at(12)); expect(p.sources[0].reviewedAt).toBe(at(-2).slice(0, 10));
  });
  it('never extends past publishedAt + 550 days even when checked today', () => {
    const e = { ...evidence('TEST', at(-1)), publishedAt: at(-545), sourceCheckedAt: now };
    expect(businessValidUntil(e)).toBe(at(5));
    expect(evidenceReasons({ ...e, publishedAt: at(-551) }, now)).toContain('source_period_invalid');
  });
  it('rejects a check time before retrieval or far in the future, but tolerates database clock skew', () => {
    const e = evidence('TEST', at(-1));
    expect(evidenceReasons({ ...e, sourceCheckedAt: at(-2) }, now)).toContain('source_check_expired');
    expect(evidenceReasons({ ...e, sourceCheckedAt: new Date(Date.parse(now) + 60_000).toISOString() }, now)).toEqual([]);
    expect(evidenceReasons({ ...e, sourceCheckedAt: new Date(Date.parse(now) + 10 * 60_000).toISOString() }, now)).toContain('source_check_expired');
    expect(evidenceReasons({ ...e, sourceCheckedAt: 'not a date' }, now)).toContain('source_check_expired');
  });
});

describe('published reads accept the AI-review kind and nothing else new', () => {
  afterEach(() => { vi.resetModules(); vi.doUnmock('@/lib/supabaseServer'); });
  async function read(approval: Record<string, unknown>) {
    const e = { ...evidence('NVDA', at(-20)), sourceCheckedAt: at(-1) }, d = draft(e), r = review(d, e);
    vi.doMock('@/lib/supabaseServer', () => ({ requireServiceClient: () => { throw new Error('unused'); },
      getServiceClient: () => ({ rpc: () => ({ abortSignal: async () => ({ data: { snapshot: { evidence: e, draft: d, review: r }, approval: { ...approval, draftHash: hash(d), evidenceHash: evidenceHash(e) } }, error: null }) }) }) }));
    const { readPublishedBusiness } = await import('@/lib/companyBusiness/store');
    return readPublishedBusiness('NVDA', now);
  }
  it.each(['editorial', 'ai-review'])('serves a bound %s approval', async kind => {
    const result = await read({ kind });
    expect(result.status).toBe('published');
    if (result.status === 'published') expect(result.profile.validUntil).toBe(at(13));
  });
  it('withholds an approval of an unknown kind', async () => { expect(await read({ kind: 'model' })).toEqual({ status: 'withheld' }); });
});

const submissions = (accessions: string[], tickers = ['TEST']) => ({ cik: 123, name: 'TEST CORP /DE/', tickers, filings: { recent: {
  form: accessions.map((_, i): string => i === 0 ? '10-K' : '8-K').concat(['10-Q']), accessionNumber: [...accessions, '0000000123-26-000009'],
  acceptanceDateTime: accessions.map((_, i) => `2026-0${3 - Math.min(i, 2)}-01T00:00:00.000Z`).concat(['2026-11-01T00:00:00.000Z']),
  primaryDocument: [...accessions.map(() => 'report.htm'), 'q.htm'] } } });
function secTransport(body: unknown, status = 200) {
  const calls: string[] = [];
  const transport = (async (url: string) => { calls.push(url); return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
  return { calls, deps: { transport, now: () => now, pause: async () => {} } };
}
function memoryPort(targets: RecheckTarget[]) {
  const records: { symbol: string; outcome: string; latest?: string }[] = [];
  const port: RecheckPort = { list: async () => targets, record: async (t, outcome, latest) => { records.push({ symbol: t.symbol, outcome, latest }); return outcome === 'current' ? 'confirmed' : 'withdrawn'; } };
  return { port, records };
}
const target = (symbol = 'TEST', documentId = '0000000123-26-000001'): RecheckTarget => ({ symbol, issuerId: '0000000123', documentId, checkedAt: at(-13) });

describe('daily recheck with a mocked SEC transport', () => {
  it('fetches only the submissions JSON once and confirms an unchanged latest annual report', async () => {
    const sec = secTransport(submissions(['0000000123-26-000001']));
    const { port, records } = memoryPort([target()]);
    const result = await runBusinessRecheck({ port, latestAnnual: (s, id) => checkSecAnnualFiling(s, id, sec.deps) });
    expect(sec.calls).toEqual(['https://data.sec.gov/submissions/CIK0000000123.json']);
    expect(records).toEqual([{ symbol: 'TEST', outcome: 'current', latest: '0000000123-26-000001' }]);
    expect(result).toMatchObject({ listed: 1, confirmed: 1, withdrawn: 0, failed: 0 });
  });
  it('withdraws and requeues when a newer annual report exists', async () => {
    const sec = secTransport({ ...submissions(['0000000123-26-000002']), filings: { recent: {
      form: ['10-K', '10-K'], accessionNumber: ['0000000123-25-000001', '0000000123-26-000002'],
      acceptanceDateTime: ['2025-02-01T00:00:00.000Z', '2026-11-20T00:00:00.000Z'], primaryDocument: ['a.htm', 'b.htm'] } } });
    const { port, records } = memoryPort([target('TEST', '0000000123-25-000001')]);
    const result = await runBusinessRecheck({ port, latestAnnual: (s, id) => checkSecAnnualFiling(s, id, sec.deps) });
    expect(records).toEqual([{ symbol: 'TEST', outcome: 'newer_annual_report', latest: '0000000123-26-000002' }]);
    expect(result.withdrawals).toEqual([{ symbol: 'TEST', reason: 'newer_annual_report' }]);
  });
  it('withdraws when the ticker no longer belongs to the issuer', async () => {
    const sec = secTransport(submissions(['0000000123-26-000001'], ['OTHER']));
    const { port, records } = memoryPort([target()]);
    await runBusinessRecheck({ port, latestAnnual: (s, id) => checkSecAnnualFiling(s, id, sec.deps) });
    expect(records).toEqual([{ symbol: 'TEST', outcome: 'issuer_mapping_changed', latest: undefined }]);
  });
  it('writes nothing on an SEC outage, so the check time ages and reads expire on their own', async () => {
    const sec = secTransport({}, 503);
    const { port, records } = memoryPort([target(), target('ABC')]);
    const result = await runBusinessRecheck({ port, latestAnnual: (s, id) => checkSecAnnualFiling(s, id, sec.deps) });
    expect(records).toEqual([]); expect(result).toMatchObject({ listed: 2, failed: 2, confirmed: 0 });
  });
  it('stops at the time budget instead of running past the function limit', async () => {
    let t = 0; const { port, records } = memoryPort([target('A'), target('B'), target('C')]);
    const result = await runBusinessRecheck({ port, deadlineMs: 1500, clock: () => t,
      latestAnnual: async () => { t += 1000; return { accession: '0000000123-26-000001' }; } });
    expect(records.map(r => r.symbol)).toEqual(['A', 'B']); expect(result.stoppedEarly).toBe(true);
  });
});

describe('CLI batch runner', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  function setup(env: Record<string, string> = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'business-batch-')); dirs.push(dir);
    const publish = vi.fn(async () => ({ approvedAt: now })), latestAnnual = vi.fn(async () => ({ accession: '0000000123-26-000001' }));
    const deps: BatchDeps = { dir, env, now: () => now, log: () => {}, collect: async symbol => evidence(symbol), latestAnnual, publish };
    return { dir, deps, publish, latestAnnual };
  }
  function writeAgentFiles(dir: string, symbol: string, agents = { drafter: 'claude-code:drafter:a1', reviewer: 'claude-code:reviewer:b2' }) {
    const e = (JSON.parse(readFileSync(join(dir, 'b001', 'evidence', `${symbol}.json`), 'utf8')) as { evidence: BusinessEvidence }).evidence, d = draft(e);
    for (const sub of ['drafts', 'reviews']) mkdirSync(join(dir, 'b001', sub), { recursive: true });
    writeFileSync(join(dir, 'b001', 'drafts', `${symbol}.json`), JSON.stringify(d));
    writeFileSync(join(dir, 'b001', 'reviews', `${symbol}.json`), JSON.stringify(review(d, e)));
    writeFileSync(join(dir, 'b001', 'agents.json'), JSON.stringify(agents));
  }
  const progress = (dir: string) => JSON.parse(readFileSync(join(dir, 'progress.json'), 'utf8')).companies;

  it('refuses to publish without the explicit confirmation flag and touches nothing', async () => {
    const { deps, publish, latestAnnual } = setup();
    await expect(publishBatch(deps)).rejects.toThrow('publish_confirmation_required');
    await expect(publishBatch({ ...deps, env: { [PUBLISH_CONFIRM_ENV]: 'true' } })).rejects.toThrow('publish_confirmation_required');
    expect(publish).not.toHaveBeenCalled(); expect(latestAnnual).not.toHaveBeenCalled();
  });
  it('groups companies into batches of 25 without moving earlier assignments', () => {
    const manifest: BatchManifest = { policy: 'company-business-batch-v1', createdAt: now, batchSize: 25, batches: [] };
    assignBatches(manifest, Array.from({ length: 30 }, (_, i) => `S${i}`));
    assignBatches(manifest, ['S0', 'NEW']);
    expect(manifest.batches.map(b => [b.id, b.symbols.length])).toEqual([['b001', 25], ['b002', 6]]);
    expect(manifest.batches[1].symbols.at(-1)).toBe('NEW');
  });
  it('collects, validates and publishes once with a bound AI-review record, then resumes without repeating', async () => {
    const { dir, deps, publish } = setup({ [PUBLISH_CONFIRM_ENV]: 'yes' });
    await collectBatch('TEST', deps);
    writeAgentFiles(dir, 'TEST');
    expect(validateBatch(deps)).toMatchObject({ passed: 1 });
    expect(validateBatch(deps)).toMatchObject({ passed: 0, unchanged: 1 });
    expect(await publishBatch(deps)).toMatchObject({ published: 1 });
    const [symbol, snapshot, record] = publish.mock.calls[0] as unknown as [string, { evidence: BusinessEvidence; draft: BusinessDraft }, Record<string, unknown>];
    expect(symbol).toBe('TEST');
    expect(snapshot.evidence.sourceCheckedAt).toBe(now);
    expect(record).toEqual({ kind: 'ai-review', symbol: 'TEST', evidenceHash: evidenceHash(snapshot.evidence), draftHash: hash(snapshot.draft),
      drafter: 'claude-code:drafter:a1', reviewer: 'claude-code:reviewer:b2', policyDate: '2026-12-09', engineChecks: { draft: true, review: true } });
    expect(progress(dir).TEST).toMatchObject({ stage: 'published', approvedAt: now });
    expect(await publishBatch(deps)).toMatchObject({ published: 0 });
    await collectBatch('TEST', deps); expect(publish).toHaveBeenCalledTimes(1);
  });
  it('fails a review written by the drafting agent itself', async () => {
    const { dir, deps } = setup();
    await collectBatch('TEST', deps);
    writeAgentFiles(dir, 'TEST', { drafter: 'claude-code:agent:x', reviewer: 'Claude-Code:Agent:X' });
    expect(validateBatch(deps)).toMatchObject({ failed: 1 });
    expect(progress(dir).TEST).toMatchObject({ stage: 'failed', reasons: ['reviewer_not_independent'] });
  });
  it('does not publish files edited after validation or a report superseded by a newer annual filing', async () => {
    const { dir, deps, publish, latestAnnual } = setup({ [PUBLISH_CONFIRM_ENV]: 'yes' });
    await collectBatch('TEST,ABC', deps);
    writeAgentFiles(dir, 'TEST'); writeAgentFiles(dir, 'ABC');
    expect(validateBatch(deps)).toMatchObject({ passed: 2 });
    const e = evidence('TEST'), d = draft(e); d.sections.watch.text += ' 바뀐 문장이에요.';
    writeFileSync(join(dir, 'b001', 'drafts', 'TEST.json'), JSON.stringify(d));
    latestAnnual.mockResolvedValueOnce({ accession: '0000000123-26-000777' });
    expect(await publishBatch(deps)).toMatchObject({ published: 0, failed: 1, revalidate: 1 });
    expect(publish).not.toHaveBeenCalled();
    expect(progress(dir).ABC).toMatchObject({ stage: 'publish_failed', reasons: ['newer_annual_report'] });
    expect(validateDraft(d, e, now).draft).not.toBeNull();
  });
});
