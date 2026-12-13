import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => ({
  getAuthClient: vi.fn(),
  getServiceClient: () => ({ from: (table: string) => ({ insert: (row: unknown) => { m.insert(table, row); return { abortSignal: async () => ({ error: null }) }; } }) }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import { telemetryWritesEnabled } from '@/lib/telemetryWrites';
import { recordApiCall } from '@/lib/rateLimiter';
import { logServerApi } from '@/lib/serverLogger';
import { isLocalBrowserHost } from '@/lib/apiLogger';

const call = { endpoint: '/api/fixture', userKey: 'ip:fixture', status: 200, latencyMs: 5 };
beforeEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
afterEach(() => vi.unstubAllEnvs());

describe('production-only telemetry writes (api_calls / api_logs)', () => {
  it('writes only on the Vercel production deployment, or with the explicit opt-in', () => {
    expect(telemetryWritesEnabled({ VERCEL_ENV: 'production' })).toBe(true);
    expect(telemetryWritesEnabled({ VERCEL_ENV: 'preview' })).toBe(false);
    expect(telemetryWritesEnabled({ VERCEL_ENV: 'development' })).toBe(false);
    expect(telemetryWritesEnabled({})).toBe(false);
    expect(telemetryWritesEnabled({ JOOBI_RECORD_TELEMETRY: '1' })).toBe(true);
    expect(telemetryWritesEnabled({ JOOBI_RECORD_TELEMETRY: 'true' })).toBe(false);
  });
  it('a local or preview run records nothing in api_calls or api_logs', async () => {
    // 빌드 서버(Vercel)는 VERCEL_ENV=production이 이미 켜져 있으므로 '값 없음'도 직접 비워서 시험한다.
    vi.stubEnv('JOOBI_RECORD_TELEMETRY', '');
    for (const env of ['', 'preview', 'development']) {
      vi.stubEnv('VERCEL_ENV', env);
      await recordApiCall(call); await logServerApi('api_candle', { symbol: 'AAPL' });
    }
    expect(m.insert).not.toHaveBeenCalled();
  });
  it('production records both tables as before', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    await recordApiCall(call); await logServerApi('api_candle', { symbol: 'AAPL' });
    expect(m.insert.mock.calls.map(([table]) => table)).toEqual(['api_calls', 'api_logs']);
    expect(m.insert.mock.calls[0][1]).toMatchObject({ endpoint: '/api/fixture', status: 200 });
  });
  it('the opt-in override records outside production (tests, deliberate local measurement)', async () => {
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('JOOBI_RECORD_TELEMETRY', '1');
    await recordApiCall(call);
    expect(m.insert).toHaveBeenCalledOnce();
  });
  it('browser logs are skipped on local hosts only', () => {
    for (const host of ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '192.168.0.12', '10.0.0.5', 'mac.local']) expect(isLocalBrowserHost(host)).toBe(true);
    for (const host of ['joobi.kr', 'www.joobi.kr', 'solb-portfolio.vercel.app']) expect(isLocalBrowserHost(host)).toBe(false);
    expect(isLocalBrowserHost(undefined)).toBe(false);
  });
});
