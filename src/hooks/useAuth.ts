'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { usePortfolioStore } from '@/store/portfolioStore';
import { clearUserStorage } from '@/lib/userStorage';
import { resolveOAuthRedirect } from '@/lib/oauthRedirect';
import { preserveUnsyncedPortfolio, type LocalPortfolio } from '@/lib/portfolioIdentity';
import { finishPortfolioVaultHandoff } from '@/lib/portfolioVaultHandoff';
import { releaseBrowserPushOnSignOut } from '@/lib/browserPush';
import { clearGuestWatchlist } from '@/lib/guestWatchlist';
import { clearNewYearPage } from '@/lib/newYear/store';
import { readStoredSessionUser, storedSessionKey } from '@/lib/storedSession';
import type { User, Session } from '@supabase/supabase-js';

async function preserveOutgoingEdits(ownerId: string | null) {
  if (ownerId && await finishPortfolioVaultHandoff(ownerId)) return;
  const state = usePortfolioStore.getState();
  const persisted = usePortfolioStore.persist.getOptions().partialize!(state) as LocalPortfolio;
  preserveUnsyncedPortfolio(ownerId, persisted, state.portfolioSyncStatus, localStorage);
}

/**
 * provisional: 홈 화면만 켠다. 이 브라우저에 저장된 로그인 기록이 있으면 토큰 갱신(Supabase 왕복)을 기다리지 않고
 * 그 계정으로 먼저 그린다. 그동안 session은 null이고 provisional이 true다. 갱신 결과가 오면 실제 값으로 바뀐다.
 */
