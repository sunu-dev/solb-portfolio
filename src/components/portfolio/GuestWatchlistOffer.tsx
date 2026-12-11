'use client';

import { useState } from 'react';
import appUI from '../ui/AppUI.module.css';
import BottomSheet from '@/components/common/BottomSheet';
import { usePortfolioStore } from '@/store/portfolioStore';
import { STOCK_KR } from '@/config/constants';
import { readGuestWatchlist } from '@/lib/guestWatchlist';
import {
  addGuestWatchlistToAccount, canOfferGuestWatchlist, keepAccountWithoutGuestWatchlist,
  type GuestWatchTransferResult,
} from '@/lib/guestWatchlistTransfer';

const NAMES_SHOWN = 5;

/**
 * 로그인 후 한 번 묻는다: 로그인 전에 이 브라우저에 담은 관심 종목을 계정에 추가할지.
 * 자동으로 합치지 않는다. 추가·그대로 두기 어느 쪽이든 이 브라우저의 비로그인 목록은 지운다.
 * 닫기만 하면 이번 방문에서는 다시 묻지 않고, 목록은 남겨 다음 방문 때 다시 묻는다.
 */
export default function GuestWatchlistOffer() {
  const ready = usePortfolioStore(state => canOfferGuestWatchlist(state));
  // HomeContent renders after hydration on the client only, so the browser list is readable here.
  const [entries] = useState(() => readGuestWatchlist());
  const [phase, setPhase] = useState<'ask' | 'done' | 'closed'>('ask');
  const [result, setResult] = useState<GuestWatchTransferResult | null>(null);

  if (!entries.length || phase === 'closed' || (phase === 'ask' && !ready)) return null;

  const names = entries.map(entry => STOCK_KR[entry.symbol] || entry.name || entry.symbol);
  const shown = names.slice(0, NAMES_SHOWN).join(', ') + (names.length > NAMES_SHOWN ? ` 외 ${names.length - NAMES_SHOWN}개` : '');
  const close = () => setPhase('closed');

  return (
    <BottomSheet isOpen onClose={close} desktopVariant ariaLabel="관심 종목 옮기기">
      <div data-slot="guest-watchlist-offer" style={{ padding: '2px 20px 16px' }}>
        {phase === 'ask' ? <>
          <h2 style={{ fontSize: 19, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px', letterSpacing: '-0.02em', wordBreak: 'keep-all' }}>
            이 브라우저의 관심 종목 {entries.length}개를 내 계정에 추가할까요?
          </h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 6px', wordBreak: 'keep-all' }}>{shown}</p>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 18px', wordBreak: 'keep-all' }}>
            로그인 전에 담은 목록이에요. 어느 쪽을 골라도 이 브라우저에 따로 남은 목록은 지워져요.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={appUI.secondaryButton} style={{ flex: 1, minHeight: 48 }}
              onClick={() => { keepAccountWithoutGuestWatchlist(); close(); }}>
              그대로 두기
            </button>
            <button type="button" className={appUI.primaryButton} style={{ flex: 1, minHeight: 48 }}
              onClick={() => {
                const outcome = addGuestWatchlistToAccount(entries);
                if (!outcome) return;
                setResult(outcome);
                setPhase('done');
              }}>
              추가
            </button>
          </div>
        </> : <>
          <h2 role="status" style={{ fontSize: 19, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px', letterSpacing: '-0.02em', wordBreak: 'keep-all' }}>
            {result && result.added.length ? `관심 종목 ${result.added.length}개를 내 계정에 추가했어요` : '새로 추가할 관심 종목이 없었어요'}
          </h2>
          {result && result.alreadyInAccount.length > 0 && <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 6px' }}>
            {result.alreadyInAccount.length}개는 이미 계정에 있어서 그대로 뒀어요.
          </p>}
          {result && result.overLimit.length > 0 && <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 6px' }}>
            종목은 50개까지 등록할 수 있어서 {result.overLimit.length}개는 추가하지 못했어요.
          </p>}
          <button type="button" className={appUI.primaryButton} style={{ width: '100%', minHeight: 48, marginTop: 12 }} onClick={close}>
            확인
          </button>
        </>}
      </div>
    </BottomSheet>
  );
}
