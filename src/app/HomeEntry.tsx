'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/hooks/useAuth';
import { usePortfolioSync } from '@/hooks/usePortfolioSync';
import { usePortfolioStore } from '@/store/portfolioStore';
import { preparePortfolioIdentity, type LocalPortfolio } from '@/lib/portfolioIdentity';
import { clearUserStorage } from '@/lib/userStorage';
import AccountAccessStatus from '@/components/auth/AccountAccessStatus';
import AccountEntryGate from '@/components/auth/AccountEntryGate';
import StartupShell from '@/components/layout/StartupShell';
import { PORTFOLIO_VAULT_READER_ENABLED } from '@/lib/portfolioVaultPolicy';
import HomeContent from './HomeContent';
// 금고 화면은 기능 스위치가 켜진 로그인 사용자만 쓴다. 처음 방문자가 받는 첫 스크립트에서 뺀다(약 38KB 압축, 2026-12-14 측정).
const PortfolioVaultBoundary = dynamic(() => import('@/components/portfolio/PortfolioVaultBoundary'));

// Keep the primary account data loading alongside access checks, without
// mounting quote polling, telemetry or other workspace effects.
function PortfolioSync({ user }: { user: ReturnType<typeof useAuth>['user'] }) {
  usePortfolioSync(user);
  return null;
}

/** 홈(/)의 브라우저 쪽 시작점. 서버가 그리는 틀은 page.tsx에 있다. newYear: 준비되는 동안 새해 카드 자리를 비워 둘지. */
export default function HomeEntry({ newYear = false }: { newYear?: boolean }) {
  // 홈만 저장된 로그인 기록으로 먼저 그린다(토큰 갱신 대기 없음, storedSession).
  const auth = useAuth({ provisional: true });
  // 홈 화면 코드는 첫 스크립트와 함께 받는다. 예전에는 첫 스크립트를 실행한 뒤에야 받기 시작해
  // 느린 휴대폰 망에서 1초 넘게 로딩 화면이 더 보였다(2026-12-14 측정).
  const identity = auth.user?.id ?? null;
  const [prepared, setPrepared] = useState<{ identity: string | null } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (auth.loading || auth.error || (identity && PORTFOLIO_VAULT_READER_ENABLED)) return;
    let done = false;
    const prepare = () => {
      if (done) return;
      done = true;
      try {
        const store = usePortfolioStore.getState();
        const persisted = usePortfolioStore.persist.getOptions().partialize!(store) as LocalPortfolio;
        preparePortfolioIdentity(identity, persisted, localStorage, () => {
          // OAuth consent belongs to the in-progress login, not the legacy portfolio.
          clearUserStorage({ preservePendingConsent: true, preserveGuestDiscovery: identity === null && !persisted.portfolioOwnerId });
          store.resetPortfolio();
        }, portfolioOwnerId => usePortfolioStore.setState({ portfolioOwnerId }));
        // 비로그인 관심 종목은 계정 기록과 다른 키에 있다. 비로그인 화면이 준비된 뒤에만 보여준다.
        if (identity === null) usePortfolioStore.getState().hydrateGuestWatchlist();
        setFailed(false);
        setPrepared({ identity });
      } catch {
        setFailed(true);
      }
    };
    const unsubscribe = usePortfolioStore.persist.onFinishHydration(prepare);
    if (usePortfolioStore.persist.hasHydrated()) prepare();
    return unsubscribe;
  }, [auth.loading, auth.error, identity]);

  // Do not mount portfolio readers, quote requests or cloud sync before this boundary.
  if (!auth.loading && !auth.error && identity && PORTFOLIO_VAULT_READER_ENABLED) {
    return <PortfolioVaultBoundary key={identity} ownerId={identity} />;
  }
  // 기다리는 동안: 비로그인은 홈 뼈대, 로그인 기록이 있는 브라우저는 로딩 화면(StartupShell). 오류는 모두 같은 복구 화면.
  if (!failed && !auth.error && (auth.loading || !prepared || prepared.identity !== identity)) return <StartupShell slow={auth.slow} newYear={newYear} />;
  if (failed || auth.error) {
    return <AccountAccessStatus phase={failed ? undefined : 'session'} error onRetry={auth.error ? auth.retry : undefined} message={failed
      ? '이전 기록을 안전하게 보관하지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 시도해주세요.'
      : undefined} />;
  }
  const content = <HomeContent key={identity ?? 'guest'} auth={auth} newYear={newYear} />;
  return <><PortfolioSync key={`sync:${identity ?? 'guest'}`} user={auth.user} />{auth.user ? <AccountEntryGate key={auth.user.id} user={auth.user} onSignOut={auth.signOut} onSwitchAccount={auth.switchAccount}>{content}</AccountEntryGate> : content}</>;
}
