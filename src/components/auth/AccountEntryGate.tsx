'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { currentInviteAccess, resolveInviteAccessDetail, type InviteCheck } from '@/lib/inviteAccess';
import AgeEligibilityGate from './AgeEligibilityGate';
import InviteGate from './InviteGate';
import AccountAccessStatus from './AccountAccessStatus';
import { forgetAccess, hasRememberedAccess, rememberAccessPart } from '@/lib/accessMemory';

/** Check access before mounting quote polling and usage writers.
 * Invitation and consent still run concurrently. On a first check children never mount on error.
 * A browser that already passed both checks for this account shows children at once (accessMemory)
 * and re-checks in the background: a definite refusal swaps in the gate, a failed read keeps the screen.
 */
export default function AccountEntryGate({ user, onSignOut, onSwitchAccount, children }: {
  user: User; onSignOut: () => void; onSwitchAccount: () => void; children: ReactNode;
}) {
  const [check, setCheck] = useState<InviteCheck | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [optimistic, setOptimistic] = useState(() => hasRememberedAccess(user.id));
  const status = currentInviteAccess(user.id, check);
  const denyAccess = useCallback(() => { forgetAccess(); setOptimistic(false); }, []);

  useEffect(() => {
    const controller = new AbortController();
    void resolveInviteAccessDetail(supabase, user.id, fetch, controller.signal).then(({ status, mode }) => {
      if (controller.signal.aborted) return;
      if (status === 'allowed') rememberAccessPart(user.id, 'invite');
      else if (status !== 'error') denyAccess();
      setCheck({ userId: user.id, status, mode });
    });
    return () => controller.abort();
  }, [user.id, attempt, denyAccess]);

  const retryInvite = () => {
    setCheck(null);
    setAttempt(value => value + 1);
  };
  const showChildren = status === 'allowed' || (optimistic && (status === 'checking' || status === 'error'));
  return <AgeEligibilityGate userId={user.id} onSignOut={onSignOut} onSwitchAccount={onSwitchAccount}
    optimistic={optimistic} onAccessDenied={denyAccess}
    onRetryAccess={status === 'error' ? retryInvite : undefined}>
    {showChildren ? children : status === 'required'
      ? <InviteGate user={user} waitlist={check?.mode === 'waitlist'} onVerified={() => setCheck({ userId: user.id, status: 'allowed' })} />
      : status === 'maintenance'
        ? <AccountAccessStatus phase="maintenance" error onRetry={retryInvite} onSwitchAccount={onSwitchAccount} />
        : <AccountAccessStatus phase="invite" error={status === 'error'} onRetry={retryInvite} onSwitchAccount={onSwitchAccount} />}
  </AgeEligibilityGate>;
}
