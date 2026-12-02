import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), authOutcome: vi.fn(), invite: vi.fn(), enforceRateLimit: vi.fn(),
  getUserTier: vi.fn(), enrichUniverse: vi.fn(), generateContent: vi.fn(), db: vi.fn(),
}));
vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: () => {} }));
vi.mock('@/lib/supabaseServer', () => {
  const client = { auth: { getUser: mocks.getUser }, from: mocks.db };
  return { getServiceClient: () => client, getAuthClient: () => client, requireServiceClient: () => client };
});
vi.mock('@/lib/rateLimiter', () => ({
  POLICIES: { general: {}, aiAnalysis: {}, ocr: {} }, getClientIp: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true }), recordApiCall: async () => {},
  rateLimitResponse: () => NextResponse.json({}, { status: 429 }),
  enforceRateLimit: mocks.enforceRateLimit, getAuthOutcome: mocks.authOutcome,
}));
vi.mock('@/lib/inviteAdmission', async original => ({
  ...await original<typeof import('@/lib/inviteAdmission')>(), checkInviteAdmission: mocks.invite,
}));
vi.mock('@/lib/aiAgeGate', () => ({ hasCurrentAdultAiConsent: async () => true }));
vi.mock('@/lib/aiProvider', () => ({
  getProviderStatus: () => ({ geminiKeys: 1, claudeAvailable: false }),
  callAiJson: vi.fn(), AiProviderError: class extends Error {},
}));
vi.mock('@/lib/userTier', () => ({ getUserTier: mocks.getUserTier, getTierLimits: () => ({ chokDaily: 1, analysisDaily: 10 }) }));
vi.mock('@/utils/chokDataEnricher', () => ({ enrichUniverse: mocks.enrichUniverse, formatStockLine: () => '' }));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = { generateContent: mocks.generateContent }; } }));
vi.mock('@/lib/claudeOcr', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/claudeOcr')>(), extractHoldingsWithClaude: mocks.generateContent,
}));

import { GET as access } from '@/app/api/me/access/route';
import { POST as ocr } from '@/app/api/portfolio/ocr/route';
import { POST as chok } from '@/app/api/ai-chok/route';

const bearer = { authorization: 'Bearer verified-token' };
beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'member-1', email: 'member@example.test' } }, error: null });
  mocks.authOutcome.mockResolvedValue({ status: 'authenticated', userId: 'member-1', email: 'member@example.test' });
  mocks.invite.mockResolvedValue({ status: 'required' });
  mocks.enforceRateLimit.mockResolvedValue({ ok: true, finalize: async () => {} });
});

describe('GET /api/me/access — 화면 진입도 같은 서버 판정을 쓴다', () => {
  const call = (headers: Record<string, string> = bearer) => access(new NextRequest('https://joobi.test/api/me/access', { headers }));

  it('비로그인은 판정 전에 401', async () => {
    const response = await call({});
    expect(response.status).toBe(401);
    expect(mocks.invite).not.toHaveBeenCalled();
  });

  it.each(['allowed', 'required'] as const)('서버 판정 %s을 그대로 돌려준다', async status => {
    mocks.invite.mockResolvedValue(status === 'allowed' ? { status, reason: 'invited' } : { status });
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ access: status });
    expect(mocks.invite).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'member-1', email: 'member@example.test' }));
  });

  it('확인 불가는 503으로 알려 화면이 허용·초대 화면 중 하나로 잘못 열리지 않게 한다', async () => {
    mocks.invite.mockResolvedValue({ status: 'unavailable', reason: 'config' });
    const response = await call();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'invite_check_unavailable' });
  });
});

describe('POST /api/portfolio/ocr — 이미지 처리 전 초대 확인', () => {
  const call = () => ocr(new NextRequest('https://joobi.test/api/portfolio/ocr', { method: 'POST', headers: bearer }));
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_OCR_ENABLED', 'true');
    vi.stubEnv('OCR_PROVIDER', 'anthropic');
  });

  it('미초대 사용자는 레이트리밋·사용량·모델 호출 없이 403', async () => {
    const response = await call();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'invite_required' });
    expect(mocks.invite).toHaveBeenCalledWith(expect.anything(), { id: 'member-1', email: 'member@example.test' });
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
    expect(mocks.db).not.toHaveBeenCalled();
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });

  it('초대 확인 불가는 503으로 닫는다', async () => {
    mocks.invite.mockResolvedValue({ status: 'unavailable', reason: 'invitation' });
    const response = await call();
    expect(response.status).toBe(503);
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });

  it('초대받은 사용자는 기존 다음 단계(레이트리밋)로 진행한다', async () => {
    mocks.invite.mockResolvedValue({ status: 'allowed', reason: 'invited' });
    mocks.enforceRateLimit.mockResolvedValue({ ok: false, response: NextResponse.json({}, { status: 429 }) });
    const response = await call();
    expect(response.status).toBe(429);
    expect(mocks.enforceRateLimit).toHaveBeenCalledOnce();
  });

  it('비로그인은 기존대로 초대 확인 전에 401', async () => {
    mocks.authOutcome.mockResolvedValue({ status: 'unauthorized' });
    expect((await call()).status).toBe(401);
    expect(mocks.invite).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai-chok — 캐시·사용량·모델 전에 초대 확인', () => {
  const call = () => chok(new NextRequest('https://joobi.test/api/ai-chok', {
    method: 'POST', headers: { ...bearer, 'Content-Type': 'application/json' }, body: JSON.stringify({ intent: 'generate' }),
  }));

  it('미초대 사용자는 403이며 등급·종목 데이터·레이트리밋을 건드리지 않는다', async () => {
    const response = await call();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'invite_required' });
    expect(mocks.invite).toHaveBeenCalledWith(expect.anything(), { id: 'member-1', email: 'member@example.test' });
    expect(mocks.getUserTier).not.toHaveBeenCalled();
    expect(mocks.enrichUniverse).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });

  it('초대 확인 불가는 503', async () => {
    mocks.invite.mockResolvedValue({ status: 'unavailable', reason: 'config' });
    expect((await call()).status).toBe(503);
    expect(mocks.getUserTier).not.toHaveBeenCalled();
  });
});
