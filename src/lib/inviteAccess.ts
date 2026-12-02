import { ACCOUNT_READ_BUDGET_MS, readAccountAccess } from './accountAccessRead';
import { withAbortDeadline } from './withAbortDeadline';
import type { SupabaseClient } from '@supabase/supabase-js';

export type InviteAccess = 'checking' | 'allowed' | 'required' | 'error';
export type InviteCheck = { userId: string; status: InviteAccess };

export function currentInviteAccess(userId: string, result: InviteCheck | null): InviteAccess {
  return result?.userId === userId ? result.status : 'checking';
}

/**
 * Screen admission mirrors the server decision used by the paid APIs
 * (`/api/me/access` → `checkInviteAdmission`). The browser no longer treats its
 * own `user_portfolios.invited_by_code` row as proof: admin, invitation and
 * service-mode rules are all evaluated on the server.
 */
async function readInviteAccess(
  client: SupabaseClient, userId: string, request: typeof fetch, signal: AbortSignal,
): Promise<InviteAccess> {
  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (signal.aborted || error || !session || session.user.id !== userId) return 'error';
    const result = await readAccountAccess(async childSignal => {
      const response = await request('/api/me/access', {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal: childSignal,
      });
      return { status: response.status, data: response.ok ? await response.json() as { access?: unknown } : null };
    }, signal);
    if (signal.aborted) return 'error';
    const access = result.data?.access;
    return access === 'allowed' || access === 'required' ? access : 'error';
  } catch {
    return 'error';
  }
}

export async function resolveInviteAccess(
  client: SupabaseClient, userId: string, request: typeof fetch = fetch, parentSignal?: AbortSignal,
): Promise<InviteAccess> {
  const controller = new AbortController();
  try {
    return await withAbortDeadline(async signal => {
      const cancel = () => controller.abort();
      signal.addEventListener('abort', cancel, { once: true });
      try { return await readInviteAccess(client, userId, request, controller.signal); }
      finally { signal.removeEventListener('abort', cancel); }
    }, ACCOUNT_READ_BUDGET_MS, parentSignal);
  }
  catch { return 'error'; }
  finally { controller.abort(); }
}
