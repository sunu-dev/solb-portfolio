'use client';

import { useState, useEffect } from 'react';
import { Compass, X } from 'lucide-react';
import { logTourEvent } from '@/lib/tourTelemetry';
import { usePortfolioStore } from '@/store/portfolioStore';

/**
 * 비로그인 방문자 둘러보기 진입 + 체험 모드 인디케이터 (목표 B).
 *
 * 2상태:
 * - 진입(데모 없음): "샘플로 둘러보기" → loadGuestDemo(샘플 보유 주입)+demo_started/sample_loaded+home 게스트 투어.
 * - 체험 모드(데모 활성): "체험 모드 · 로그인하면 내 종목으로" + 로그인 CTA. ×=clearGuestDemo(체험 종료).
 *
 * 데모는 demo:true라 partialize 제외(세션 한정)·서버 미동기화·로그인 시 clearGuestDemo. page.tsx에서 {!user && !authLoading}.
 *
 * 빈 홈(내 주식 탭·등록 종목 0)에서는 진입 배너를 숨긴다. 그 화면은 노란 시작 카드의 '예시로 먼저 둘러보기'
 * 하나로 체험을 연다(2026-12-11 홈 한 초점). 체험 모드 안내는 어느 화면에서든 그대로 보인다.
 */

const DISMISS_KEY = 'solb_guest_banner_dismissed';

const bannerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10,
  // Buttons inside carry the 44px hit area, so the banner itself needs almost no vertical padding (2026-12-12).
  padding: '2px 2px 2px 12px', borderRadius: 12, marginBottom: 16,
  background: 'var(--bg-subtle)', border: '1px solid var(--border-light)',
};

const closeBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 44, height: 44, borderRadius: 10,
  background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-tertiary)', padding: 0, flexShrink: 0, lineHeight: 1,
};

export default function GuestTourBanner() {
  const demoActive = usePortfolioStore(s => s.stocks.investing.some(st => st.demo));
  const loadGuestDemo = usePortfolioStore(s => s.loadGuestDemo);
  const clearGuestDemo = usePortfolioStore(s => s.clearGuestDemo);
  const emptyHome = usePortfolioStore(s => s.currentSection === 'portfolio'
    && !s.stocks.investing.length && !s.stocks.watching.length && !s.stocks.sold.length);
  const [checked, setChecked] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try { setDismissed(!!sessionStorage.getItem(DISMISS_KEY)); } catch { /* ignore */ }
      setChecked(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // 소개 페이지의 '샘플로 둘러보기'(/?sample=1)는 한 번에 체험을 시작한다(예전에는 홈에서 한 번 더 눌러야 했다).
  // 새로고침·뒤로가기로 다시 시작하지 않게 주소에서 바로 지운다.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('sample') !== '1') return;
    url.searchParams.delete('sample');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    if (usePortfolioStore.getState().stocks.investing.some(st => st.demo)) return;
    logTourEvent('demo_started', { from: 'about' });
    usePortfolioStore.getState().loadGuestDemo();
    logTourEvent('demo_sample_loaded');
    window.dispatchEvent(new CustomEvent('solb-tour-run', { detail: { chapter: 'home' } }));
  }, []);

  if (!checked) return null;
  // 체험 모드 중엔 디스미스와 무관하게 항상 표시(데모 상태 명시). 아니면 디스미스 전까지 진입 배너.
  if (!demoActive && (dismissed || emptyHome)) return null;

  const startDemo = () => {
    logTourEvent('demo_started', { from: 'banner' });
    loadGuestDemo();
    logTourEvent('demo_sample_loaded');
    window.dispatchEvent(new CustomEvent('solb-tour-run', { detail: { chapter: 'home' } }));
  };

  if (demoActive) {
    return (
      <div style={bannerStyle}>
        <span style={{ fontSize: 17, flexShrink: 0 }}>🧪</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>체험 모드 · 샘플 데이터예요. </span>
          <button
            onClick={() => { logTourEvent('demo_to_login', { from: 'demo-banner' }); window.dispatchEvent(new CustomEvent('open-login')); }}
            className="reading-copy"
            style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            로그인하면 내 종목으로 시작 →
          </button>
        </div>
        <button onClick={() => clearGuestDemo()} aria-label="체험 모드 종료" style={closeBtnStyle}>
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <div style={bannerStyle}>
      <Compass size={18} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
      <button
        onClick={startDemo}
        style={{ flex: 1, display: 'flex', alignItems: 'center', minHeight: 44, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
      >
        <span className="reading-copy" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>샘플로 주비 둘러보기 →</span>
      </button>
      <button
        onClick={() => { try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ } setDismissed(true); }}
        aria-label="둘러보기 배너 닫기"
        style={closeBtnStyle}
      >
        <X size={16} />
      </button>
    </div>
  );
}
