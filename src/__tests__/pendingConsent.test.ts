import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { persistPendingConsent } from '@/lib/pendingConsent';
import { resolveSignupRequirements } from '@/lib/signupEligibility';
import { AGE_GATE_VERSION, PRIVACY_VERSION, TERMS_VERSION } from '@/config/legalVersions';
import { AI_ADULT_CONSENT_TYPE } from '@/lib/aiAgeGate';

const valid = { age_18_plus: true, terms: 'v5', privacy: 'v4', ts: '2026-09-07T10:00:00.000Z' };
const pending = JSON.stringify(valid);

function setup(value: string | null = pending) {
  const storage = { getItem: vi.fn(() => value), removeItem: vi.fn() };
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const read = vi.fn();
  const filter = { retry: () => ({ abortSignal: read }) };
  const select = () => ({ eq: () => ({ in: () => filter }) });
  const client = { from: vi.fn(() => ({ upsert, select })) } as unknown as SupabaseClient;
  return { storage, upsert, client, read };
}

describe('가입 동의 기록 보존', () => {
  it('DB 오류 반환 시 임시 기록을 삭제하지 않는다', async () => {
    const { client, storage, upsert } = setup();
    upsert.mockResolvedValue({ error: { message: 'database unavailable' } });
    await expect(persistPendingConsent(client, 'test-user', storage)).rejects.toThrow();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });
  it('네트워크 예외도 기록을 보존한다', async () => {
    const { client, storage, upsert } = setup();
    upsert.mockRejectedValue(new Error('offline'));
    await expect(persistPendingConsent(client, 'test-user', storage)).rejects.toThrow();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });
  it('성공 시 동의 세 항목만 전송하고 임시 기록을 삭제한다', async () => {
    const { client, storage, upsert } = setup();
    await persistPendingConsent(client, 'test-user', storage);
    expect(upsert.mock.calls[0][0]).toHaveLength(3);
    for (const row of upsert.mock.calls[0][0]) {
      expect(Object.keys(row).sort()).toEqual(['agreed_at', 'consent_type', 'user_id', 'version']);
    }
    expect(storage.removeItem).toHaveBeenCalledWith('solb_consent_pending');
  });
  it('저장 중 바뀐 임시 동의를 삭제하지 않는다', async () => {
    const { client, storage } = setup();
    storage.getItem.mockReturnValueOnce(pending).mockReturnValueOnce('new consent');
    await persistPendingConsent(client, 'test-user', storage);
    expect(storage.removeItem).not.toHaveBeenCalled();
  });
  it.each([null, 'null', '{}', '{broken', '[]', JSON.stringify({ ...valid, age_18_plus: false }),
    JSON.stringify({ ...valid, terms: 5 }), JSON.stringify({ ...valid, privacy: ' ' }),
    JSON.stringify({ ...valid, ts: 1 }), JSON.stringify({ ...valid, ts: 'invalid' }),
  ])('읽을 수 없는 임시 동의는 계정 확인을 중단하거나 DB에 쓰지 않는다: %s', async (value) => {
    const { client, storage, upsert } = setup(value);
    await persistPendingConsent(client, 'test-user', storage);
    expect(upsert).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  const current = [
    { consent_type: AI_ADULT_CONSENT_TYPE, version: AGE_GATE_VERSION },
    { consent_type: 'terms', version: TERMS_VERSION },
    { consent_type: 'privacy', version: PRIVACY_VERSION },
  ];
  it.each([
    { value: '{broken', data: current, missing: [] },
    { value: JSON.stringify({ ...valid, age_18_plus: false }), data: [], missing: current.map(row => row.consent_type) },
  ])('손상되거나 거부된 임시 동의가 있어도 서버 이력에서 누락 항목을 확인한다', async ({ value, data, missing }) => {
    const { client, storage, upsert, read } = setup(value);
    read.mockResolvedValue({ data, error: null });
    const result = await resolveSignupRequirements(client, 'test-user', storage);
    expect(result).toEqual({ status: missing.length ? 'required' : 'eligible', missing });
    expect(read).toHaveBeenCalledOnce();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('예전 약관·개인정보 버전의 유효한 동의를 그대로 저장하고 현행 버전으로 재확인한다', async () => {
    const { client, storage, upsert, read } = setup(JSON.stringify({ ...valid, terms: 'v1', privacy: 'v1' }));
    let data: typeof current = [];
    upsert.mockImplementation(async submitted => { data = submitted; return { error: null }; });
    read.mockImplementation(async () => ({ data, error: null }));
    const result = await resolveSignupRequirements(client, 'test-user', storage);
    expect(result).toEqual({ status: 'required', missing: ['terms', 'privacy'] });
    expect(data.map(row => row.version)).toEqual([AGE_GATE_VERSION, 'v1', 'v1']);
  });
});
