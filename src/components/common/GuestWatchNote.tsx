'use client';

import { usePortfolioStore } from '@/store/portfolioStore';
import { GUEST_WATCHLIST_NOTE } from '@/lib/guestWatchlist';

/** 비로그인 관심 종목이 보이는 자리의 저장 위치 안내. 비로그인 관심 항목이 있을 때만 나온다. */
export default function GuestWatchNote({ style }: { style?: React.CSSProperties }) {
  const hasGuestWatch = usePortfolioStore((s) => s.stocks.watching.some((w) => w.guestWatch));
  if (!hasGuestWatch) return null;
  return (
    <p
      role="note"
      data-slot="guest-watch-note"
      style={{
        margin: '0 0 12px', padding: '8px 12px', borderRadius: 10,
        background: 'var(--bg-subtle)', color: 'var(--text-secondary)',
        fontSize: 12, lineHeight: 1.5, wordBreak: 'keep-all',
        ...style,
      }}
    >
      {GUEST_WATCHLIST_NOTE}
    </p>
  );
}
