'use client';

import appUI from '../../components/ui/AppUI.module.css';

import UsagePanel from '@/components/admin/UsagePanel';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronDown,
  Gauge,
  Circle,
  Hourglass,
  MessageSquareText,
  LibraryBig,
  SearchCheck,
  Settings,
  Ticket,
  TriangleAlert,
  WalletCards,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import ApiStatsPanel from '@/components/admin/ApiStatsPanel';
import ListingsPanel from '@/components/admin/ListingsPanel';
import AiAuditPanel from '@/components/admin/AiAuditPanel';
import AssistantQualityPanel from '@/components/admin/AssistantQualityPanel';
import ProReadinessPanel from '@/components/admin/ProReadinessPanel';
import WaitlistPanel from '@/components/admin/WaitlistPanel';
import ReportsPanel from '@/components/admin/ReportsPanel';
import { isCodeExpired, isCodeUsable } from '@/lib/adminCodes';
import styles from './page.module.css';


interface AiBudgetView { enabled: boolean; allowed: boolean; budgetUsd: number; stopAtUsd: number; spentUsd: number; reason: 'budget_reached' | 'ledger_unavailable' | null }
interface UserAiUsage { user_id: string; count: number }

interface Stats {
  totalUsers: number;
  todayActiveUsers: number;
  totalAiCalls: number;
  todayAiCalls: number;
  todayChokCalls: number;
  topStocks: { symbol: string; count: number }[];
  recentLogs: { action: string; symbol: string; created_at: string }[];
  aiBudget: AiBudgetView;
  userAiUsage: UserAiUsage[];
  limits: { guest: number; user: number; total: number };
}

// ── UI 헬퍼 ──────────────────────────────────────────────────────────────────

function StatCard({ label, value, unit, color }: { label: string; value: number; unit: string; color: string }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 700, color }}>
        {value.toLocaleString()}
        <span style={{ fontSize: 14, fontWeight: 400, color: 'var(--text-secondary)', marginLeft: 4 }}>{unit}</span>
      </div>
    </div>
  );
}

function QuotaBar({ label, used, total, color, unit }: { label: string; used: number; total: number; color: string; unit?: '$' }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const barColor = pct >= 90 ? '#EF4452' : pct >= 70 ? '#FF9500' : color;
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{label}</span>
        <span style={{ fontSize: 13, color: barColor, fontWeight: 700 }}>
          {unit === '$' ? `$${used.toFixed(2)} / $${total.toFixed(2)}` : `${used.toLocaleString()} / ${total.toLocaleString()} RPD`} ({pct}%)
        </span>
      </div>
      <div style={{ height: 8, background: 'var(--bg-subtle)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: barColor, borderRadius: 4, transition: 'width 0.4s' }} />
      </div>
    </div>
  );
}

// ── 메인 컴포넌트 ────────────────────────────────────────────────────────────
// 2026-12-17 개편(사용자 선택 A안): 관리자 확인은 layout.tsx가 한 번만 한다(예전에는 이 화면이 /api/me/admin을 한 번 더 불렀다).
// 제목·메뉴·상태 줄은 바로 그리고, 각 화면은 자기 자료를 따로 불러온다. 예전에는 통계(overview)가 끝나야 메뉴까지 보였고,
// 통계 하나만 실패해도 화면 전체가 '통계를 불러올 수 없어요'였다.

type AdminTab = 'today' | 'quality' | 'usage' | 'stats' | 'growth' | 'api' | 'audit' | 'listings' | 'codes' | 'waitlist' | 'reports' | 'config' | 'pro';

const ADMIN_GROUPS = [
  { id: 'today', label: '오늘', tabs: [
    { id: 'today', label: '한눈에 보기', Icon: Gauge },
    { id: 'stats', label: '누적 통계', Icon: BarChart3 },
  ] },
  { id: 'people', label: '이용자', tabs: [
    { id: 'usage', label: '이용 현황', Icon: Activity },
    { id: 'growth', label: '성장', Icon: ChartNoAxesCombined },
    { id: 'reports', label: '의견·신고', Icon: MessageSquareText },
    { id: 'waitlist', label: '가입 대기', Icon: Hourglass },
    { id: 'codes', label: '초대 코드', Icon: Ticket },
  ] },
  { id: 'ai', label: 'AI', tabs: [
    { id: 'quality', label: '답변 개선', Icon: SearchCheck },
    { id: 'audit', label: 'AI 감사', Icon: SearchCheck },
    { id: 'api', label: 'API 관측', Icon: Activity },
  ] },
  { id: 'ops', label: '운영', tabs: [
    { id: 'listings', label: '신규 상장', Icon: LibraryBig },
    { id: 'config', label: '서비스 설정', Icon: Settings },
    { id: 'pro', label: 'PRO 준비', Icon: WalletCards },
  ] },
] satisfies { id: string; label: string; tabs: { id: AdminTab; label: string; Icon: typeof BarChart3 }[] }[];

interface TodaySummary {
  day: string; at: string; failed: string[];
  signups: { today: number; yesterday: number; total: number } | null;
  visitors: { today: number; members: number } | null;
  ai: { today: number; guests: number; topSymbols: { symbol: string; count: number }[] } | null;
  service: { mode: string | null; dbLatencyMs: number } | null;
  todo: { reports: number; quality: number; waitlist: number; listings: number } | null;
  budget: AiBudgetView | null;
}

async function adminFetch(path: string) {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error('missing_session');
  const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`status_${response.status}`);
  return response.json();
}

const SERVICE_MODE_LABEL: Record<string, string> = { open: '가입 열림', beta: '초대 코드 필요', waitlist: '대기 명단', maintenance: '점검 중' };

function StatusPills({ today, state }: { today: TodaySummary | null; state: 'loading' | 'ready' | 'error' }) {
  if (state === 'loading' && !today) return <div className={styles.status}><span className={styles.pill} data-tone="muted">상태 확인 중</span></div>;
  if (!today) return <div className={styles.status}><span className={styles.pill} data-tone="bad">상태를 확인하지 못했어요</span></div>;
  const mode = today.service?.mode;
  const latency = today.service?.dbLatencyMs;
  const budget = today.budget;
  const pct = budget?.enabled && budget.stopAtUsd > 0 ? Math.round(budget.spentUsd / budget.stopAtUsd * 100) : null;
  return <div className={styles.status} aria-label="서비스 상태">
    {mode ? <span className={styles.pill} data-tone={mode === 'open' ? 'good' : mode === 'maintenance' ? 'bad' : 'warn'}>{SERVICE_MODE_LABEL[mode] ?? mode}</span>
      : <span className={styles.pill} data-tone="bad">가입 상태 확인 실패</span>}
    {!budget ? <span className={styles.pill} data-tone="bad">AI 비용 확인 실패</span>
      : budget.reason === 'ledger_unavailable' ? <span className={styles.pill} data-tone="bad">AI 멈춤 · 비용 장부 확인 실패</span>
      : !budget.allowed ? <span className={styles.pill} data-tone="bad">AI 멈춤 · 월 한도</span>
      : <span className={styles.pill} data-tone={pct !== null && pct >= 90 ? 'warn' : 'good'}>AI 정상{pct !== null ? ` · ${pct}%` : ''}</span>}
    {typeof latency === 'number'
      ? <span className={styles.pill} data-tone={latency >= 1500 ? 'bad' : latency >= 600 ? 'warn' : 'good'}>DB {latency >= 1500 ? '느림' : latency >= 600 ? '조금 느림' : '정상'} · {latency < 1000 ? `${Math.round(latency)}ms` : `${(latency / 1000).toFixed(1)}초`}</span>
      : <span className={styles.pill} data-tone="bad">DB 응답 없음</span>}
  </div>;
}

