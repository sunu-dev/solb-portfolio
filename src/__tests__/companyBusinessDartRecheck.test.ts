import { describe, expect, it, vi } from 'vitest';
import { runBusinessRecheck, type RecheckPort, type RecheckProvider, type RecheckTarget } from '@/lib/companyBusiness/recheck';
import { checkDartAnnualFiling, latestDartAnnualFiling } from '@/lib/companyBusiness/sources';
import { dartRecheckKey, runDailyBusinessRecheck } from '@/lib/companyBusiness/recheckCron';

const now = '2026-12-14T00:00:00.000Z';
const KEY = 'a'.repeat(40);
const row = (rcept_no: string, extra: Record<string, unknown> = {}) => ({ corp_code: '00126380', corp_name: '삼성전자', stock_code: '005930',
  report_nm: '사업보고서 (2025.12)', rcept_no, rcept_dt: rcept_no.slice(0, 8), ...extra });
const listing = (rows: unknown[], status = '000') => ({ status, message: '정상', list: rows });
function dartTransport(body: unknown, status = 200) {
  const calls: string[] = [];
  const transport = (async (url: string) => { calls.push(url); return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
  return { calls, deps: { transport, now: () => now, pause: async () => {} } };
}
function memoryPort(targets: RecheckTarget[]) {
  const records: { symbol: string; outcome: string; latest?: string }[] = [];
  const port: RecheckPort = { list: async () => targets, record: async (t, outcome, latest) => { records.push({ symbol: t.symbol, outcome, latest }); return outcome === 'current' ? 'confirmed' : 'withdrawn'; } };
  return { port, records };
}
const target = (documentId = '20260310000123', symbol = '005930.KS'): RecheckTarget => ({ symbol, issuerId: '00126380', documentId, checkedAt: '2026-12-01T00:00:00.000Z' });
const run = (port: RecheckPort, transport: ReturnType<typeof dartTransport>) =>
  runBusinessRecheck({ provider: 'dart', port, latestAnnual: (s, id) => checkDartAnnualFiling(s, id, KEY, transport.deps) });

describe('daily Korean (OpenDART) recheck with a mocked transport', () => {
  it('asks list.json once for final 사업보고서 filings and confirms an unchanged report', async () => {
    const dart = dartTransport(listing([row('20260310000123'), row('20260514000222', { report_nm: '분기보고서 (2026.03)' })]));
    const { port, records } = memoryPort([target()]);
    const result = await run(port, dart);
    expect(dart.calls).toHaveLength(1);
    const url = new URL(dart.calls[0]);
    expect(url.origin + url.pathname).toBe('https://opendart.fss.or.kr/api/list.json');
    expect(Object.fromEntries([...url.searchParams].filter(([k]) => k !== 'crtfc_key'))).toEqual({ corp_code: '00126380', bgn_de: '20250612', pblntf_detail_ty: 'A001', last_reprt_at: 'Y', page_count: '100' });
    expect(records).toEqual([{ symbol: '005930.KS', outcome: 'current', latest: '20260310000123' }]);
    expect(result).toMatchObject({ listed: 1, confirmed: 1, withdrawn: 0, failed: 0 });
  });
  it('withdraws when a newer (or corrected) annual report replaced the stored one', async () => {
    const dart = dartTransport(listing([row('20260310000123'), row('20260402000777', { report_nm: '[기재정정]사업보고서 (2025.12)' })]));
    const { port, records } = memoryPort([target()]);
    const result = await run(port, dart);
    expect(records).toEqual([{ symbol: '005930.KS', outcome: 'newer_annual_report', latest: '20260402000777' }]);
    expect(result.withdrawals).toEqual([{ symbol: '005930.KS', reason: 'newer_annual_report' }]);
  });
  it('withdraws when the issuer now trades under a different stock code', async () => {
    const dart = dartTransport(listing([row('20260310000123', { stock_code: '999999' })]));
    const { port, records } = memoryPort([target()]);
    await run(port, dart);
    expect(records).toEqual([{ symbol: '005930.KS', outcome: 'issuer_mapping_changed', latest: undefined }]);
  });
  it.each([
    ['an HTTP outage', dartTransport({}, 503)],
    ['a rate-limit status', dartTransport(listing([], '020'))],
    ['no filing in the window', dartTransport(listing([], '013'))],
    ['an empty stock code (e.g. delisted)', dartTransport(listing([row('20260310000123', { stock_code: ' ' })]))],
    ['a listing for another issuer', dartTransport(listing([row('20260310000123', { corp_code: '00000001' })]))],
  ])('writes nothing on %s, so the check time ages and reads expire on their own', async (_, dart) => {
    const { port, records } = memoryPort([target()]);
    const result = await run(port, dart);
    expect(records).toEqual([]); expect(result).toMatchObject({ listed: 1, failed: 1, confirmed: 0 });
  });
  it('skips targets that are not in the DART id format instead of asking OpenDART', async () => {
    const dart = dartTransport(listing([row('20260310000123')]));
    const { port, records } = memoryPort([target('0000000123-26-000001'), { ...target(), issuerId: '0000126380' }]);
    const result = await run(port, dart);
    expect(dart.calls).toEqual([]); expect(records).toEqual([]); expect(result.skipped).toBe(2);
  });
  it('collection and recheck pick the same latest final report', () => {
    expect(latestDartAnnualFiling(listing([row('20250311000001'), row('20260310000123'), row('20260514000222', { report_nm: '분기보고서' })]), '00126380').rcept_no).toBe('20260310000123');
  });
});

describe('daily recheck cron', () => {
  const summary = { listed: 1, confirmed: 1, withdrawn: 0, skipped: 0, failed: 0, stoppedEarly: false, withdrawals: [] };
  function deps(env: Record<string, string | undefined>, ports: Partial<Record<RecheckProvider, RecheckPort>> = {}) {
    const log = { warn: vi.fn(), error: vi.fn() };
    const fallback = memoryPort([]).port;
    return { log, deps: { env, log, port: (p: RecheckProvider) => ports[p] ?? fallback,
      sec: vi.fn(async () => ({ accession: '0000000123-26-000001' })), dart: vi.fn(async () => ({ accession: '20260310000123' })) } };
  }
  it('reads DART_API_KEY first, then OPENDART_API_KEY, and refuses a malformed key', () => {
    expect(dartRecheckKey({ DART_API_KEY: KEY, OPENDART_API_KEY: 'b'.repeat(40) })).toBe(KEY);
    expect(dartRecheckKey({ OPENDART_API_KEY: KEY })).toBe(KEY);
    expect(dartRecheckKey({ OPENDART_API_KEY: 'not-a-key' })).toBeNull();
    expect(dartRecheckKey({})).toBeNull();
  });
  it('skips Korean rechecks with a clear log line when the key is missing, without touching the DART port', async () => {
    const dartList = vi.fn(async () => [target()]);
    const { log, deps: d } = deps({}, { dart: { list: dartList, record: vi.fn() }, sec: memoryPort([{ symbol: 'TEST', issuerId: '0000000123', documentId: '0000000123-26-000001', checkedAt: now }]).port });
    const result = await runDailyBusinessRecheck(d);
    expect(result.status).toBe(200);
    expect(result.body.kr).toEqual({ skipped: 'dart_not_configured' });
    expect(result.body.us).toMatchObject(summary);
    expect(dartList).not.toHaveBeenCalled(); expect(d.dart).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/OpenDART key .* skipping Korean rechecks/));
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain(KEY);
  });
  it('runs both sources with the key and passes it only to the DART check', async () => {
    const { deps: d } = deps({ OPENDART_API_KEY: KEY }, { dart: memoryPort([target()]).port });
    const result = await runDailyBusinessRecheck(d);
    expect(result.status).toBe(200);
    expect(result.body.kr).toMatchObject(summary);
    expect(d.dart).toHaveBeenCalledWith('005930.KS', '00126380', KEY);
  });
  it('reports 503 when the Korean listing function is not deployed yet, but keeps the US result', async () => {
    const { log, deps: d } = deps({ DART_API_KEY: KEY }, {
      sec: memoryPort([{ symbol: 'TEST', issuerId: '0000000123', documentId: '0000000123-26-000001', checkedAt: now }]).port,
      dart: { list: async () => { throw new Error('business_recheck_unavailable'); }, record: vi.fn() } });
    const result = await runDailyBusinessRecheck(d);
    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({ us: summary, kr: { error: 'business_recheck_unavailable' } });
    expect(log.error).toHaveBeenCalledWith('[company-business-recheck] dart recheck could not start: business_recheck_unavailable');
  });
});
