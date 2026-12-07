import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/cronAlert', () => ({ sendCronAlert: sent }));

import { aiProviderConfigProblem, alertAiProviderConfig, providerStatus, resetAiProviderAlertForTest } from '@/lib/aiProviderAlert';

/** 2026-12-07: an expired production key failed silently for four days. */
describe('operator alert for a rejected Anthropic key or model', () => {
  beforeEach(() => { sent.mockReset(); resetAiProviderAlertForTest(); });

  it('separates configuration problems from temporary failures', () => {
    expect(aiProviderConfigProblem(401)).toBe('key_rejected');
    expect(aiProviderConfigProblem(403)).toBe('key_rejected');
    expect(aiProviderConfigProblem(400)).toBe('request_rejected');
    expect(aiProviderConfigProblem(404)).toBe('request_rejected');
    for (const status of [429, 500, 529, undefined]) expect(aiProviderConfigProblem(status)).toBeNull();
  });

  it('reads the status from a wrapped SDK error', () => {
    expect(providerStatus(new Error('analysis_provider_access_denied', { cause: { status: 401 } }))).toBe(401);
    expect(providerStatus(new Error('timeout'))).toBeUndefined();
  });

  it('sends at most one alert an hour, without key or question text', async () => {
    const start = Date.parse('2026-12-07T06:00:00Z');
    expect(await alertAiProviderConfig('news', 'key_rejected', 401, start)).toBe(true);
    expect(await alertAiProviderConfig('answer', 'key_rejected', 401, start + 30 * 60_000)).toBe(false);
    expect(await alertAiProviderConfig('answer', 'key_rejected', 401, start + 61 * 60_000)).toBe(true);
    expect(sent).toHaveBeenCalledTimes(2);
    const first = sent.mock.calls[0][0];
    expect(first).toMatchObject({ jobName: 'ai-provider', stage: 'news', context: { status: 401 } });
    expect(String(first.error)).toContain('ANTHROPIC_API_KEY');
    expect(JSON.stringify(first)).not.toMatch(/sk-ant|questionText|Bearer/);
  });
});