export default function AdminPage() {
  const { user, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('today');
  const [today, setToday] = useState<TodaySummary | null>(null);
  const [todayState, setTodayState] = useState<'loading' | 'ready' | 'error'>('loading');
  const accountName = user?.user_metadata?.full_name || user?.user_metadata?.name || '관리자';
  const activeGroup = ADMIN_GROUPS.find(group => group.tabs.some(tab => tab.id === activeTab)) ?? ADMIN_GROUPS[0];

  const loadToday = useCallback(async () => {
    setTodayState('loading');
    try { setToday(await adminFetch('/api/admin/today') as TodaySummary); setTodayState('ready'); }
    catch { setTodayState('error'); }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void loadToday(), 0);
    // 열어 둔 채로 보면 1분마다 다시 읽는다. 화면이 뒤에 있으면 쉬어서 DB를 깨우지 않는다.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void loadToday(); }, 60_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadToday]);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <h1 className={appUI.pageTitle} style={{ color: 'var(--text-primary)', margin: 0 }}>주비 관리자</h1>
          <StatusPills today={today} state={todayState} />
        </div>
        <div className={styles.accountActions}>
          <span className={styles.accountIdentity}>{accountName}</span>
          <button className={appUI.secondaryButton} type="button" onClick={() => void signOut()}>로그아웃</button>
        </div>
      </header>

      <div className={styles.body}>
        <nav className={styles.side} aria-label="관리자 메뉴">
          {ADMIN_GROUPS.map(group => <div key={group.id} className={styles.sideGroup}>
            <p className={styles.sideLabel}>{group.label}</p>
            {group.tabs.map(({ id, label, Icon }) => <button key={id} type="button" className={styles.sideItem} aria-current={activeTab === id ? 'page' : undefined} onClick={() => setActiveTab(id)}>
              <Icon size={15} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span>{badgeFor(id, today) > 0 && <span className={styles.count}>{badgeFor(id, today)}</span>}
            </button>)}
          </div>)}
        </nav>

        <div className={styles.mobileNav}>
          <div className={styles.groups} role="group" aria-label="관리자 메뉴 묶음">
            {ADMIN_GROUPS.map(group => <button key={group.id} type="button" aria-pressed={activeGroup.id === group.id} onClick={() => setActiveTab(group.tabs[0].id)}>{group.label}</button>)}
          </div>
          <div className={styles.subTabs} role="group" aria-label={`${activeGroup.label} 메뉴`}>
            {activeGroup.tabs.map(({ id, label }) => <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}>
              {label}{badgeFor(id, today) > 0 && <span className={styles.count}>{badgeFor(id, today)}</span>}
            </button>)}
          </div>
        </div>

        <main className={styles.main}>
          {activeTab === 'today' && <TodayPanel today={today} state={todayState} onRefresh={() => void loadToday()} onGo={setActiveTab} />}
          {activeTab === 'stats' && <StatsPanel />}
          {activeTab === 'usage' && <UsagePanel />}
          {activeTab === 'growth' && <GrowthPanel />}
          {activeTab === 'api' && <ApiStatsPanel />}
          {activeTab === 'quality' && <AssistantQualityPanel />}
          {activeTab === 'audit' && <AiAuditPanel />}
          {activeTab === 'listings' && <ListingsPanel />}
          {activeTab === 'codes' && <CodesPanel />}
          {activeTab === 'waitlist' && <WaitlistPanel />}
          {activeTab === 'reports' && <ReportsPanel />}
          {activeTab === 'config' && <ConfigPanel />}
          {activeTab === 'pro' && <ProReadinessPanel />}
        </main>
      </div>
    </div>
  );
}

function badgeFor(tab: AdminTab, today: TodaySummary | null): number {
  const todo = today?.todo;
  if (!todo) return 0;
  return tab === 'reports' ? todo.reports : tab === 'quality' ? todo.quality : tab === 'waitlist' ? todo.waitlist : tab === 'listings' ? todo.listings : 0;
}

function Tile({ label, value, note, children }: { label: string; value: string; note?: string; children?: React.ReactNode }) {
  return <div className={styles.tile}><span className={styles.tileLabel}>{label}</span><b className={styles.tileValue}>{value}</b>{children}{note && <span className={styles.tileNote}>{note}</span>}</div>;
}

function TodayPanel({ today, state, onRefresh, onGo }: { today: TodaySummary | null; state: 'loading' | 'ready' | 'error'; onRefresh: () => void; onGo: (tab: AdminTab) => void }) {
  const at = today ? new Date(today.at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }) : null;
  const missing = (value: unknown) => value === null || value === undefined;
  const budget = today?.budget;
  const pct = budget?.enabled && budget.stopAtUsd > 0 ? Math.min(100, Math.round(budget.spentUsd / budget.stopAtUsd * 100)) : 0;
  const todoRows: { tab: AdminTab; label: string; value: number | undefined }[] = [
    { tab: 'reports', label: '새 의견·신고', value: today?.todo?.reports },
    { tab: 'waitlist', label: '가입 대기', value: today?.todo?.waitlist },
    { tab: 'listings', label: '신규 상장 후보 검수', value: today?.todo?.listings },
    { tab: 'quality', label: '답변 개선 요청', value: today?.todo?.quality },
  ];
  return <section aria-labelledby="admin-today-title" className={styles.panel}>
    <div className={styles.panelHead}>
      <div><h2 id="admin-today-title" className={styles.panelTitle}>오늘 한눈에</h2>
        <p className={styles.panelNote}>{at ? `${at} 기준 · 1분마다 새로 읽어요` : state === 'error' ? '불러오지 못했어요' : '불러오는 중'}</p></div>
      <button className={appUI.secondaryButton} type="button" onClick={onRefresh} disabled={state === 'loading'}>{state === 'loading' ? '읽는 중' : '새로고침'}</button>
    </div>
    {state === 'error' && !today && <p className={styles.inlineError} role="alert">오늘 상황을 불러오지 못했어요. DB가 느리거나 멈췄을 수 있어요. 새로고침을 눌러 다시 시도해 주세요.</p>}
    {today && today.failed.length > 0 && <p className={styles.inlineWarn} role="status">일부 항목을 읽지 못했어요({today.failed.length}개). 나머지는 그대로 보여요.</p>}
    <div className={styles.tiles}>
      <Tile label="새 가입" value={!today ? '…' : missing(today.signups) ? '—' : `${today.signups!.today}명`} note={today?.signups ? `어제 ${today.signups.yesterday}명 · 전체 ${today.signups.total}명` : undefined} />
      <Tile label="방문자" value={!today ? '…' : missing(today.visitors) ? '—' : `${today.visitors!.today}명`} note={today?.visitors ? `로그인 ${today.visitors.members}명 · 유입 경로는 Vercel Analytics` : undefined} />
      <Tile label="AI 질문" value={!today ? '…' : missing(today.ai) ? '—' : `${today.ai!.today}건`} note={today?.ai ? `비로그인 ${today.ai.guests}건` : undefined} />
      <Tile label="AI 비용 (이번 달)" value={!today ? '…' : !budget ? '—' : !budget.enabled ? '한도 없음' : `$${budget.spentUsd.toFixed(2)}`}
        note={budget?.enabled ? `멈춤 기준 $${budget.stopAtUsd.toFixed(2)}${!budget.allowed ? ' · 지금 멈춤' : ''}` : undefined}>
        {budget?.enabled && <span className={styles.bar} aria-hidden="true"><i style={{ width: `${pct}%` }} data-tone={pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'good'} /></span>}
      </Tile>
    </div>
    <div className={styles.twoCols}>
      <div className={styles.card}>
        <h3 className={styles.cardTitle}>확인할 일</h3>
        {!today?.todo ? <p className={styles.panelNote}>{today ? '확인할 일을 읽지 못했어요.' : '불러오는 중'}</p>
          : <ul className={styles.todo}>{todoRows.map(row => <li key={row.tab}>
            <button type="button" onClick={() => onGo(row.tab)}><span>{row.label}</span>{row.value ? <span className={styles.count}>{row.value}</span> : <span className={styles.zero}>0</span>}</button>
          </li>)}</ul>}
      </div>
      <div className={styles.card}>
        <h3 className={styles.cardTitle}>많이 물어본 종목 (오늘)</h3>
        {!today?.ai ? <p className={styles.panelNote}>{today ? '읽지 못했어요.' : '불러오는 중'}</p>
          : today.ai.topSymbols.length === 0 ? <p className={styles.panelNote}>아직 없어요.</p>
          : <ol className={styles.rank}>{today.ai.topSymbols.map(item => <li key={item.symbol}><span>{item.symbol}</span><b>{item.count}건</b></li>)}</ol>}
      </div>
    </div>
  </section>;
}

