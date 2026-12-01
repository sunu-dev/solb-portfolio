'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DeferredJoobiChat from './DeferredJoobiChat';
import { useNow } from '@/hooks/useNow';
import { useNoticeAcknowledgement } from '@/hooks/useNoticeAcknowledgement';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { usePortfolioStore } from '@/store/portfolioStore';
import { getStockCurrency } from '@/utils/stockCurrency';
import { getUsClockChangeNotice } from '@/utils/usClockChange';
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

/** A visible entry on the app shell, or inside the detail dialog's focus boundary. */
export default function JoobiAssistantLauncher({ symbol, name, inline = false, iconOnly = false }: { symbol?: string; name?: string; inline?: boolean; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [resumedSymbol, setResumedSymbol] = useState<string | undefined>(undefined);
  const { owner } = usePersonalDictionary();
  // 로그인 전에 적은 질문이 있으면 로그인 직후 질문창을 다시 열어 이어 쓰게 한다. 자동 전송은 하지 않는다.
  useEffect(() => {
    if (owner === 'guest' || inline || iconOnly || symbol) return;
    const pending = peekPendingQuestion();
    if (!pending) return;
    const frame = requestAnimationFrame(() => { setResumedSymbol(pending.symbol); setOpen(true); });
    return () => cancelAnimationFrame(frame);
  }, [owner, inline, iconOnly, symbol]);
  const now = useNow();
  const hasUsStocks = usePortfolioStore(state => [...state.stocks.investing, ...state.stocks.watching]
    .some(stock => !stock.demo && getStockCurrency(stock.symbol, stock.currency) === 'USD'));
  const showUsNotice = symbol ? getStockCurrency(symbol) === 'USD' : hasUsStocks;
  const notice = showUsNotice && now ? getUsClockChangeNotice(new Date(now)) : null;
  const acknowledged = useNoticeAcknowledgement(notice?.id);

  return <>
    <button type="button" className={`${styles.launcher} ${iconOnly ? styles.iconOnly : inline ? styles.inline : styles.floating}`}
      aria-label="주비에게 물어보기" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <JoobiAvatar size={iconOnly ? 38 : inline ? 28 : 48} />
      <span className={styles.label}><strong>{inline ? '질문하기' : '주비에게 물어보기'}</strong>
        <span className={inline && (!notice || acknowledged) ? 'sr-only' : undefined}>{notice && !acknowledged ? notice.title : symbol ? `${name || symbol}, 어떤 점이 궁금하세요?` : '궁금한 주식 이야기를 들려주세요'}</span></span>
    </button>
    {open && <AssistantDialog symbol={symbol ?? resumedSymbol} name={symbol ? name : undefined} showUsNotice={showUsNotice} now={now} onClose={() => { setOpen(false); setResumedSymbol(undefined); }} />}
  </>;
}
