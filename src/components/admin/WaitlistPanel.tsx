'use client';

import appUI from '../ui/AppUI.module.css';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { summarizeAdmitResults, type AdmitResult, type NotifyResult } from '@/lib/waitlistAdmin';

/**
 * 관리자 — 가입 대기 (2026-12-03).
 *
 * 초대 코드가 없는 사람이 남긴 대기 신청을 보고 '입장 허용'을 누른다. 서버가 1회용 초대 코드를 만들어
 * 그 계정에 바로 등록하고(정원·중복 규칙은 코드 입력과 같음), 알림을 켜 둔 기기가 있으면 알린다.
 * 불러오기·처리 실패는 빈 목록이나 성공으로 보이지 않게 그대로 알린다.
 */

interface WaitingItem { userId: string; requestedAt: string; devices: number | null }
interface AdmittedItem { userId: string; requestedAt: string; admittedAt: string; notifiedAt: string | null; notifyResult: NotifyResult | null }
interface WaitlistData {
  waiting: WaitingItem[];
  admitted: AdmittedItem[];
  seats: { used: number; max: number };
  serviceMode: string | null;
  inviteRequired: string | null;
}

const TIME = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' });
const MODE_LABEL: Record<string, string> = { beta: '베타', waitlist: '대기자', open: '오픈', maintenance: '점검' };
const NOTIFY_LABEL: Record<NotifyResult, string> = {
  sent: '입장 알림 보냄',
  no_device: '알림 기기 없음 — 다음에 들어오면 바로 시작해요',
  failed: '알림을 보내지 못함 — 다음에 들어오면 바로 시작해요',
  paused: '알림 일시 중지 중이라 보내지 않음',
};
const BATCH = 50;

const account = (userId: string) => `계정 ${userId.slice(0, 8)}`;
const devicesLabel = (devices: number | null) => devices === null ? '알림 기기 확인 못 함' : devices > 0 ? `알림 기기 ${devices}대` : '알림 기기 없음';