function StatsPanel() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const load = useCallback(async () => {
    setState('loading');
    try { setStats(await adminFetch('/api/admin/overview') as Stats); setState('ready'); }
    catch { setState('error'); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  if (!stats) return <section className={styles.panel}>
    {state === 'error' ? <p className={styles.inlineError} role="alert">누적 통계를 불러오지 못했어요. <button className={appUI.secondaryButton} type="button" onClick={() => void load()}>다시 불러오기</button></p>
      : <p className={styles.panelNote}>누적 통계를 불러오는 중</p>}
  </section>;
  const budget = stats.aiBudget;
  const quotaWarnPct = budget.enabled && budget.stopAtUsd > 0 ? Math.round((budget.spentUsd / budget.stopAtUsd) * 100) : 0;
  return <section className={styles.panel}>
    <div className={styles.panelHead}>
      <h2 className={styles.panelTitle}>누적 통계</h2>
      <button className={appUI.secondaryButton} type="button" onClick={() => void load()} disabled={state === 'loading'}>{state === 'loading' ? '읽는 중' : '새로고침'}</button>
    </div>
      {/* 쿼터 경고 배너 */}
      {quotaWarnPct >= 70 && (
        <div style={{
          background: quotaWarnPct >= 90 ? 'rgba(239,68,82,0.08)' : 'rgba(255,149,0,0.08)',
          border: `1px solid ${quotaWarnPct >= 90 ? 'rgba(239,68,82,0.2)' : 'rgba(255,149,0,0.2)'}`,
          borderRadius: 12, padding: '12px 16px', marginBottom: 24,
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" color={quotaWarnPct >= 90 ? '#EF4452' : '#FF9500'} />
          <span style={{ fontSize: 13, fontWeight: 600, color: quotaWarnPct >= 90 ? '#EF4452' : '#FF9500' }}>
            이번 달 AI 비용이 멈춤 기준의 {quotaWarnPct}% — {quotaWarnPct >= 100 ? 'AI 기능이 멈춘 상태예요' : quotaWarnPct >= 90 ? '곧 AI 기능이 멈춰요' : '주의 필요'}
          </span>
        </div>
      )}

      {/* 요약 카드 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 16, marginBottom: 16 }}>
        <StatCard label="총 가입자" value={stats.totalUsers} unit="명" color="#3182F6" />
        <StatCard label="총 AI 분석 누적" value={stats.totalAiCalls} unit="회" color="#AF52DE" />
        <StatCard label="오늘 AI 사용 회원" value={stats.todayActiveUsers} unit="명" color="#00C6BE" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 16, marginBottom: 32 }}>
        <StatCard label="오늘 AI 분석 (클릭)" value={stats.todayAiCalls} unit="회" color="#FF9500" />
        <StatCard label="오늘 시장 관찰판 갱신" value={stats.todayChokCalls} unit="회" color="#34C759" />
      </div>

      {/* Gemini 쿼터 + 한도 설정 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 24, marginBottom: 24 }}>

        {/* 이번 달 AI 비용 — 멈춤 기준(월 한도의 95%)에 닿으면 모든 AI 기능이 '이용자가 몰려 잠시 멈췄어요'로 멈춘다 */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 20, color: 'var(--text-primary)' }}>이번 달 AI 비용</h3>
          {!budget.enabled ? <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>월 한도가 설정되지 않았어요(AI_MONTHLY_BUDGET_USD).</p>
            : budget.reason === 'ledger_unavailable' ? <p style={{ fontSize: 13, color: '#EF4452' }}>비용 장부를 읽지 못했어요. AI 기능은 안전을 위해 멈춘 상태예요.</p>
            : <>
              <QuotaBar label="멈춤 기준까지" used={budget.spentUsd} total={budget.stopAtUsd} color="#3182F6" unit="$" />
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                사용 ${budget.spentUsd.toFixed(2)} · 월 한도 ${budget.budgetUsd.toFixed(2)} · 멈춤 기준 ${budget.stopAtUsd.toFixed(2)}{!budget.allowed ? ' · 지금 멈춘 상태' : ''}
              </p>
              <p style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 8 }}>* 한도는 Vercel 환경변수 AI_MONTHLY_BUDGET_USD에서 바꿔요. 다음 달 1일(한국시간)에 다시 열려요.</p>
            </>}
        </div>

        {/* AI 한도 현황 */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 20, color: 'var(--text-primary)' }}>AI 분석 한도 설정</h3>
          {[
            { label: '비로그인 유저', key: 'guest', value: stats.limits.guest, unit: '회/일' },
            { label: '로그인 유저', key: 'user', value: stats.limits.user, unit: '회/일' },
            { label: '전체 일일 한도', key: 'total', value: stats.limits.total, unit: '회/일' },
          ].map(item => (
            <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #F7F8FA' }}>
              <span style={{ fontSize: 13, color: 'var(--text-body)' }}>{item.label}</span>
              <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                {item.value}<span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 2 }}>{item.unit}</span>
              </span>
            </div>
          ))}
          <p style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 16 }}>
            Vercel 환경변수에서 변경<br />
            AI_DAILY_LIMIT_GUEST / AI_DAILY_LIMIT_USER / AI_DAILY_LIMIT_TOTAL
          </p>
        </div>
      </div>

      {/* 유저별 AI 사용량 + 인기 종목 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 24, marginBottom: 24 }}>

        {/* 유저별 오늘 AI 사용량 */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>유저별 AI 사용량 (오늘)</h3>
          {stats.userAiUsage.length > 0 ? stats.userAiUsage.map((u, i) => (
            <div key={u.user_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 0', borderTop: i > 0 ? '1px solid #F7F8FA' : 'none' }}>
              <span style={{ fontSize: 13, color: 'var(--text-body)', fontFamily: 'monospace' }}>
                {u.user_id.slice(0, 8)}…
              </span>
              <span style={{ fontSize: 14, fontWeight: 700, color: u.count >= stats.limits.user ? '#EF4452' : '#3182F6' }}>
                {u.count}회
              </span>
            </div>
          )) : (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '20px 0', textAlign: 'center' }}>오늘 AI 사용 없음</div>
          )}
        </div>

        {/* 인기 분석 종목 */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>인기 분석 종목 TOP 10</h3>
          {stats.topStocks.length > 0 ? stats.topStocks.map((s, i) => (
            <div key={s.symbol} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderTop: i > 0 ? '1px solid #F7F8FA' : 'none' }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{i + 1}. {s.symbol}</span>
              <span style={{ fontSize: 13, color: '#3182F6', fontWeight: 600 }}>{s.count}회</span>
            </div>
          )) : (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '20px 0', textAlign: 'center' }}>아직 데이터가 없어요</div>
          )}
        </div>
      </div>

      {/* 최근 활동 */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
        <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>최근 활동</h3>
        {stats.recentLogs.length > 0 ? stats.recentLogs.map((log, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: i > 0 ? '1px solid #F7F8FA' : 'none' }}>
            <div>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{log.action}</span>
              {log.symbol && <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 8 }}>{log.symbol}</span>}
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {new Date(log.created_at).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        )) : (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '20px 0', textAlign: 'center' }}>아직 활동 내역이 없어요</div>
        )}
      </div>

  </section>;
}

