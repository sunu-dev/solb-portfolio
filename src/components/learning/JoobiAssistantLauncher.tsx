'use client';

import { useEffect, useRef, useState } from 'react';
import { useHideOnScrollDown } from '@/hooks/useHideOnScrollDown';
import { createPortal } from 'react-dom';
import DeferredJoobiChat from './DeferredJoobiChat';
import { useNow } from '@/hooks/useNow';
import { useNoticeAcknowledgement } from '@/hooks/useNoticeAcknowledgement';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { usePortfolioStore } from '@/store/portfolioStore';
import { getStockCurrency } from '@/utils/stockCurrency';
import { getUsMarketNotice } from '@/utils/usClockChange';
import UsMarketClockNotice from '@/components/portfolio/UsMarketClockNotice';
import { usePersonalDictionary } from './PersonalLearningProvider';
import JoobiAvatar from './JoobiAvatar';
import { peekPendingQuestion } from '@/lib/joobiPendingQuestion';
import styles from './JoobiAssistantLauncher.module.css';

function AssistantDialog({ symbol, name, showUsNotice, now, onClose }: {
  symbol?: string; name?: string; showUsNotice: boolean; now: number; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const { owner } = usePersonalDictionary();
  useFocusTrap(true, panel, onClose);
  useModalViewport(true, viewport);

  return createPortal(<div ref={viewport} className={styles.overlay} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className={styles.dialog} role="dialog" aria-modal="true" aria-label="주비에게 물어보기" tabIndex={-1}>
      <div className={styles.body}>
        <DeferredJoobiChat key={`${owner}:${symbol ?? 'general'}`} symbol={symbol} name={name} onClose={onClose} embedded notice={showUsNotice ? <UsMarketClockNotice now={now} compact /> : undefined} />
      </div>
    </div>
  </div>, document.body);
}

/**
 * Joobi always sits at the bottom right (2026-12-07): on the app shell, and inside the stock detail
 * dialog (`inDialog`) so it stays within that dialog's focus boundary and asks about that stock.
 */
export default function JoobiAssistantLauncher({ symbol, name, inDialog = false }: { symbol?: string; name?: string; inDialog?: boolean }) {
  const [open, setOpen] = useState(false);
  const [resumedSymbol, setResumedSymbol] = useState<string | undefined>(undefined);
  const { owner } = usePersonalDictionary();
  // 로그인 전에 적은 질문이 있으면 로그인 직후 질문창을 다시 열어 이어 쓰게 한다. 자동 전송은 하지 않는다.
  useEffect(() => {
    if (owner === 'guest' || inDialog || symbol) return;
    const pending = peekPendingQuestion();
    if (!pending) return;
    const frame = requestAnimationFrame(() => { setResumedSymbol(pending.symbol); setOpen(true); });
    return () => cancelAnimationFrame(frame);
  }, [owner, inDialog, symbol]);
  const now = useNow();
  const hasUsStocks = usePortfolioStore(state => [...state.stocks.investing, ...state.stocks.watching]
    .some(stock => !stock.demo && getStockCurrency(stock.symbol, stock.currency) === 'USD'));
  const showUsNotice = symbol ? getStockCurrency(symbol) === 'USD' : hasUsStocks;
  const notice = showUsNotice && now ? getUsMarketNotice(new Date(now)) : null;
  const acknowledged = useNoticeAcknowledgement(notice?.id);
  // Phones only (CSS): slide away while reading down, back on scroll up.
  const scrolledAway = useHideOnScrollDown(!open);
  const prompt = notice && !acknowledged ? notice.title : symbol ? `${name || symbol}, 어떤 점이 궁금하세요?` : '궁금한 주식 이야기를 들려주세요';

  return <>
    <button type="button" className={`${styles.launcher} ${styles.floating}${inDialog ? ` ${styles.inDialog}` : ''}${scrolledAway ? ` ${styles.scrolledAway}` : ''}`}
      // Phones hide the text, so the button keeps a name; on wider screens it holds the visible text (WCAG 2.5.3).
      // The space after <strong> keeps the text "주비에게 물어보기 궁금한…" instead of running the two lines together.
      aria-label={`주비에게 물어보기 ${prompt}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <JoobiAvatar size={48} />
      <span className={styles.label}><strong>주비에게 물어보기</strong>{' '}
        <span>{prompt}</span></span>
    </button>
    {open && <AssistantDialog symbol={symbol ?? resumedSymbol} name={symbol ? name : undefined} showUsNotice={showUsNotice} now={now} onClose={() => { setOpen(false); setResumedSymbol(undefined); }} />}
  </>;
}
