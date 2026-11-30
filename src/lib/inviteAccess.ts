import { ACCOUNT_READ_BUDGET_MS, readAccountAccess } from './accountAccessRead';
import { withAbortDeadline } from './withAbortDeadline';
import type { SupabaseClient } from '@supabase/supabase-js';

export type InviteAccess = 'checking' | 'allowed' | 'required' | 'error';
export type InviteCheck = { userId: string; status: InviteAccess };

export function currentInviteAccess(userId: string, result: InviteCheck | null): InviteAccess {
  return result?.userId === userId ? result.status : 'checking';
}

/** UI admission only: API/DB authorization remains a separate boundary. */
async function readInviteAccess(
  client: SupabaseClient, userId: string, request: typeof fetch, signal: AbortSignal,
): Promise<InviteAccess> {
  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (signal.aborted || error || !session || session.user.id !== userId) return 'error';
    // An existing invitation already satisfies the beta rule. Read the current
    // user's RLS-protected record before calling two unrelated server functions.
    const invitationState: { result: InviteAccess } = { result: 'checking' };
    let startPolicyOnRetry: () => void = () => {};
    const invitationRetry = new Promise<void>(resolve => { startPolicyOnRetry = resolve; });
    const invitation = readAccountAccess(childSignal => client.from('user_portfolios')
      .select('invited_by_code').eq('user_id', userId).retry(false).abortSignal(childSignal).maybeSingle(), signal, startPolicyOnRetry)
      .then(({ data, error: readError }): InviteAccess => readError ? 'error' : data?.invited_by_code ? 'allowed' : 'required')
      .catch((): InviteAccess => 'error')
      .then(result => { invitationState.result = result; return result; });

    const policy = (async (): Promise<InviteAccess> => {
      // Fast invitation reads avoid extra requests. A stalled read must not
      // prevent the independent server policy/admin check from starting.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { await Promise.race([invitation, invitationRetry, new Promise(resolve => { timer = setTimeout(resolve, 750); })]); }
      finally { clearTimeout(timer); }
      if (signal.aborted) return 'error';
      if (invitationState.result === 'allowed') return 'allowed';
      try {
        const getPolicy = (url: string, headers?: HeadersInit) => readAccountAccess(async childSignal => {
          const response = await request(url, { headers, signal: childSignal });
          return { status: response.status, data: response.ok ? await response.json() : null };
        }, signal).then(result => result.data).catch(() => null);
        const configResult = getPolicy('/api/config').then(data => data?.config);
        const adminResult = getPolicy('/api/me/admin', { Authorization: `Bearer ${session.access_token}` }).then(data => data?.isAdmin);
        return await Promise.any([
          adminResult.then(isAdmin => isAdmin === true ? 'allowed' as const : Promise.reject(new Error('Admin not confirmed'))),
          Promise.all([configResult, adminResult]).then(([config, isAdmin]): InviteAccess => {
            if (isAdmin === true) return 'allowed';
            if (isAdmin !== false || !config || typeof config.service_mode !== 'string') return 'error';
            if (config.service_mode !== 'beta') return 'allowed';
            if (!['true', 'false'].includes(config.invite_required)) return 'error';
            return config.invite_required === 'false' ? 'allowed' : 'required';
          }),
        ]);
      } catch { return 'error'; }
    })();

    return await Promise.any([
      invitation.then(result => result === 'allowed' ? result : Promise.reject(new Error('Invitation not confirmed'))),
      policy.then(async result => {
        if (result === 'allowed') return result;
        const invited = await invitation;
        return invited === 'allowed' ? invited : result === 'required' && invited === 'required' ? 'required' : 'error';
      }),
    ]);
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
