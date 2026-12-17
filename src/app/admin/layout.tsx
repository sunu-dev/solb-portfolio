'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import AdminMfa from '@/components/admin/AdminMfa';
import ui from '@/components/ui/AppUI.module.css';
import styles from './layout.module.css';
import { readAdminState, type AdminCheckState as CheckState } from '@/lib/adminCheck';

const SLOW_NOTICE_MS = 5_000;

function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return <main className={styles.notice}><section className={styles.card} aria-live="polite">
    <p className={styles.eyebrow}>주비 관리자</p>
    <h1 className={styles.title}>{title}</h1>
    {children}
  </section></main>;
}

/** Children never mount (or fetch privileged data) before the server confirms AAL2. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { session, loading, signInWithKakao } = useAuth();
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

  if (loading || (token && !state)) return <Notice title="관리자 계정을 확인하고 있어요">
    <p className={styles.body}>{slow ? '서버 응답이 평소보다 느려요. 실패하면 자동으로 다시 확인하고 있어요.' : '잠시만 기다려 주세요.'}</p>
  </Notice>;
  if (!token || state === 'denied') return <Notice title={token ? '관리자 권한이 없는 계정이에요' : '관리자 로그인이 필요해요'}>
    <p className={styles.body}>{token ? '다른 계정으로 로그인했다면 로그아웃한 뒤 관리자 계정으로 다시 들어와 주세요.' : '관리자 카카오 계정으로 로그인하면 이 화면으로 돌아와요.'}</p>
    <div className={styles.actions}>
      {!token && <button className={ui.providerButton} type="button" onClick={() => void signInWithKakao('/admin')}>카카오로 관리자 로그인</button>}
      <Link className={styles.link} href="/">주비 홈으로</Link>
    </div>
  </Notice>;
  if (state === 'error') return <Notice title="관리자 확인이 늦어지고 있어요">
    <p className={styles.body}>서버가 응답하지 않아 세 번 확인했지만 끝나지 않았어요. DB가 느리거나 잠시 멈췄을 수 있어요. 조금 뒤에 다시 확인해 주세요.</p>
    <div className={styles.actions}>
      <button className={ui.primaryButton} type="button" onClick={retry}>다시 확인</button>
      <Link className={styles.link} href="/">주비 홈으로</Link>
    </div>
  </Notice>;
  if (state === 'mfa') return <AdminMfa key={session.user.id} onVerified={async () => {
    // Verify uses the SDK to persist the new AAL2 session; recheck server authority.
    await supabase.auth.getSession();
    retry();
  }} />;
  return children;
}
