'use client';

import appUI from '../ui/AppUI.module.css';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

/**
 * 관리자 — 이용자가 보낸 오류·개선 요청 (2026-12-06).
 * 도움말 '오류·개선 요청 보내기'로 온 글을 최근 순으로 읽고, 처리했으면 '처리함'으로 표시한다.
 * 불러오기·상태 변경 실패는 빈 목록이나 성공처럼 보이지 않게 그대로 알린다.
 */
interface Report {
  id: string;
  createdAt: string;
  account: string | null;
  category: 'bug' | 'feedback' | 'praise';
  page: string | null;
  message: string;
  status: 'open' | 'resolved';
}

const TIME = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' });
const CATEGORY: Record<Report['category'], string> = { feedback: '개선 요청', bug: '오류 제보', praise: '좋았던 점' };

async function authHeader(): Promise<Record<string, string>> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function ReportsPanel() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const [working, setWorking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/reports', { headers: await authHeader(), cache: 'no-store' });
      const body = await response.json().catch(() => null) as { reports?: Report[]; error?: string } | null;
      if (!response.ok || !Array.isArray(body?.reports)) throw new Error(body?.error || '의견·신고를 불러오지 못했어요.');
      setReports(body.reports);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : '의견·신고를 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const setStatus = async (report: Report, status: Report['status']) => {
    if (working) return;
    setWorking(report.id);
    setError('');
    try {
      const response = await fetch('/api/admin/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...await authHeader() },
        body: JSON.stringify({ id: report.id, status }),
      });
      if (!response.ok) throw new Error('상태를 바꾸지 못했어요. 바뀌지 않았으니 다시 눌러주세요.');
      setReports(current => current?.map(item => item.id === report.id ? { ...item, status } : item) ?? current);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '상태를 바꾸지 못했어요.');
    } finally {
      setWorking(null);
    }
  };

  const card = { background: 'var(--surface)', border: '1px solid var(--border-light)', borderRadius: 16, padding: 24 } as const;
  const note = { margin: '6px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--text-secondary)', wordBreak: 'keep-all' } as const;
  const open = reports?.filter(report => report.status === 'open') ?? [];
  const shown = (reports ?? []).filter(report => showResolved || report.status === 'open');

  return (
    <div style={card}>
      <h3 className={appUI.groupTitle} style={{ marginBottom: 8 }}>의견·신고</h3>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
        {reports ? `처리 전 ${open.length}건 · 최근 ${reports.length}건` : '불러오는 중...'}
      </p>
      <p style={note}>도움말의 ‘오류·개선 요청 보내기’로 온 글이에요. 답장은 이용자가 메일을 보낸 경우에만 할 수 있어요.</p>
      {error && <p role="alert" style={{ ...note, color: 'var(--color-danger)' }}>{error}{reports ? ' 아래 목록은 마지막으로 불러온 내용이에요.' : ''}</p>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        <button className={appUI.secondaryButton} type="button" aria-pressed={showResolved} onClick={() => setShowResolved(value => !value)}>
          {showResolved ? '처리 전만 보기' : '처리한 글도 보기'}
        </button>
        <button className={appUI.secondaryButton} type="button" disabled={loading} onClick={() => void load()}>
          {loading ? '불러오는 중...' : '새로고침'}
        </button>
      </div>

      {reports && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          {shown.length === 0
            ? <p style={note}>{showResolved ? '아직 받은 글이 없어요.' : '처리 전인 글이 없어요.'}</p>
            : shown.map(report => (
              <article key={report.id} style={{ padding: '12px 14px', background: 'var(--bg-subtle)', borderRadius: 10, border: '1px solid var(--border-light)', opacity: report.status === 'resolved' ? 0.6 : 1 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {CATEGORY[report.category]} · {TIME.format(new Date(report.createdAt))}
                  {report.page ? ` · ${report.page}` : ''} · {report.account ? `계정 ${report.account}` : '비로그인'}
                  {report.status === 'resolved' ? ' · 처리함' : ''}
                </div>
                <p style={{ margin: '6px 0 10px', fontSize: 14, lineHeight: 1.7, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{report.message}</p>
                <button className={appUI.secondaryButton} type="button" disabled={!!working}
                  onClick={() => void setStatus(report, report.status === 'open' ? 'resolved' : 'open')}>
                  {working === report.id ? '바꾸는 중...' : report.status === 'open' ? '처리함으로 표시' : '처리 전으로 되돌리기'}
                </button>
              </article>
            ))}
        </div>
      )}
    </div>
  );
}