export function useAuth(options: { provisional?: boolean } = {}) {
  const allowProvisional = options.provisional === true;
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // 로그인 확인이 6초를 넘으면 '느려요' 안내만 띄우고, 20초가 지나야 오류 화면으로 바꾼다.
  // 예전에는 6초에 바로 '지금 계정을 확인할 수 없어요'가 떠서 느린 휴대폰 망에서 접속이 안 되는 것처럼 보였다(2026-12-14).
  const [slow, setSlow] = useState(false);
  // 저장된 로그인 기록으로 먼저 그린 상태(토큰 갱신 전). 순서를 바꾸지 않는다 — 시험이 상태 순서로 값을 읽는다.
  const [provisional, setProvisional] = useState(false);
  // 정합성 결함 C2-data 수정 — 직전 user.id 추적해 계정 전환 감지
  const prevUserIdRef = useRef<string | null>(null);
  const retry = useCallback(async () => {
    // Restart a stalled auth client without clearing its session or local edits.
    // This workspace also has encrypted handoff work: finish it before reload.
    try { await preserveOutgoingEdits(prevUserIdRef.current); }
    catch { setError(true); setLoading(false); return; }
    window.location.reload();
  }, []);

  useEffect(() => {
    let active = true;
    let receivedAuthEvent = false;
    let identityGeneration = 0;
    let transitionPending = false;
    // 저장된 로그인 기록으로 먼저 그린 상태면 느림·오류 화면으로 바꾸지 않는다. 각 요청은 갱신된 토큰을 스스로 기다린다.
    let provisionalUser: User | null = null;
    let settled = false;
    if (allowProvisional) {
      let storage: Storage | null = null;
      try { storage = window.localStorage; } catch { storage = null; }
      provisionalUser = readStoredSessionUser(storage, storedSessionKey(process.env.NEXT_PUBLIC_SUPABASE_URL));
      if (provisionalUser) {
        prevUserIdRef.current = provisionalUser.id;
        const stored = provisionalUser;
        // 첫 그리기(서버 HTML과 같은 로딩 화면)를 마친 직후에 바꾼다. 실제 결과가 먼저 왔으면 덮지 않는다.
        queueMicrotask(() => {
          if (!active || receivedAuthEvent || settled) return;
          setUser(stored);
          setProvisional(true);
          setLoading(false);
        });
      }
    }
    const fail = () => {
      if (!active || receivedAuthEvent || provisionalUser) return;
      // Keep the identity boundary closed; never treat a failed lookup as logout.
      // A timeout only changes the waiting screen. The same lookup may still
      // recover; only a newer auth event may supersede its eventual result.
      setError(true);
      setLoading(false);
    };
    const slowTimer = setTimeout(() => { if (active && !receivedAuthEvent) setSlow(true); }, 6000);
    const timer = setTimeout(fail, 20000);
    if (provisionalUser) { clearTimeout(slowTimer); clearTimeout(timer); }
    supabase.auth.getSession().then(({ data: { session }, error: sessionError }) => {
      if (sessionError) { fail(); return; }
      if (!active || receivedAuthEvent) return;
      settled = true;
      clearTimeout(timer); clearTimeout(slowTimer); setSlow(false);
      const uid = session?.user?.id ?? null;
      setSession(session);
      setUser(session?.user ?? null);
      setProvisional(false);
      prevUserIdRef.current = uid;
      setError(false);
      setLoading(false);
    }).catch(fail);

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!active) return;
      // The SDK also emits INITIAL_SESSION(null) when its initial read fails.
      // getSession distinguishes a genuine guest from an unavailable account.
      if (_event === 'INITIAL_SESSION' && !newSession) return;
      receivedAuthEvent = true;
      clearTimeout(timer); clearTimeout(slowTimer); setSlow(false);
      setError(false);
      const prevId = prevUserIdRef.current;
      const newId = newSession?.user?.id ?? null;
      const generation = ++identityGeneration;

      const applyIdentity = () => {
        if (!active || generation !== identityGeneration) return;
        transitionPending = false;
        // 계정 전환(A → B) 감지 시 이전 사용자 데이터 즉시 정리.
        // 직접 OAuth 전환·다른 탭 로그인 등 signOut 미경유 케이스 대응.
        // anon → 로그인(prev=null, new=non-null)은 사용자 데이터 이전을 위해 keep.
        if (prevId && newId && prevId !== newId) {
          console.log('[useAuth] 계정 전환 감지 — 이전 데이터 정리');
          clearUserStorage();
          clearGuestWatchlist();
          clearNewYearPage();
          usePortfolioStore.getState().resetPortfolio();
        }

        // 로그아웃 감지(prev=non-null, new=null) — 다른 탭 로그아웃·토큰 만료·signOut 실패
        // 시점에도 로컬 데이터 잔존 차단. signOut() 호출도 결국 이 listener를 거치므로
        // 어떤 경로든 일관된 정리 보장.
        if (prevId && !newId) {
          console.log('[useAuth] 로그아웃 감지 — 로컬 데이터 정리');
          clearUserStorage();
          // 로그아웃 뒤 비로그인 관심 목록은 빈 상태로 시작한다(아직 고르지 않은 이전 목록도 남기지 않음).
          clearGuestWatchlist();
          clearNewYearPage();
          usePortfolioStore.getState().resetPortfolio();
          // Signed out without this tab's signOut() (another tab, expired session): stop this browser's
          // push for the old account too. Unsubscribing makes the push service drop the server row (410).
          void releaseBrowserPushOnSignOut(null).catch(() => {});
        }

        // 동의 저장은 AgeEligibilityGate가 조회보다 먼저 수행한다.
        // 인증 콜백과 초기 getSession 경로에서 저장/조회가 경합하지 않게 한다.
        if (!prevId && newId) {
          // 게스트 체험 데모(demo:true)는 계정으로 이전 금지 — 로컬 keep 정책 전에 먼저 제거.
          usePortfolioStore.getState().clearGuestDemo();
          // 비로그인 관심 종목(guestWatch)도 화면에서 걷어낸다. 계정으로 옮길지는 로그인 후
          // GuestWatchlistOffer에서 사용자가 고른다(자동 합치기 없음). 별도 키는 그때까지 남긴다.
          usePortfolioStore.getState().clearGuestWatchView();
        }

        prevUserIdRef.current = newId;
        setSession(newSession);
        setUser(newSession?.user ?? null);
        setProvisional(false);
        setLoading(false);
      };

      if (prevId && (prevId !== newId || transitionPending)) {
        // Close every consumer's reader immediately. The callback itself must
        // stay synchronous: Supabase holds its auth lock while dispatching it.
        transitionPending = true;
        setLoading(true);
        queueMicrotask(() => {
          if (!active || generation !== identityGeneration) return;
          void preserveOutgoingEdits(prevId).then(applyIdentity, () => {
            if (!active || generation !== identityGeneration) return;
            transitionPending = false;
            setError(true); setLoading(false);
          });
        });
      } else applyIdentity();
    });

    return () => {
      active = false;
      clearTimeout(timer); clearTimeout(slowTimer);
      subscription.unsubscribe();
    };
  }, [allowProvisional]);

  const signInWithGoogle = useCallback(async (redirectPath = '/') => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: resolveOAuthRedirect(window.location.origin, redirectPath) },
    });
    if (error) console.error('Google login error:', error);
  }, []);

  const signInWithKakao = useCallback(async (redirectPath = '/') => {
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: resolveOAuthRedirect(window.location.origin, redirectPath),
          scopes: 'profile_nickname profile_image',
        },
      });
      if (error) {
        console.error('Kakao login error:', error);
        return false;
      }
      return true;
    } catch (error) {
      console.error('Kakao login error:', error);
      return false;
    }
  }, []);

  const clearSession = useCallback(async (redirect: '/' | '/?login=1') => {
    setLoading(true);
    try { await preserveOutgoingEdits(prevUserIdRef.current); }
    catch {
      setError(true);
      setLoading(false);
      return;
    }
    // 이 기기로 그 계정의 푸시 알림이 계속 오지 않게 한다(토큰이 살아 있을 때 서버의 이 기기 행도 지운다).
    // 공용 PC·계정 전환에서 다른 사람에게 내 보유 종목 알림이 가지 않게 하려는 것. 시간을 정해 로그아웃을 막지 않는다.
    try {
      const { data: { session: current } } = await supabase.auth.getSession();
      await releaseBrowserPushOnSignOut(current?.access_token ?? null);
    } catch { /* 로그아웃은 계속한다 */ }
    // 원격 로그아웃 응답을 기다리는 동안에도 이전 계정의 조회/저장을 중단한다.
    clearUserStorage();
    clearGuestWatchlist();
    clearNewYearPage();
    usePortfolioStore.getState().resetPortfolio();
    // supabase.auth.signOut()이 실패해도(네트워크·토큰만료 등) 로컬은 반드시 정리.
    // 정리 누락 시 user=null인데 store 잔존하는 race가 발생함.
    try {
      // 'local': sign out this browser only. The default 'global' revoked every device's session,
      // and those devices kept the push subscription for an account no longer signed in there (2026-12-09 audit).
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) console.warn('[useAuth] signOut returned an error');
    } catch (e) {
      console.warn('[useAuth] supabase signOut error — 로컬 정리는 계속 진행:', e);
    }
    clearUserStorage();
    usePortfolioStore.getState().resetPortfolio();
    prevUserIdRef.current = null;
    setUser(null);
    setSession(null);
    // 완전 클린 상태 보장 — 컴포넌트 트리 전부 다시 마운트되어 stale state/effect 제거.
    // 디바운스 중인 usePortfolioSync save effect의 race도 reload로 회피.
    if (typeof window !== 'undefined') {
      window.location.href = redirect;
    }
  }, []);

  const signOut = useCallback(() => clearSession('/'), [clearSession]);
  const switchAccount = useCallback(() => clearSession('/?login=1'), [clearSession]);

  return { user, session, loading, error, retry, signInWithGoogle, signInWithKakao, signOut, switchAccount, slow, provisional };
}
