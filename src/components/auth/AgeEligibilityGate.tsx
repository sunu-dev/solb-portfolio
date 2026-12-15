'use client';

import appUI from '../ui/AppUI.module.css';
import readingUI from '../ui/ReadingUI.module.css';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import {
  AGE_GATE_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from '@/config/legalVersions';
import {
  AI_ADULT_CONSENT_TYPE,
  getAgeFromBirthDate,
  isAdultBirthDate,
} from '@/lib/aiAgeGate';
import AccountAccessStatus from './AccountAccessStatus';
import JoobiLockup from '@/components/brand/JoobiLockup';
import { withAbortDeadline } from '@/lib/withAbortDeadline';
import { ACCOUNT_READ_BUDGET_MS } from '@/lib/accountAccessRead';
import { resolveSignupRequirements, type SignupRequirements } from '@/lib/signupEligibility';
import { reportStartupStall } from '@/lib/startupDiagnostics';
import { claimStallReload } from '@/lib/stallReload';
import { rememberAccessPart } from '@/lib/accessMemory';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface AgeEligibilityGateProps {
  userId: string;
  onSignOut: () => void;
  onSwitchAccount?: () => void;
  onRetryAccess?: () => void;
  /** 이 브라우저가 이미 통과한 계정: 확인을 기다리지 않고 children을 보여 준다(accessMemory). */
  optimistic?: boolean;
  /** 확인 결과가 '동의 필요'로 나왔을 때 — 기억을 지우고 홈 대신 동의 화면을 띄우게 한다. */
  onAccessDenied?: () => void;
  children?: React.ReactNode;
}

type GateStatus = 'checking' | 'required' | 'saving' | 'eligible' | 'error';
const CONSENT_STALL_RELOAD_MS = 10_000;

async function readSignupRequirements(userId: string, signal: AbortSignal): Promise<SignupRequirements> {
  const started = performance.now();
  let result: SignupRequirements = { status: 'error', missing: [] };
  let sessionMs: number | null = null;
  try {
    // 로그인 정보 준비(토큰 갱신)와 DB 조회 중 어디서 오래 걸리는지 나눠 잰다.
    // 이 단계도 기한을 둔다. 멈추면 아래 조회가 같은 이유로 막혀도 기한 안에 끝난다.
    const sessionStarted = performance.now();
    await withAbortDeadline(() => supabase.auth.getSession(), 8000, signal).catch(() => null);
    sessionMs = Math.round(performance.now() - sessionStarted);
    result = await withAbortDeadline(childSignal =>
      resolveSignupRequirements(supabase, userId, sessionStorage, childSignal), ACCOUNT_READ_BUDGET_MS + 6000, signal);
    return result;
  } catch {
    return result;
  } finally {
    const totalMs = Math.round(performance.now() - started);
    if (!signal.aborted && (result.status === 'error' || totalMs > 6000)) {
      reportStartupStall('consent', { status: result.status, totalMs, sessionMs });
    }
    // Local browser timing only; no account identifier, consent content or upload.
    try {
      performance.measure(`joobi:startup:consent:${signal.aborted ? 'cancelled' : result.status}`, { start: started });
    } catch { /* Timing support must never affect account access. */ }
  }
}

/**
 * 기존 로그인 세션도 현행 Gemini API 만 18세 요건에 다시 맞춘다.
 * 생년월일은 클라이언트 검증에만 사용하고 DB에는 동의 유형·버전·시각만 저장한다.
 */
export default function AgeEligibilityGate(props: AgeEligibilityGateProps) {
  return <AccountEligibilityGate key={props.userId} {...props} />;
}

function AccountEligibilityGate({ userId, onSignOut, onSwitchAccount, onRetryAccess, optimistic = false, onAccessDenied, children }: AgeEligibilityGateProps) {
  const [{ status, missing }, setGate] = useState<{ status: GateStatus; missing: SignupRequirements['missing'] }>({ status: 'checking', missing: [] });
  const [attempt, setAttempt] = useState(0);
  const requestRef = useRef<AbortController | null>(null);
  const [birthDate, setBirthDate] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const optimisticRef = useRef(optimistic);
  const deniedRef = useRef(onAccessDenied);
  useEffect(() => { optimisticRef.current = optimistic; deniedRef.current = onAccessDenied; });
  useFocusTrap(status === 'required' || status === 'saving', dialogRef);
  const age = getAgeFromBirthDate(birthDate);
  const isAdult = isAdultBirthDate(birthDate);
  const ageInvalid = birthDate.length === 8 && !isAdult;
  const needsAdult = missing.includes(AI_ADULT_CONSENT_TYPE);
  const needsTerms = missing.includes('terms');
  const needsPrivacy = missing.includes('privacy');
  const canConfirm = (!needsAdult || isAdult) && (!needsTerms || agreeTerms)
    && (!needsPrivacy || agreePrivacy) && status === 'required' && missing.length > 0;

  useEffect(() => {
    const controller = new AbortController();
    requestRef.current = controller;
    // 첫 조회 창(9초)이 지나도 답이 없으면 두 번째 창(약 18초)까지 기다리지 않고 페이지를 한 번 새로 연다.
    // 같은 탭·계정에서 10분에 한 번만이며, 그 뒤 실패는 기존처럼 '다시 연결하기' 화면을 보여 준다.
    const reloadIfStalled = (step: string) => {
      // 홈을 이미 보여 주고 있으면(재방문) 새로고침으로 화면을 끊지 않는다. 확인은 뒤에서 계속된다.
      if (optimisticRef.current) return false;
      if (controller.signal.aborted || !claimStallReload(userId, sessionStorage)) return false;
      reportStartupStall('consent-reload', { step });
      controller.abort();
      window.location.reload();
      return true;
    };
    const stallTimer = window.setTimeout(() => reloadIfStalled('slow'), CONSENT_STALL_RELOAD_MS);
    void readSignupRequirements(userId, controller.signal).then((nextGate) => {
      window.clearTimeout(stallTimer);
      if (controller.signal.aborted) return;
      if (nextGate.status === 'eligible') rememberAccessPart(userId, 'consent');
      else if (nextGate.status === 'required') deniedRef.current?.();
      if (nextGate.status === 'error' && reloadIfStalled('error')) return;
      setGate(nextGate);
    });
    return () => { window.clearTimeout(stallTimer); controller.abort(); };
  }, [userId, attempt]);

  const confirm = async () => {
    const signal = requestRef.current?.signal;
    if (!canConfirm || !signal || signal.aborted) return;
    setGate(previous => ({ ...previous, status: 'saving' }));
    const agreedAt = new Date().toISOString();
    try {
      const confirmations = [
        { user_id: userId, consent_type: AI_ADULT_CONSENT_TYPE, version: AGE_GATE_VERSION, agreed_at: agreedAt },
        { user_id: userId, consent_type: 'terms', version: TERMS_VERSION, agreed_at: agreedAt },
        { user_id: userId, consent_type: 'privacy', version: PRIVACY_VERSION, agreed_at: agreedAt },
      ].filter(row => missing.some(type => type === row.consent_type));
      const { error } = await withAbortDeadline(childSignal => supabase.from('user_consents').upsert(
        confirmations,
        { onConflict: 'user_id,consent_type,version', ignoreDuplicates: true },
      ).abortSignal(childSignal), 6000, signal);
      if (signal.aborted) return;
      setGate({ status: error ? 'error' : 'checking', missing: [] });
      if (!error) setAttempt(value => value + 1);
    } catch {
      if (!signal.aborted) setGate({ status: 'error', missing: [] });
    }
  };

  if (status === 'eligible') return children ?? null;
  // 재방문: 확인 중이거나 조회가 실패해도 화면을 막지 않는다. '동의 필요'로 확인되면 아래 동의 화면으로 바뀐다.
  if (optimistic && (status === 'checking' || status === 'error')) return children ?? null;

  if (status === 'checking' || status === 'error') return <AccountAccessStatus
    phase="consent" error={status === 'error'} onSwitchAccount={onSwitchAccount ?? onSignOut} onRetry={() => {
      setGate({ status: 'checking', missing: [] });
      requestRef.current?.abort();
      setAttempt(value => value + 1);
      onRetryAccess?.();
    }} />;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="adult-gate-title"
      tabIndex={-1}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(15, 23, 42, 0.58)',
      }}
    >
      <div style={{ width: '100%', maxWidth: 420, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', padding: '28px 24px', borderRadius: 20, background: 'var(--bg, #FFFFFF)', boxShadow: '0 18px 60px rgba(15, 23, 42, 0.24)' }}>
        <div style={{ marginBottom: 18, textAlign: 'center' }}>
          <JoobiLockup variant="modal" />
        </div>

        {
          <>
            <h2 className={readingUI.sectionTitle} id="adult-gate-title" style={{ marginBottom: 8, textAlign: 'center', color: 'var(--text-primary, #191F28)' }}>
              {needsAdult ? '만 18세 이상인지 확인해주세요' : '이용 안내를 확인해주세요'}
            </h2>
            <p style={{ marginBottom: 20, textAlign: 'center', fontSize: 13, lineHeight: 1.65, color: 'var(--text-secondary, #4E5968)' }}>
              {needsAdult ? 'AI 서비스 제공 조건에 따라 성인만 주비를 이용할 수 있어요.'
                : '아직 확인되지 않은 항목에 동의하면 계속 이용할 수 있어요.'}
            </p>

            {needsAdult && <><label style={{ display: 'block', marginBottom: 14, fontSize: 12, fontWeight: 600, color: 'var(--text-primary, #191F28)' }}>
              생년월일
              <input className={appUI.field}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                placeholder="예: 19950123"
                aria-invalid={ageInvalid}
                aria-describedby="adult-birth-hint"
                value={birthDate}
                onChange={(event) => setBirthDate(event.target.value.replace(/\D/g, '').slice(0, 8))}
                style={{ display: 'block', width: '100%', height: 44, marginTop: 7 }}
              />
            </label>
            <div id="adult-birth-hint" aria-live="polite" style={{ minHeight: 34, marginBottom: 10, fontSize: 11.5, lineHeight: 1.5, color: ageInvalid ? '#DC2626' : 'var(--text-tertiary, #8B95A1)' }}>
              {isAdult && age !== null
                ? `✓ 만 ${age}세로 확인됐어요. 생년월일은 저장하거나 전송하지 않아요.`
                : ageInvalid
                  ? age === null ? '올바른 생년월일을 입력해주세요.' : '만 18세 미만은 서비스를 이용할 수 없어요.'
                  : '연·월·일 숫자 8자리를 입력해주세요. 생년월일은 저장하거나 전송하지 않아요.'}
            </div></>}

            {needsTerms && <ConsentCheck checked={agreeTerms} onChange={setAgreeTerms}>
              <Link href="/terms" target="_blank">이용약관</Link>에 동의해요
            </ConsentCheck>}
            {needsPrivacy && <ConsentCheck checked={agreePrivacy} onChange={setAgreePrivacy}>
              <Link href="/privacy" target="_blank">개인정보처리방침</Link>에 동의해요
            </ConsentCheck>}

            <button className={appUI.primaryButton}
              type="button"
              onClick={() => void confirm()}
              disabled={!canConfirm}
              style={{ width: '100%', marginTop: 16, border: 0, background: canConfirm ? 'var(--brand-fill)' : 'var(--text-secondary)', color: 'var(--on-brand-fg)' }}
            >
              {status === 'saving' ? '확인 중...' : '확인하고 계속하기'}
            </button>
          </>
        }

        <button className={appUI.textButton} type="button" onClick={onSignOut} style={{ width: '100%', marginTop: 12 }}>
          다른 계정으로 로그인
        </button>
      </div>
    </div>
  );
}

function ConsentCheck({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label style={{ display: 'flex', minHeight: 44, alignItems: 'center', gap: 9, marginTop: 2, fontSize: 13, color: 'var(--text-body)', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--brand-fill)' }} />
      <span>{children}</span>
    </label>
  );
}
