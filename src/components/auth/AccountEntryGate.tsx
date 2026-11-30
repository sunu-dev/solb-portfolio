'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { currentInviteAccess, resolveInviteAccess, type InviteCheck } from '@/lib/inviteAccess';
import AgeEligibilityGate from './AgeEligibilityGate';
import InviteGate from './InviteGate';
import AccountAccessStatus from './AccountAccessStatus';

/** Check access before mounting quote polling and usage writers.
 * Invitation and consent still run concurrently. Children never mount on error.
 */
export default function AccountEntryGate({ user, onSignOut, onSwitchAccount, children }: {
  user: User; onSignOut: () => void; onSwitchAccount: () => void; children: ReactNode;
}) {
  const [check, setCheck] = useState<InviteCheck | null>(null);
  const [attempt, setAttempt] = useState(0);
  const status = currentInviteAccess(user.id, check);

  useEffect(() => {
    const controller = new AbortController();
    void resolveInviteAccess(supabase, user.id, fetch, controller.signal).then(status => {
      if (!controller.signal.aborted) setCheck({ userId: user.id, status });
    });
    return () => controller.abort();
  }, [user.id, attempt]);

  const retryInvite = () => {
    setCheck(null);
    setAttempt(value => value + 1);
  };
  return <AgeEligibilityGate userId={user.id} onSignOut={onSignOut} onSwitchAccount={onSwitchAccount}
    onRetryAccess={status === 'error' ? retryInvite : undefined}>
    {status === 'allowed' ? children : status === 'required'
      ? <InviteGate user={user} onVerified={() => setCheck({ userId: user.id, status: 'allowed' })} />
      : <AccountAccessStatus phase="invite" error={status === 'error'} onRetry={retryInvite} onSwitchAccount={onSwitchAccount} />}
  </AgeEligibilityGate>;
}
