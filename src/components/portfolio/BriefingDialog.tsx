'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useEconomicEvents } from '@/hooks/useEconomicEvents';
import { recentResults, unseenResults } from '@/lib/economicEvents';

// The briefing (with economic explanations and the exploration library behind them) loads the first time the
// dialog opens, not with every page (2026-12-09).
const MorningBriefing = dynamic(() => import('./MorningBriefing'), {
  loading: () => <p role="status" style={{ padding: 24 }}>오늘의 브리핑을 불러오고 있어요…</p>,
});

/** Focus the briefing title once the lazily loaded content has rendered it. */
function focusTitleWhenReady(element: HTMLDialogElement) {
  let tries = 0;
  const tick = () => {
    const title = element.querySelector<HTMLElement>('[data-briefing-title]');
    if (title) { title.focus({ preventScroll: true }); return; }
    if (element.open && ++tries < 180) requestAnimationFrame(tick);
  };
  tick();
}
import { isGuideId } from '@/lib/guideNotebook';
import { canShowAutomaticPrompt } from '@/lib/automaticPrompt';

const SEEN_KEY = 'solb_briefing_login_v1';

export default function BriefingDialog({ userId, signedInAt, ready }: {
  userId?: string;
  signedInAt?: string;
  ready: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const shown = useRef<string | null>(null);
  const { data } = useEconomicEvents();
  const checkedResults = useRef<string | null>(null);
  const dismissed = useRef<string | null>(null);
  const close = useCallback(() => dialog.current?.close(), []);
  const open = useCallback(() => {
    const element = dialog.current;
    if (!element || element.open) return false;
    setOpened(true);
    element.showModal();
    focusTitleWhenReady(element);
    return true;
  }, []);
  const openAutomatically = useCallback(() => canShowAutomaticPrompt() && open(), [open]);
  const markSeen = () => {
    if (!userId) return;
    dismissed.current = userId;
    const keys = recentResults(data?.events || []).slice(0, 1).map(e => e.key);
    try {
      const raw = JSON.parse(localStorage.getItem(`joobi_economic_seen:${userId}`) || '[]');
      const previous = Array.isArray(raw) ? raw.filter(k => typeof k === 'string') : [];
      localStorage.setItem(`joobi_economic_seen:${userId}`, JSON.stringify([...new Set([...previous, ...keys])].slice(-100)));
    } catch { /* storage disabled; only suppress this visit */ }
  };

  useEffect(() => {
    if (!ready || !userId || !data || checkedResults.current === userId || dismissed.current === userId) return;
    checkedResults.current = userId;
    let seen: string[] = [];
    try { const raw = JSON.parse(localStorage.getItem(`joobi_economic_seen:${userId}`) || '[]'); if (Array.isArray(raw)) seen = raw; } catch { /* storage disabled */ }
    // Skip this visit instead of queueing a popup that interrupts the next task.
    // This does not mark unseen results as read; the menu still opens the briefing.
    if (unseenResults(recentResults(data.events).slice(0, 1), seen).length) openAutomatically();
  }, [ready, userId, data, openAutomatically]);

  useEffect(() => {
    const openGuide = (event: Event) => {
      if (isGuideId((event as CustomEvent).detail?.id) && dialog.current?.open) dialog.current.close();
    };
    window.addEventListener('open-briefing', open);
    window.addEventListener('open-market-guide', openGuide);
    return () => {
      window.removeEventListener('open-briefing', open);
      window.removeEventListener('open-market-guide', openGuide);
    };
  }, [open]);

  useEffect(() => {
    if (!userId || !signedInAt || !ready) return;
    const login = `${userId}:${signedInAt}`;
    if (shown.current === login) return;
    try {
      if (localStorage.getItem(SEEN_KEY) === login) return;
    } catch { /* 메모리에서 중복 열림 방지 */ }
    const frame = requestAnimationFrame(() => {
      if (!dialog.current) return;
      shown.current = login;
      if (openAutomatically()) {
        try { localStorage.setItem(SEEN_KEY, login); } catch { /* storage 차단 */ }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [userId, signedInAt, ready, openAutomatically]);

  return (
    <dialog ref={dialog} className="briefing-dialog" aria-label="오늘의 브리핑" onClose={markSeen}
      onClick={event => { if (event.target === dialog.current) close(); }}>
      <div>
        {opened && <MorningBriefing onClose={close} />}
      </div>
    </dialog>
  );
}
