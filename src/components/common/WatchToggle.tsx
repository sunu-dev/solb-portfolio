'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus, Check } from 'lucide-react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { STOCK_KR } from '@/config/constants';
import { addToWatchlist } from '@/lib/watchlistAccess';
import { isSingleStockLeverage } from '@/utils/leverageGuard';

const LeverageRiskGate = dynamic(() => import('@/components/portfolio/LeverageRiskGate'), { ssr: false });

/**
 * 관심 추가 어포던스 단일 컴포넌트 (SSOT) — 검색·AI촉·Movers·Cohort 등에서 동일 동사·룩.
 *
 * - 공통 중립 표면과 문구를 사용하고, 이미 관심인 상태는 비활성으로 표시.
 * - 추가 = 보유 0주 watching 엔트리(모든 호출부 동일 페이로드). 제거는 포트폴리오에서.
 * - 비로그인도 추가할 수 있다 — 이 브라우저에만 저장(addToWatchlist, 2026-12-11). 보유 등록은 계속 로그인 필요.
 * - 단일종목 레버리지는 검색 추가와 같은 위험 확인(LeverageRiskGate)을 거친다.
 * - 카드/행 안에 들어가므로 stopPropagation으로 부모 클릭(살펴보기 등)과 분리.
 */
export default function WatchToggle({ symbol, name, full = false }: { symbol: string; name?: string; full?: boolean }) {
  const upper = symbol.toUpperCase();
  const inWatching = usePortfolioStore((s) => s.stocks.watching.some((w) => w.symbol.toUpperCase() === upper));
  const companyName = STOCK_KR[symbol] || name || symbol;
  const [gateOpen, setGateOpen] = useState(false);

  return (
    <>
      <button
        onClick={(e) => {
          e.stopPropagation();
          if (inWatching) return;
          if (isSingleStockLeverage(symbol, `${companyName} ${name || ''}`)) { setGateOpen(true); return; }
          addToWatchlist({ symbol, name: companyName });
        }}
        disabled={inWatching}
        aria-pressed={inWatching}
        // The accessible name starts with the visible text (axe label-content-name-mismatch, 2026-12-11).
        aria-label={inWatching ? `관심 종목에 있어요 · ${companyName}` : `관심 추가 · ${companyName}`}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
          width: full ? '100%' : undefined,
          padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600, minHeight: 44,
          background: 'var(--bg-subtle)',
          color: inWatching ? 'var(--text-body)' : 'var(--text-primary)',
          border: 'none', cursor: inWatching ? 'default' : 'pointer', whiteSpace: 'nowrap',
        }}
      >
        {inWatching
          ? <><Check style={{ width: 12, height: 12 }} /> 관심</>
          : <><Plus style={{ width: 12, height: 12 }} /> 관심 추가</>}
      </button>
      {/* The gate renders inside clickable cards (Movers rows); keep its clicks from opening the card. */}
      {gateOpen && (
        <span onClick={(e) => e.stopPropagation()} style={{ display: 'contents' }}>
          <LeverageRiskGate
            isOpen
            symbol={upper}
            name={companyName}
            onConfirm={() => { setGateOpen(false); addToWatchlist({ symbol, name: companyName }); }}
            onCancel={() => setGateOpen(false)}
          />
        </span>
      )}
    </>
  );
}
