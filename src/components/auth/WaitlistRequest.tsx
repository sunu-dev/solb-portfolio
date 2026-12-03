'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { browserPushSupported, currentBrowserSubscription, enableBrowserPush } from '@/lib/browserPush';
import appUI from '../ui/AppUI.module.css';
import styles from './InviteGate.module.css';

/**
 * 초대 코드가 없는 사람의 가입 대기 신청 (2026-12-03).
 *
 * 사용자 결정: 초대 코드는 유지하며 운영하다가 나중에 없앤다. 그동안 코드가 없는 사람이 초대 코드 화면에서
 * 멈추지 않도록 대기 신청을 남기게 한다. 관리자가 입장을 허용하면 이 계정으로 다시 들어왔을 때 바로 시작한다.
 * 연락처는 받지 않는다. 원하면 이 기기에서 푸시를 켜 입장 알림을 받는다(아이폰은 홈 화면에 추가해야 받는다).
 * 저장이 확인된 뒤에만 '신청했어요'라고 말한다.
 */

type WaitlistState = { requested: boolean; requestedAt: string | null; admitted: boolean };
type PushState = 'checking' | 'unsupported' | 'denied' | 'off' | 'on';

const DAY = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });

function parseState(data: unknown): WaitlistState | null {
  const body = data as Partial<WaitlistState> | null;
  if (!body || typeof body.requested !== 'boolean' || typeof body.admitted !== 'boolean') return null;
  return { requested: body.requested, admitted: body.admitted, requestedAt: typeof body.requestedAt === 'string' ? body.requestedAt : null };
}

export default function WaitlistRequest({ userId, onAdmitted }: { userId: string; onAdmitted: () => void }) {
  const [state, setState] = useState<WaitlistState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [push, setPush] = useState<PushState>('checking');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');

  const call = useCallback(async (method: 'GET' | 'POST' | 'DELETE', signal?: AbortSignal): Promise<WaitlistState> => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token || session.user.id !== userId) throw new Error('로그인 상태를 확인할 수 없어요. 다시 로그인해주세요.');
    const response = await fetch('/api/me/waitlist', {
      method, headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal,
    });
    const data = await response.json().catch(() => null) as { error?: unknown } | null;
    const parsed = response.ok ? parseState(data) : null;
    if (!parsed) throw new Error(typeof data?.error === 'string' ? data.error : '');
    return parsed;
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    void call('GET', controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setState(next);
      setLoadFailed(false);
    }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [call, attempt]);

  useEffect(() => {
    let active = true;
    if (!browserPushSupported()) {
      Promise.resolve().then(() => { if (active) setPush('unsupported'); });
      return () => { active = false; };
    }
    if (Notification.permission === 'denied') {
      Promise.resolve().then(() => { if (active) setPush('denied'); });
      return () => { active = false; };
    }
    void currentBrowserSubscription().then(subscription => {
      if (active) setPush(subscription && Notification.permission === 'granted' ? 'on' : 'off');
    });
    return () => { active = false; };
  }, []);

  const change = async (method: 'POST' | 'DELETE') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setState(await call(method));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(message || (method === 'POST'
        ? '대기 신청을 저장하지 못했어요. 연결을 확인하고 다시 시도해주세요.'
        : '대기 신청을 취소하지 못했어요. 잠시 후 다시 시도해주세요.'));
    } finally {
      setBusy(false);
    }
  };

  const turnOnPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = session?.access_token && session.user.id === userId ? await enableBrowserPush(session.access_token) : 'failed';
      if (result === 'subscribed') setPush('on');
      else if (result === 'denied') setPush('denied');
      else if (result === 'unsupported') setPush('unsupported');
      else setPushError('알림을 켜지 못했어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setPushBusy(false);
    }
  };

  if (loadFailed && !state) {
    return (
      <div className={styles.wait}>
        <p className={styles.error} role="alert">대기 신청 상태를 확인하지 못했어요.</p>
        <button className={appUI.secondaryButton} type="button" onClick={() => setAttempt(value => value + 1)}>다시 확인하기</button>
      </div>
    );
  }
  if (!state) return <p className={styles.waitHint} aria-live="polite">대기 신청 상태를 확인하고 있어요.</p>;

  if (state.admitted) {
    return (
      <div className={styles.wait}>
        <p className={styles.waitDone}><Check size={16} aria-hidden="true" />입장이 허용됐어요. 이제 바로 시작할 수 있어요.</p>
        <button className={styles.submit} type="button" onClick={onAdmitted}>주비 시작하기</button>
      </div>
    );
  }

  if (!state.requested) {
    return (
      <div className={styles.wait}>
        <h2 className={styles.waitTitle}>초대 코드가 없을 때</h2>
        <p>대기 신청을 남기면 차례가 됐을 때 입장을 열어드려요. 주비를 쓰는 지인에게 초대 코드를 받아도 바로 시작할 수 있어요.</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <button className={appUI.secondaryButton} type="button" onClick={() => void change('POST')} disabled={busy}>
          {busy ? '신청하는 중…' : '대기 신청하기'}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.wait}>
      <p className={styles.waitDone} role="status">
        <Check size={16} aria-hidden="true" />대기 신청을 받았어요{state.requestedAt ? ` · ${DAY.format(new Date(state.requestedAt))}` : ''}
      </p>
      <p>입장이 열리면 이 카카오 계정으로 다시 들어왔을 때 바로 시작할 수 있어요.</p>
      {push === 'on' && <p className={styles.waitDone}><Bell size={16} aria-hidden="true" />입장이 열리면 이 기기로 알려드릴게요.</p>}
      {push === 'off' && <>
        <button className={appUI.secondaryButton} type="button" onClick={() => void turnOnPush()} disabled={pushBusy}>
          {pushBusy ? '알림을 켜는 중…' : '입장이 열리면 이 기기로 알림 받기'}
        </button>
        {pushError && <p className={styles.error} role="alert">{pushError}</p>}
      </>}
      {push === 'denied' && <p className={styles.waitHint}>이 브라우저는 알림이 꺼져 있어요. 알림을 받으려면 브라우저 설정에서 허용해주세요.</p>}
      {push === 'unsupported' && <p className={styles.waitHint}>이 브라우저에서는 알림을 받을 수 없어요. 아이폰은 홈 화면에 추가하면 받을 수 있어요.</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={`${appUI.textButton} ${styles.secondary}`} type="button" onClick={() => void change('DELETE')} disabled={busy}>
        {busy ? '취소하는 중…' : '대기 신청 취소'}
      </button>
    </div>
  );
}
