import { sendCronAlert } from './cronAlert';

/**
 * Operator alert when Anthropic refuses our own configuration (2026-12-07).
 *
 * The production key was a 30-day key that expired on 2026-12-03. Every question then failed
 * (401) and only a log line recorded it, so nobody knew for four days. A rejected key, missing
 * permission or retired model does not recover on retry, so the operator hears about it on Slack.
 *
 * At most one alert per hour per server instance; Fluid Compute reuses instances, so a burst of
 * failing questions sends one message, while separate instances may each send one.
 * Never include the key, request, question or response text.
 */
const INTERVAL_MS = 60 * 60_000;
let lastSentAt = Number.NEGATIVE_INFINITY;

export type AiProviderConfigProblem = 'key_rejected' | 'request_rejected';

/** 401/403 mean the key (expired, revoked, no access); 400/404 mean the request or model id. */
export function aiProviderConfigProblem(status: unknown): AiProviderConfigProblem | null {
  const code = Number(status);
  if (code === 401 || code === 403) return 'key_rejected';
  if (code === 400 || code === 404) return 'request_rejected';
  return null;
}

/** HTTP status from an SDK error or an error that wraps one as its cause. */
export function providerStatus(error: unknown): number | undefined {
  let current = error;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth++) {
    const status = Number((current as { status?: unknown }).status);
    if (Number.isInteger(status) && status >= 100) return status;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export async function alertAiProviderConfig(stage: 'news' | 'answer', problem: AiProviderConfigProblem, status?: number, now = Date.now()): Promise<boolean> {
  if (now - lastSentAt < INTERVAL_MS) return false;
  lastSentAt = now;
  await sendCronAlert({
    jobName: 'ai-provider',
    stage,
    error: problem === 'key_rejected'
      ? 'Anthropic rejected ANTHROPIC_API_KEY. Check the key in the Claude Console (expired or disabled), then replace it in Vercel and redeploy.'
      : 'Anthropic rejected the request or model. Check the model id and request settings.',
    context: { status: status ?? null, note: 'Joobi questions fail until this is fixed; users are not charged.' },
  });
  return true;
}

/** Test seam only. */
export function resetAiProviderAlertForTest() { lastSentAt = Number.NEGATIVE_INFINITY; }