async function authHeader(): Promise<Record<string, string>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function WaitlistPanel() {
  const [data, setData] = useState<WaitlistData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/admin/waitlist', { headers: await authHeader(), cache: 'no-store' });
      const body = await response.json().catch(() => null) as (WaitlistData & { error?: string }) | null;
      if (!response.ok || !body || !Array.isArray(body.waiting) || !Array.isArray(body.admitted)) {
        throw new Error(body?.error || '가입 대기 목록을 불러오지 못했어요.');
      }
      setData(body);
    } catch (error) {
      setLoadError(error instanceof Error && error.message ? error.message : '가입 대기 목록을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const admit = async (userIds: string[], key: string) => {
    if (working || !userIds.length) return;
    setWorking(key);
    setMessage('');
    try {
      const response = await fetch('/api/admin/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...await authHeader() },
        body: JSON.stringify({ userIds }),
      });
      const body = await response.json().catch(() => null) as { results?: AdmitResult[]; error?: string } | null;
      if (!response.ok || !Array.isArray(body?.results)) throw new Error(body?.error || '입장을 허용하지 못했어요.');
      setMessage(summarizeAdmitResults(body.results));
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : '입장을 허용하지 못했어요.');
    } finally {
      setWorking(null);
      await load();
    }
  };

  const card = { background: 'var(--surface)', border: '1px solid var(--border-light)', borderRadius: 16, padding: 24, marginBottom: 24 } as const;
  const row = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
    padding: '10px 14px', background: 'var(--bg-subtle)', borderRadius: 10, border: '1px solid var(--border-light)',
  } as const;
  const note = { margin: '6px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--text-secondary)', wordBreak: 'keep-all' } as const;

  if (loading && !data) {
    return <div style={card}><p style={{ ...note, textAlign: 'center' }} aria-live="polite">불러오는 중...</p></div>;
  }
  if (!data) {
    return (
      <div style={card}>
        <p role="alert" style={{ ...note, color: 'var(--color-danger)' }}>{loadError}</p>
        <button className={appUI.secondaryButton} type="button" onClick={() => void load()} style={{ marginTop: 12 }}>다시 불러오기</button>
      </div>
    );
  }

  const openSignup = data.serviceMode === 'open' || (data.serviceMode === 'beta' && data.inviteRequired === 'false');
  const firstBatch = data.waiting.slice(0, BATCH).map(item => item.userId);

  return (
    <div>
      <div style={card}>
        <h3 className={appUI.groupTitle} style={{ marginBottom: 8 }}>가입 대기</h3>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
          대기 {data.waiting.length}명 · 베타 정원 {data.seats.max > 0 ? `${data.seats.used}/${data.seats.max}명` : `제한 없음(현재 ${data.seats.used}명)`}
          {data.serviceMode ? ` · 서비스 모드 ${MODE_LABEL[data.serviceMode] ?? data.serviceMode}` : ''}
        </p>
        <p style={note}>
          입장 허용을 누르면 1회용 초대 코드를 만들어 그 계정에 바로 등록해요. 정원이 차 있으면 허용되지 않아요.
          알림을 켜 둔 기기가 있으면 바로 알리고, 없으면 그 계정으로 다시 들어왔을 때 바로 시작해요.
        </p>
        {openSignup && (
          <p style={note}>
            지금은 초대 코드 없이 누구나 가입할 수 있어서, 대기 중인 분들도 다시 들어오면 바로 시작해요. 알림을 보내려면 입장 허용을 눌러주세요.
          </p>
        )}
        {loadError && <p role="alert" style={{ ...note, color: 'var(--color-danger)' }}>{loadError} 아래 목록은 마지막으로 불러온 내용이에요.</p>}
        {message && <p role="status" style={{ ...note, color: 'var(--text-primary)', fontWeight: 600 }}>{message}</p>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {firstBatch.length > 0 && (
            <button className={appUI.primaryButton} type="button" disabled={!!working}
              onClick={() => {
                if (!confirm(`대기 중인 ${firstBatch.length}명의 입장을 신청한 순서대로 허용할까요?`)) return;
                void admit(firstBatch, 'all');
              }}>
              {working === 'all' ? '허용하는 중...' : `대기 중 ${firstBatch.length}명 모두 입장 허용`}
            </button>
          )}
          <button className={appUI.secondaryButton} type="button" disabled={loading || !!working} onClick={() => void load()}>
            {loading ? '불러오는 중...' : '새로고침'}
          </button>
        </div>
        {data.waiting.length > BATCH && <p style={note}>한 번에 {BATCH}명까지 처리해요. 남은 분들은 다시 눌러주세요.</p>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          {data.waiting.length === 0
            ? <p style={note}>지금 대기 중인 분이 없어요.</p>
            : data.waiting.map(item => (
              <div key={item.userId} style={row}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{account(item.userId)}</div>
                  <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text-secondary)' }}>
                    {TIME.format(new Date(item.requestedAt))} 신청 · {devicesLabel(item.devices)}
                  </div>
                </div>
                <button className={appUI.secondaryButton} type="button" disabled={!!working}
                  onClick={() => void admit([item.userId], item.userId)}>
                  {working === item.userId ? '허용하는 중...' : '입장 허용'}
                </button>
              </div>
            ))}
        </div>
      </div>

      <div style={card}>
        <h3 className={appUI.groupTitle} style={{ marginBottom: 8 }}>최근 입장 허용</h3>
        {data.admitted.length === 0
          ? <p style={note}>아직 입장을 허용한 분이 없어요.</p>
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.admitted.map(item => (
                <div key={item.userId} style={row}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{account(item.userId)}</div>
                    <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text-secondary)' }}>
                      {TIME.format(new Date(item.admittedAt))} 허용 · {item.notifyResult ? NOTIFY_LABEL[item.notifyResult] : '다른 초대 코드로 먼저 가입함'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
