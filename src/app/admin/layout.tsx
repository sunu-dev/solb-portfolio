'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import AdminMfa from '@/components/admin/AdminMfa';
import AdminDoor, { AdminDoorHomeLink, AdminDoorTrust } from '@/components/admin/AdminDoor';
import door from '@/components/admin/AdminDoor.module.css';
import ui from '@/components/ui/AppUI.module.css';
import { readAdminState, type AdminCheckState as CheckState } from '@/lib/adminCheck';

const SLOW_NOTICE_MS = 5_000;

function KakaoMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.3.3.6.6.4l4.3-2.8c.5.1.9.1 1.4.1 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
  </svg>;
}

/** Children never mount (or fetch privileged data) before the server confirms AAL2. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { session, loading, signInWithKakao, switchAccount } = useAuth();
  const token = session?.access_token;
  const [check, setCheck] = useState<{ token: string; state: CheckState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_NOTICE_MS);
    void readAdminState(token, controller.signal).then(state => {
      if (!controller.signal.aborted) { setCheck({ token, state }); setSlow(false); }
    }).finally(() => window.clearTimeout(slowTimer));
    return () => { controller.abort(); window.clearTimeout(slowTimer); };
  }, [token, attempt]);
  const state = check?.token === token ? check?.state : null;
  const retry = () => { setCheck(null); setSlow(false); setAttempt(v => v + 1); };

  if (loading || (token && !state)) return <AdminDoor title="계정을 확인하고 있어요">
    <div className={door.spinner} role="presentation" />
    <p>{slow ? '서버 응답이 평소보다 느려요. 실패하면 자동으로 다시 확인하고 있어요.' : '관리자 계정인지 서버에 확인하고 있어요.'}</p>
  </AdminDoor>;
  if (!token) return <AdminDoor title="관리자 로그인">
    <p>관리자 카카오 계정으로 로그인한 뒤 인증 앱 6자리를 확인해요.</p>
    <div className={door.actions}>
      <button className={`${ui.button} ${ui.providerButton}`} type="button" onClick={() => void signInWithKakao('/admin')}><KakaoMark />카카오로 로그인</button>
    </div>
    <AdminDoorTrust />
    <AdminDoorHomeLink />
  </AdminDoor>;
  if (state === 'denied') return <AdminDoor title="관리자 계정이 아니에요">
    <p>지금 로그인한 카카오 계정에는 관리자 권한이 없어요. 로그아웃한 뒤 관리자 계정으로 다시 로그인해 주세요.</p>
    <div className={door.actions}>
      <button className={ui.button} type="button" onClick={() => void switchAccount()}>로그아웃하고 다른 계정으로 로그인</button>
    </div>
    <AdminDoorHomeLink />
  </AdminDoor>;
  if (state === 'error') return <AdminDoor title="서버 응답이 늦어요">
    <p>세 번 확인했지만 서버가 답하지 않았어요. DB가 느리거나 잠시 멈췄을 수 있어요. 조금 뒤에 다시 확인해 주세요.</p>
    <div className={door.actions}>
      <button className={`${ui.button} ${ui.primaryButton}`} type="button" onClick={retry}>다시 확인</button>
    </div>
    <AdminDoorHomeLink />
  </AdminDoor>;
  if (state === 'mfa') return <AdminMfa key={session.user.id} onVerified={async () => {
    // Verify uses the SDK to persist the new AAL2 session; recheck server authority.
    await supabase.auth.getSession();
    retry();
  }} />;
  return children;
}
