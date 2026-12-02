import { ACCOUNT_READ_BUDGET_MS, readAccountAccess } from './accountAccessRead';
import { withAbortDeadline } from './withAbortDeadline';
import type { SupabaseClient } from '@supabase/supabase-js';

export type InviteAccess = 'checking' | 'allowed' | 'required' | 'maintenance' | 'error';
/** required일 때만 의미가 있다. waitlist = 새 가입을 멈춘 기간. */
export type InviteMode = 'beta' | 'waitlist';
export type InviteCheck = { userId: string; status: InviteAccess; mode?: InviteMode };
type AccessRead = { status: Exclude<InviteAccess, 'checking'>; mode?: InviteMode };

export function currentInviteAccess(userId: string, result: InviteCheck | null): InviteAccess {
  return result?.userId === userId ? result.status : 'checking';
}

/** Read the server answer. Anything unexpected is an error, never an admission. */
export function parseAccessResponse(data: unknown): AccessRead {
  const body = data as { access?: unknown; mode?: unknown } | null;
  const access = body?.access;
  if (access === 'allowed' || access === 'maintenance') return { status: access };
  if (access === 'required') return { status: 'required', mode: body?.mode === 'waitlist' ? 'waitlist' : 'beta' };
  return { status: 'error' };
}

/**
 * Screen admission mirrors the server decision used by the paid APIs
 * (`/api/me/access` → `checkInviteAdmission`). The browser no longer treats its
 * own `user_portfolios.invited_by_code` row as proof: admin, invitation and
 * service-mode rules are all evaluated on the server.
 */
async function readInviteAccess(
  client: SupabaseClient, userId: string, request: typeof fetch, signal: AbortSignal,
): Promise<AccessRead> {
  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (signal.aborted || error || !session || session.user.id !== userId) return { status: 'error' };
    const result = await readAccountAccess(async childSignal => {
      const response = await request('/api/me/access', {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal: childSignal,
      });
      return { status: response.status, data: response.ok ? await response.json() as unknown : null };
    }, signal);
    if (signal.aborted) return { status: 'error' };
    return parseAccessResponse(result.data);
  } catch {
    return { status: 'error' };
  }
}

/** Status plus the invite mode, for the entry gate's copy. */
export async function resolveInviteAccessDetail(
  client: SupabaseClient, userId: string, request: typeof fetch = fetch, parentSignal?: AbortSignal,
): Promise<AccessRead> {
  const controller = new AbortController();
  try {
    return await withAbortDeadline(async signal => {
      const cancel = () => controller.abort();
      signal.addEventListener('abort', cancel, { once: true });
      try { return await readInviteAccess(client, userId, request, controller.signal); }
      finally { signal.removeEventListener('abort', cancel); }
    }, ACCOUNT_READ_BUDGET_MS, parentSignal);
  }
  catch { return { status: 'error' }; }
  finally { controller.abort(); }
}

export async function resolveInviteAccess(
  client: SupabaseClient, userId: string, request: typeof fetch = fetch, parentSignal?: AbortSignal,
): Promise<InviteAccess> {
  return (await resolveInviteAccessDetail(client, userId, request, parentSignal)).status;
}
