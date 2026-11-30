import { withAbortDeadline } from './withAbortDeadline';

// Give a slow success and a transient failure's retry their own response windows.
export const ACCOUNT_READ_TIMEOUT_MS = 9000;
const RETRY_DELAY_MS = 500;
export const ACCOUNT_READ_BUDGET_MS = 2 * ACCOUNT_READ_TIMEOUT_MS + RETRY_DELAY_MS;

type ReadResult = { status?: number; error?: { code?: string } | null };

/** For idempotent account reads only. Never repeat consent or invitation writes. */
export async function readAccountAccess<T extends ReadResult>(
  read: (signal: AbortSignal) => PromiseLike<T>,
  parent?: AbortSignal,
  onRetry?: () => void,
): Promise<T> {
  try {
    const result = await withAbortDeadline(read, ACCOUNT_READ_TIMEOUT_MS, parent);
    const status = result.status;
    const transient = status === 0 || status === 408 || (status !== undefined && status >= 500) ||
      /^08|^53|^57P0|^PGRST00[0-3]$|^57014$/.test(result.error?.code ?? '');
    if (!transient || status === 401 || status === 403 || parent?.aborted) return result;
  } catch (error) {
    const transient = error instanceof TypeError || error instanceof Error &&
      (error.message === 'Request deadline exceeded' || error.name === 'AbortError' || error.name === 'TimeoutError');
    if (!transient || parent?.aborted) throw error;
  }
  onRetry?.();
  await new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, RETRY_DELAY_MS);
    if (parent?.aborted) finish();
    else parent?.addEventListener('abort', finish, { once: true });
  });
  return withAbortDeadline(read, ACCOUNT_READ_TIMEOUT_MS, parent);
}