// ── 코드 관리 패널 ────────────────────────────────────────────────────────────

interface ManagedCode {
  code: string;
  type: string;
  use_count: number;
  max_uses: number | null;
  is_active: boolean;
  created_at: string;
  created_by: string | null;
  description: string | null;
  expires_at?: string | null;
  code_uses?: { used_by: string | null; used_at: string; context: string | null }[];
  metadata?: {
    batch_id?: string;
    batch_index?: number;
    batch_total?: number;
    batch_size?: number;
  } | null;
}

function CodesPanel() {
  const [type, setType] = useState('invite');
  const [count, setCount] = useState(10);
  const [maxUses, setMaxUses] = useState(1);
  const [expiresAt, setExpiresAt] = useState('');
  const [description, setDescription] = useState('');
  const [generating, setGenerating] = useState(false);
  const [codes, setCodes] = useState<ManagedCode[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [filterType, setFilterType] = useState('invite');
  const [copied, setCopied] = useState('');
  // 불러오기 실패를 빈 목록으로, 복사·저장 실패를 성공으로 보이지 않게 한다(재확인 O-12).
  const [codesError, setCodesError] = useState('');
  const [notice, setNotice] = useState('');

  const getToken = async () => {
    const { supabase: sb } = await import('@/lib/supabase');
    return (await sb.auth.getSession()).data.session?.access_token ?? '';
  };

  const loadCodes = async (t: string) => {
    setLoadingCodes(true);
    setCodesError('');
    try {
      const token = await getToken();
      const res = await fetch(`/api/codes/generate?type=${t}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null) as { codes?: ManagedCode[] } | null;
      if (!res.ok || !Array.isArray(data?.codes)) throw new Error('load failed');
      setCodes(data.codes);
    } catch {
      setCodes([]);
      setCodesError('코드 목록을 불러오지 못했어요. 목록이 비어 보여도 코드가 없는 게 아닐 수 있어요.');
    } finally {
      setLoadingCodes(false);
    }
  };

  const copyText = async (text: string, key: string, duration = 2000) => {
    setNotice('');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), duration);
    } catch {
      setNotice('복사하지 못했어요. 브라우저가 클립보드 사용을 막았을 수 있어요.');
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCodes('invite'), 0);
    return () => window.clearTimeout(timer);
    // 코드 탭을 처음 열 때 한 번만 최신 목록을 가져온다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/codes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ type, count, max_uses: maxUses, expires_at: expiresAt || null, description }),
      });
      const data = await res.json().catch(() => null) as { success?: boolean; codes?: unknown[]; error?: string } | null;
      if (res.ok && data?.success && Array.isArray(data.codes)) {
        alert(`${data.codes.length}개 코드 생성 완료`);
        setFilterType(type);
        await loadCodes(type);
      } else {
        alert('오류: ' + (data?.error || '코드를 생성하지 못했어요.'));
      }
    } catch {
      alert('오류: 코드를 생성하지 못했어요. 연결을 확인해주세요.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateInviteBatches = async () => {
    setGenerating(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/codes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type: 'invite',
          count: 100,
          batch_size: 10,
          max_uses: 1,
          expires_at: null,
          description: description || '관리자 대량 초대',
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || '코드 생성 실패');
      setType('invite');
      setFilterType('invite');
      await loadCodes('invite');
      alert('JOOBI 초대코드 100개를 10개씩 10묶음으로 생성했어요.');
    } catch (e) {
      alert(`오류: ${e instanceof Error ? e.message : '코드를 생성하지 못했어요.'}`);
    } finally {
      setGenerating(false);
    }
  };

  const toggleCode = async (code: string, isActive: boolean) => {
    setNotice('');
    try {
      const token = await getToken();
      const res = await fetch('/api/codes/generate', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, is_active: !isActive }),
      });
      if (!res.ok) throw new Error('toggle failed');
    } catch {
      setNotice(`코드 ${code}의 ${isActive ? '비활성화' : '활성화'}에 실패했어요. 바뀌지 않았으니 다시 시도해주세요.`);
    }
    await loadCodes(filterType);
  };

  // 만료·소진·비활성 코드는 빼고 복사한다. 서버 가입 판정과 같은 기준(isCodeUsable).
  const copyAll = () => {
    const usable = codes.filter(c => isCodeUsable(c));
    if (!usable.length) { setNotice('지금 나눠줄 수 있는 코드가 없어요.'); return; }
    void copyText(usable.map(c => c.code).join('\n'), 'all');
  };

  const batchGroups = Array.from(
    codes.reduce((groups, code) => {
      const batchId = code.metadata?.batch_id;
      const batchIndex = code.metadata?.batch_index;
      if (!batchId || !batchIndex) return groups;
      const groupKey = `${batchId}:${batchIndex}`;
      const current = groups.get(groupKey) || [];
      current.push(code);
      groups.set(groupKey, current);
      return groups;
    }, new Map<string, ManagedCode[]>()),
  )
    .map(([groupKey, batchCodes]) => ({
      groupKey,
      batchIndex: batchCodes[0]?.metadata?.batch_index ?? 0,
      batchTotal: batchCodes[0]?.metadata?.batch_total ?? 0,
      codes: batchCodes.sort((a, b) => a.code.localeCompare(b.code)),
    }))
    .sort((a, b) => a.batchIndex - b.batchIndex);

  const copyBatch = (batchId: string, batchCodes: ManagedCode[]) => {
    const available = batchCodes.filter(code => isCodeUsable(code));
    if (!available.length) { setNotice('이 묶음에는 지금 나눠줄 수 있는 코드가 없어요.'); return; }
    void copyText(available.map(code => code.code).join('\n'), batchId);
  };

  return (
    <div>
      {/* 코드 생성 */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24, marginBottom: 24 }}>
        <h3 className={appUI.groupTitle} style={{ marginBottom: 20 }}>코드 생성</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 12 }}>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>타입</label>
            <div style={{ position: 'relative' }}>
              <select className={appUI.field} value={type} onChange={e => setType(e.target.value)}
                style={{ width: '100%', height: 38, appearance: 'none', WebkitAppearance: 'none', boxSizing: 'border-box' }}>
                <option value="invite">invite — 베타 초대</option>
                <option value="referral">referral — 리퍼럴</option>
                <option value="discount">discount — 할인</option>
                <option value="promo">promo — 프로모션</option>
              </select>
              <ChevronDown
                size={15}
                aria-hidden="true"
                style={{ position: 'absolute', right: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }}
              />
            </div>
          </div>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>생성 수량</label>
            <input className={appUI.field} type="number" value={count} min={1} max={100} onChange={e => setCount(Number(e.target.value))}
              style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>1코드 최대 사용</label>
            <input className={appUI.field} type="number" value={maxUses} min={1} onChange={e => setMaxUses(Number(e.target.value))}
              style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>만료일 (선택)</label>
            <input className={appUI.field} type="date" value={expiresAt} onChange={e => setExpiresAt(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
        </div>
        <input className={appUI.field} value={description} onChange={e => setDescription(e.target.value)} placeholder="메모 (선택)"
          style={{ width: '100%', marginBottom: 12, boxSizing: 'border-box' }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button className={appUI.primaryButton} onClick={handleGenerate} disabled={generating}
            style={{ background: generating ? 'var(--text-secondary)' : '#3182F6', color: 'var(--text-inverse)', border: 'none' }}>
            {generating ? '생성 중...' : `코드 ${count}개 생성`}
          </button>
          <button className={appUI.secondaryButton} onClick={handleGenerateInviteBatches} disabled={generating}
            style={{ opacity: generating ? 0.5 : 1 }}>
            JOOBI 초대코드 100개 · 10묶음 생성
          </button>
        </div>
        <p style={{ marginTop: 8, fontSize: 11, color: 'var(--text-secondary)' }}>
          대량 생성은 1회용 코드 10개를 한 묶음으로 만들어 묶음별 복사를 지원해요.
        </p>
      </div>

      {/* 코드 목록 */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {['invite', 'referral', 'discount', 'promo'].map(t => (
              <button className={appUI.primaryButton} key={t} onClick={() => { setFilterType(t); void loadCodes(t); }}
                style={{ background: filterType === t ? 'var(--text-primary)' : 'var(--bg-subtle, #F2F4F6)', color: filterType === t ? 'var(--surface)' : 'var(--text-body)', border: 'none' }}>
                {t}
              </button>
            ))}
          </div>
          <button className={appUI.secondaryButton} onClick={copyAll}
            style={{ background: copied === 'all' ? '#20C997' : 'var(--bg-subtle, #F2F4F6)', color: copied === 'all' ? 'var(--surface)' : 'var(--text-body)', border: 'none' }}>
            {copied === 'all' ? '복사됨' : '미사용 전체 복사'}
          </button>
        </div>

        {notice && <p role="alert" style={{ margin: '0 0 12px', fontSize: 12, lineHeight: 1.6, color: 'var(--color-danger)' }}>{notice}</p>}
        {loadingCodes ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-secondary)', fontSize: 13 }}>불러오는 중...</div>
        ) : codesError ? (
          <div role="alert" style={{ textAlign: 'center', padding: 24, fontSize: 13, color: 'var(--color-danger)' }}>
            {codesError}
            <div style={{ marginTop: 12 }}>
              <button className={appUI.secondaryButton} type="button" onClick={() => void loadCodes(filterType)}>다시 불러오기</button>
            </div>
          </div>
        ) : codes.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-secondary)', fontSize: 13 }}>코드를 먼저 생성하거나 타입을 선택해주세요</div>
        ) : (
          <>
          {batchGroups.length > 0 && (
            <div style={{ marginBottom: 20, padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid rgba(49,130,246,0.12)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>묶음별 복사</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                {batchGroups.map(group => {
                  const availableCount = group.codes.filter(code => isCodeUsable(code)).length;
                  return (
                    <button className={appUI.secondaryButton}
                      key={group.groupKey}
                      onClick={() => copyBatch(group.groupKey, group.codes)}
                      disabled={availableCount === 0}
                      style={{ textAlign: 'left', border: '1px solid var(--border-light, #E5E8EB)', background: copied === group.groupKey ? '#20C997' : 'var(--surface)', color: copied === group.groupKey ? 'var(--surface)' : 'var(--text-body)', opacity: availableCount > 0 ? 1 : 0.5 }}
                    >
                      <span style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>
                        {copied === group.groupKey ? '복사됨' : `묶음 ${group.batchIndex}/${group.batchTotal}`}
                      </span>
                      <span style={{ display: 'block', marginTop: 2, fontSize: 10 }}>
                        사용 가능 {availableCount}/{group.codes.length}개
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {codes.map(c => (
              <div key={c.code} style={{
                display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap',
                padding: '10px 14px', background: 'var(--bg-subtle)', borderRadius: 10,
                border: '1px solid var(--border-light, #F2F4F6)', opacity: c.is_active && !isCodeExpired(c) ? 1 : 0.4,
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontFamily: 'monospace', fontSize: 15, fontWeight: 700, letterSpacing: 1 }}>{c.code}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{c.use_count}/{c.max_uses === null ? '∞' : c.max_uses}회</span>
                    {c.max_uses !== null && c.use_count >= c.max_uses && <span style={{ fontSize: 11, color: 'var(--text-secondary)', background: 'var(--bg-subtle)', padding: '2px 6px', borderRadius: 4 }}>소진</span>}
                    {isCodeExpired(c) && <span style={{ fontSize: 11, color: 'var(--text-secondary)', background: 'var(--bg-subtle)', padding: '2px 6px', borderRadius: 4 }}>만료</span>}
                  </div>
                  <div style={{ marginTop: 4, fontSize: 10, color: 'var(--text-secondary)' }}>
                    발급: {c.created_by ? `개인 계정 ${c.created_by.slice(0, 8)}` : '관리자'}
                    {c.description ? ` · ${c.description}` : ''}
                  </div>
                  {(c.code_uses || []).map(use => (
                    <div key={`${use.used_by}-${use.used_at}`} style={{ marginTop: 3, fontSize: 10, color: 'var(--text-body)' }}>
                      사용: {use.used_by ? `계정 ${use.used_by.slice(0, 8)}` : '확인 불가'} · {new Date(use.used_at).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {new Date(c.created_at).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' })}
                  </span>
                  <button className={appUI.secondaryButton} onClick={() => void copyText(c.code, c.code, 1500)}
                    style={{ background: copied === c.code ? '#20C997' : 'var(--bg-subtle, #F2F4F6)', color: copied === c.code ? 'var(--surface)' : 'var(--text-body)', border: 'none' }}>
                    {copied === c.code ? '복사됨' : '복사'}
                  </button>
                  <button className={appUI.dangerButton} onClick={() => toggleCode(c.code, c.is_active)}
                    style={{ background: c.is_active ? 'rgba(239,68,82,0.08)' : 'rgba(32,201,151,0.08)', color: c.is_active ? '#EF4452' : '#20C997', border: 'none' }}>
                    {c.is_active ? '비활성화' : '활성화'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── 서비스 설정 패널 ──────────────────────────────────────────────────────────

function ConfigPanel() {
  const [config, setConfig] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const getToken = async () => {
    const { supabase: sb } = await import('@/lib/supabase');
    return (await sb.auth.getSession()).data.session?.access_token ?? '';
  };

  useEffect(() => {
    // GET /api/config는 토큰이 없으면 공개 키만 준다. 관리자 편집기는 전체가 필요하므로 토큰을 붙인다.
    (async () => {
      const token = await getToken();
      const r = await fetch('/api/config', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const { config: c } = await r.json();
      setConfig(c || {});
    })().catch(() => setConfig({}));
  }, []);

  const update = (key: string, value: string) => setConfig(prev => ({ ...prev, [key]: value }));

  const save = async () => {
    setSaving(true);
    const token = await getToken();
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ updates: config }),
    });
    const data = await res.json();
    if (data.success) { setSaved(true); setTimeout(() => setSaved(false), 2000); }
    else alert('저장 실패: ' + data.error);
    setSaving(false);
  };

  const modeLabels: Record<string, string> = {
    beta: '베타',
    waitlist: '대기자',
    open: '오픈',
    maintenance: '점검',
  };

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 28 }}>
      <h3 className={appUI.groupTitle} style={{ marginBottom: 24 }}>서비스 설정</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        <div>
          <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 8 }}>서비스 모드</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {Object.entries(modeLabels).map(([val, label]) => (
              <button className={appUI.primaryButton} key={val} onClick={() => update('service_mode', val)}
                style={{ background: config.service_mode === val ? 'var(--text-primary)' : 'var(--bg-subtle, #F2F4F6)', color: config.service_mode === val ? 'var(--surface)' : 'var(--text-body)', border: 'none' }}>
                {label}
              </button>
            ))}
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
            현재: <strong>{config.service_mode || '불러오는 중'}</strong>
            {config.service_mode === 'beta' && ' — 초대 코드 필수가 켜져 있으면 초대받은 회원만, 꺼져 있으면 누구나 이용'}
            {config.service_mode === 'waitlist' && ' — 새 가입을 멈추고 초대받은 회원만 이용 (초대 코드 필수 스위치와 무관)'}
            {config.service_mode === 'open' && ' — 누구나 즉시 가입 가능'}
            {config.service_mode === 'maintenance' && ' — 관리자 외 모든 회원의 이용과 AI 호출을 잠시 멈춤'}
          </p>
          <p style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-secondary)', marginTop: 6, wordBreak: 'keep-all' }}>
            초대 코드를 없앨 때는 서비스 모드를 &apos;오픈&apos;으로 바꾸고 저장하면 돼요. 코드 없이 누구나 바로 가입하고, 가입 대기 중인 분들도 다시 들어오면 바로 시작해요.
            대기 중인 분들께 알림을 보내려면 먼저 &apos;가입 대기&apos;에서 입장 허용을 눌러주세요. 정원이 차 있으면 베타 최대 인원을 0으로 바꿔야 허용돼요.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', background: 'var(--bg-subtle)', borderRadius: 12 }}>
          <div>
            <div style={{ fontSize: 'var(--type-label-size)', fontWeight: 550 }}>초대 코드 필수</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>베타 모드에서만 적용 · OFF 시 코드 없이 바로 가입 가능</div>
          </div>
          <button className={appUI.switchButton} type="button" aria-label="초대 코드 필수" aria-pressed={config.invite_required === 'true'}
            onClick={() => update('invite_required', config.invite_required === 'true' ? 'false' : 'true')}>
            <span className={appUI.switchTrack} aria-hidden="true" />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 12 }}>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>베타 최대 인원 (0=무제한) · 베타·대기자 모드에서 새 초대 코드 등록을 이 인원까지만 받아요</label>
            <input className={appUI.field} type="number" value={config.beta_max_users || ''} onChange={e => update('beta_max_users', e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
          {/* '베타 자동 종료 날짜'(beta_end_date)는 서버가 집행하지 않아 화면에서 뺐다(2026-12-02). 모드는 직접 바꾼다. */}
        </div>

        <div>
          <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 4 }}>주비 질문 하루 횟수</label>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 8px' }}>저장하면 1분 안에 실제 질문 판정에 적용돼요. 전체 하루 상한 안에서만 쓸 수 있고, 값을 읽지 못하면 서버 기본값으로 돌아가요.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
            {([['ai_beta_limit', '회원 — 베타·대기자 모드'], ['ai_daily_limit', '회원 — 오픈 모드'], ['ai_admin_limit', '관리자 (0=전체 상한까지)']] as [string, string][]).map(([key, label]) => (
              <div key={key}>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>{label}</label>
                <input className={appUI.field} type="number" value={config[key] || ''} onChange={e => update(key, e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }} />
              </div>
            ))}
          </div>
        </div>

        <button className={appUI.primaryButton} onClick={save} disabled={saving}
          style={{ alignSelf: 'flex-start' }}>
          {saved ? '저장됨' : saving ? '저장 중...' : '설정 저장'}
        </button>
      </div>
    </div>
  );
}

// ── 성장 패널 ─────────────────────────────────────────────────────────────────

interface GrowthData {
  dateList: string[];
  signupByDate: { date: string; count: number }[];
  dauByDate: { date: string; count: number }[];
  aiByDate: { date: string; count: number }[];
  actionCount: Record<string, number>;
  d7Retention: number | null;
  d1Retention: number | null;
  peakDau: number;
  todayDau: number;
  totalUsers: number;
  totalAiUsage: number;
  totalAiUsers: number;
  aiUsageRate: number;
  d1Cohort: { eligible: number; returned: number };
  d7Cohort: { eligible: number; returned: number };
  checks: { id: string; label: string; target: number; current: number; unit: string; done: boolean }[];
  readinessPct: number;
  // P0-6 신규 KPI
  onboardingFunnel?: { pick: number; today: number; price: number; market: number; complete: number; skip: number };
  tourFunnel?: { started: number; step: number; completed: number; skipped: number; anchorMissing?: number };
  featureAdoption?: Record<string, number>;
  adoptionCohort?: { tourWatched: { users: number; avgFeatures: number }; notWatched: { users: number; avgFeatures: number } };
  guestFunnel?: { available: boolean; distinctGuests: number; started: number; sampleLoaded: number; toLogin: number; anchorMissing: number };
  helpOpened?: number;
  feedbackBySource?: Record<string, { positive: number; negative: number; total: number; satisfaction: number }>;
}

function MiniBarChart({ data, color }: { data: { date: string; count: number }[]; color: string }) {
  const maxVal = Math.max(...data.map(d => d.count), 1);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 56 }}>
      {data.map(d => {
        const pct = maxVal > 0 ? (d.count / maxVal) * 100 : 0;
        const barH = Math.max(pct * 0.48, pct > 0 ? 3 : 0);
        return (
          <div key={d.date} title={`${d.date}: ${d.count}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
            <div style={{ width: '100%', height: barH, background: color, borderRadius: '3px 3px 0 0' }} />
            <span style={{ fontSize: 9, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{d.date.slice(5)}</span>
          </div>
        );
      })}
    </div>
  );
}

function GrowthPanel() {
  const [data, setData] = useState<GrowthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(14);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
      const { supabase: sb } = await import('@/lib/supabase');
      const token = (await sb.auth.getSession()).data.session?.access_token ?? '';
      const res = await fetch(`/api/admin/growth?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error('성장 지표를 읽지 못했어요. 다시 시도해주세요.');
      if (!cancelled) {
        setData(json);
        setLoading(false);
      }
      } catch (e) { if (!cancelled) { setData(null); setError(e instanceof Error ? e.message : '불러오기 실패'); setLoading(false); } }
    };
    void load();
    return () => { cancelled = true; };
  }, [days]);

  if (loading) return <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>성장 데이터 불러오는 중...</div>;
  if (!data) return <div role="alert" style={{ padding: 48, textAlign: 'center', color: '#EF4452' }}>{error || '불러오기 실패'}</div>;

  const aiRate = data.aiUsageRate;

  return (
    <div>
      {/* 기간 선택 */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        {[7, 14, 30].map(d => (
          <button className={appUI.primaryButton} key={d} onClick={() => setDays(d)}
            style={{ background: days === d ? 'var(--text-primary)' : 'var(--bg-subtle, #F2F4F6)', color: days === d ? 'var(--surface)' : 'var(--text-body)', border: 'none' }}>
            최근 {d}일
          </button>
        ))}
      </div>

      {/* 앱스토어 준비도 */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24, marginBottom: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 className={appUI.groupTitle} style={{ color: 'var(--text-primary)' }}>앱스토어 출시 준비도</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 80, height: 8, background: 'var(--bg-subtle)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${data.readinessPct}%`, height: '100%', background: data.readinessPct >= 80 ? '#20C997' : data.readinessPct >= 60 ? '#FF9500' : '#3182F6', borderRadius: 4 }} />
            </div>
            <span style={{ fontSize: 16, fontWeight: 700, color: data.readinessPct >= 80 ? '#20C997' : 'var(--text-primary)' }}>{data.readinessPct}%</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {data.checks.map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', background: c.done ? 'rgba(32,201,151,0.06)' : 'var(--bg-subtle)', borderRadius: 10, border: `1px solid ${c.done ? 'rgba(32,201,151,0.2)' : 'var(--border-light, #F2F4F6)'}` }}>
              {c.done
                ? <CheckCircle2 size={16} color="#20C997" aria-label="완료" />
                : <Circle size={16} color="var(--text-secondary)" aria-label="미완료" />}
              <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: c.done ? '#20C997' : 'var(--text-primary)' }}>{c.label}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: c.done ? '#20C997' : 'var(--text-secondary)' }}>
                {c.current}{c.unit} / {c.target}{c.unit}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 핵심 지표 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 16, marginBottom: 16 }}>
        {[
          { label: '총 가입자', value: data.totalUsers, unit: '명', color: '#3182F6' },
          { label: '오늘 DAU', value: data.todayDau, unit: '명', color: '#00C6BE' },
          { label: '최고 DAU', value: data.peakDau, unit: '명', color: '#FF9500' },
        ].map(c => (
          <div key={c.label} style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 20 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>{c.label}</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: c.color }}>
              {c.value.toLocaleString()}
              <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-secondary)', marginLeft: 4 }}>{c.unit}</span>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'D1 리텐션', value: data.d1Retention, unit: '%', color: '#AF52DE' },
          { label: 'D7 리텐션', value: data.d7Retention, unit: '%', color: '#AF52DE' },
          { label: 'AI 사용률', value: aiRate, unit: '%', color: '#34C759' },
        ].map(c => (
          <div key={c.label} style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 20 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>{c.label}</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: c.value === null ? 'var(--text-secondary)' : c.color }}>
              {c.value === null ? '—' : c.value}
              {c.value !== null && <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-secondary)', marginLeft: 4 }}>{c.unit}</span>}
            </div>
            {c.value === null && <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>코호트 데이터 부족</div>}
          </div>
        ))}
      </div>

      <p style={{ fontSize: 12, color: 'var(--text-secondary, #6B7684)', lineHeight: 1.7 }}>D1/D7의 가입 기준은 포트폴리오 첫 저장일이며 계정 생성일과 차이가 있을 수 있어요. 이 기준일 이후 정확히 1일·7일째의 활동 기록으로 재방문을 판단합니다(한국 시간, 최근 완료된 7개 대상 날짜). D1 {data.d1Cohort.returned}/{data.d1Cohort.eligible}명 · D7 {data.d7Cohort.returned}/{data.d7Cohort.eligible}명. AI 사용률: 선택 기간에 분석을 쓴 회원 {data.totalAiUsers}/{data.totalUsers}명. 이 탭의 DAU·재방문은 기존 활동 로그 기준이며, 실제 활성 사용시간은 ‘이용 현황’에서 확인합니다.</p>
      {/* 일별 차트 3종 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 24 }}>
        {[
          { title: '일별 신규 가입', data: data.signupByDate, color: '#3182F6' },
          { title: '일별 DAU', data: data.dauByDate, color: '#00C6BE' },
          { title: '일별 AI 사용', data: data.aiByDate, color: '#AF52DE' },
        ].map(chart => (
          <div key={chart.title} style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 12 }}>{chart.title}</div>
            <MiniBarChart data={chart.data} color={chart.color} />
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8, textAlign: 'right' }}>
              합계 {chart.data.reduce((s, d) => s + d.count, 0).toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {/* 기능별 사용량 */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
        <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>기능별 사용량 (최근 {days}일)</h3>
        {Object.keys(data.actionCount).length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 10 }}>
            {Object.entries(data.actionCount)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 12)
              .map(([action, count]) => {
                const maxCount = Math.max(...Object.values(data.actionCount));
                const pct = Math.round((count / maxCount) * 100);
                return (
                  <div key={action} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-body)', width: 120, flexShrink: 0, fontFamily: 'monospace' }}>{action}</span>
                    <div style={{ flex: 1, height: 6, background: 'var(--bg-subtle)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: '#3182F6', borderRadius: 3 }} />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', width: 36, textAlign: 'right' }}>{count}</span>
                  </div>
                );
              })}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center', padding: '20px 0' }}>데이터 없음</div>
        )}
      </div>

      {/* P0-6 — 온보딩·투어·도움말 Funnel */}
      {data.onboardingFunnel && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>
            온보딩·투어 Funnel (최근 {days}일)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {/* 온보딩 */}
            <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>온보딩</div>
              <FunnelRow label="가입 (총)" value={data.totalUsers} max={data.totalUsers || 1} />
              <FunnelRow label="종목 고르기 봄" value={data.onboardingFunnel.pick} max={data.totalUsers || 1} />
              <FunnelRow label="고른 종목 소식 봄" value={data.onboardingFunnel.today} max={data.totalUsers || 1} />
              <FunnelRow label="산 가격 적기 봄" value={data.onboardingFunnel.price} max={data.totalUsers || 1} />
              <FunnelRow label="시장 이야기 봄" value={data.onboardingFunnel.market} max={data.totalUsers || 1} />
              <FunnelRow label="시작함" value={data.onboardingFunnel.complete} max={data.totalUsers || 1} highlight />
              <FunnelRow label="나중에·담지 않음" value={data.onboardingFunnel.skip} max={data.totalUsers || 1} muted />
            </div>

            {/* 본 화면 투어 */}
            {data.tourFunnel && (
              <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>본 화면 투어</div>
                <FunnelRow label="시작" value={data.tourFunnel.started} max={data.totalUsers || 1} />
                <FunnelRow label="단계 진입" value={data.tourFunnel.step} max={Math.max(data.tourFunnel.started, 1)} />
                <FunnelRow label="완료" value={data.tourFunnel.completed} max={Math.max(data.tourFunnel.started, 1)} highlight />
                <FunnelRow label="스킵" value={data.tourFunnel.skipped} max={Math.max(data.tourFunnel.started, 1)} muted />
                <FunnelRow label="앵커 미마운트" value={data.tourFunnel.anchorMissing ?? 0} max={Math.max(data.tourFunnel.started, 1)} muted />
              </div>
            )}

            {/* 도움말 */}
            <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>도움말</div>
              <FunnelRow label="/help 진입" value={data.helpOpened ?? 0} max={data.totalUsers || 1} />
            </div>
          </div>
        </div>
      )}

      {/* Phase 2 — 기능 채택 · 게스트 funnel */}
      {(data.featureAdoption || data.adoptionCohort || data.guestFunnel) && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>
            기능 채택 · 게스트 funnel (최근 {days}일)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>

            {/* 기능별 첫 사용(채택) */}
            {data.featureAdoption && Object.keys(data.featureAdoption).length > 0 && (
              <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>기능 첫 사용 (유저 수)</div>
                {Object.entries(data.featureAdoption).sort((a, b) => b[1] - a[1]).map(([fid, n]) => (
                  <FunnelRow key={fid} label={fid} value={n} max={data.totalUsers || 1} />
                ))}
              </div>
            )}

            {/* 코호트 비교 — 투어 본 vs 안 본 */}
            {data.adoptionCohort && (
              <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>평균 채택 기능수 — 투어 본 vs 안 본</div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1, textAlign: 'center', padding: '10px 0', background: 'var(--surface)', borderRadius: 8 }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#0E7C7B' }}>{data.adoptionCohort.tourWatched.avgFeatures}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>투어 봄 ({data.adoptionCohort.tourWatched.users}명)</div>
                  </div>
                  <div style={{ flex: 1, textAlign: 'center', padding: '10px 0', background: 'var(--surface)', borderRadius: 8 }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-secondary)' }}>{data.adoptionCohort.notWatched.avgFeatures}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>안 봄 ({data.adoptionCohort.notWatched.users}명)</div>
                  </div>
                </div>
                <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-secondary)' }}>※ 로그인 세션 투어 기준 (게스트 선시청 보정은 Phase 3)</div>
              </div>
            )}

            {/* 게스트 funnel */}
            {data.guestFunnel && (
              <div style={{ padding: 14, background: 'var(--bg-subtle)', borderRadius: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 10 }}>게스트(비로그인) funnel</div>
                {data.guestFunnel.available ? (
                  <>
                    <FunnelRow label="고유 게스트" value={data.guestFunnel.distinctGuests} max={Math.max(data.guestFunnel.distinctGuests, 1)} />
                    <FunnelRow label="투어 시작" value={data.guestFunnel.started} max={Math.max(data.guestFunnel.distinctGuests, 1)} />
                    <FunnelRow label="샘플 로드" value={data.guestFunnel.sampleLoaded} max={Math.max(data.guestFunnel.started, 1)} />
                    <FunnelRow label="→ 로그인 전환" value={data.guestFunnel.toLogin} max={Math.max(data.guestFunnel.started, 1)} highlight />
                  </>
                ) : (
                  <div style={{ fontSize: 12, color: '#FF9500', lineHeight: 1.6 }}>
                    게스트 측정 대기 — tour_events 미적용. Supabase에 2026-06-21_tour_events.sql 적용 필요.
                  </div>
                )}
                <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-secondary)' }}>※ distinctGuests는 클라 anonId 기반 — best-effort(위조 가능, 단독 판단 금지)</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* P0-6 — AI 피드백 */}
      {data.feedbackBySource && Object.keys(data.feedbackBySource).length > 0 && (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border-light, #F2F4F6)', borderRadius: 16, padding: 24 }}>
          <h3 className={appUI.groupTitle} style={{ marginBottom: 16, color: 'var(--text-primary)' }}>
            AI 추천 만족도 (최근 {days}일)
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {Object.entries(data.feedbackBySource).map(([source, f]) => (
              <div key={source} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 10 }}>
                <code style={{ fontSize: 12, color: 'var(--text-body)', fontWeight: 700, minWidth: 110 }}>{source}</code>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, height: 8, background: 'var(--bg-subtle)', borderRadius: 4, overflow: 'hidden', display: 'flex' }}>
                    <div style={{ width: `${f.satisfaction}%`, height: '100%', background: f.satisfaction >= 70 ? '#16A34A' : f.satisfaction >= 50 ? '#FF9500' : '#EF4452' }} />
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: f.satisfaction >= 70 ? '#16A34A' : f.satisfaction >= 50 ? '#FF9500' : '#EF4452', minWidth: 36, textAlign: 'right' }}>
                    {f.satisfaction}%
                  </span>
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  긍정 {f.positive} · 부정 {f.negative} (총 {f.total})
                </span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-secondary)' }}>
            ※ 70%+ 만족도 = 알고리즘 정당성 확인 / 50% 미만 = 가중치 재검토 필요
          </div>
        </div>
      )}
    </div>
  );
}

function FunnelRow({ label, value, max, highlight, muted }: { label: string; value: number; max: number; highlight?: boolean; muted?: boolean }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  const barColor = muted ? 'var(--text-secondary)' : highlight ? '#16A34A' : '#3182F6';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, fontSize: 11 }}>
      <span style={{ width: 130, color: muted ? 'var(--text-secondary)' : 'var(--text-body)', flexShrink: 0 }}>{label}</span>
      <div style={{ flex: 1, height: 4, background: 'var(--border-strong)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: barColor, borderRadius: 2 }} />
      </div>
      <span style={{ fontWeight: 700, color: muted ? 'var(--text-secondary)' : 'var(--text-primary)', minWidth: 36, textAlign: 'right' }}>
        {value}
      </span>
      <span style={{ fontSize: 9, color: 'var(--text-secondary)', minWidth: 32, textAlign: 'right' }}>
        {pct}%
      </span>
    </div>
  );
}
