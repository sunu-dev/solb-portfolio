'use client';

import { useEffect, useRef, useState } from 'react';
import { useHideOnScrollDown } from '@/hooks/useHideOnScrollDown';
import { createPortal } from 'react-dom';
import DeferredJoobiChat from './DeferredJoobiChat';
import { useNow } from '@/hooks/useNow';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { usePortfolioStore } from '@/store/portfolioStore';
import { getStockCurrency, type StockCurrency } from '@/utils/stockCurrency';
import UsMarketClockNotice from '@/components/portfolio/UsMarketClockNotice';
import { usePersonalDictionary } from './PersonalLearningProvider';
import JoobiAvatar from './JoobiAvatar';
import { peekPendingQuestion } from '@/lib/joobiPendingQuestion';
import { readAskLink } from '@/lib/joobiAskLink';
import styles from './JoobiAssistantLauncher.module.css';

function AssistantDialog({ symbol, name, showUsNotice, now, onClose, initialQuestion }: {
  symbol?: string; name?: string; showUsNotice: boolean; now: number; onClose: () => void; initialQuestion?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const { owner } = usePersonalDictionary();
  useFocusTrap(true, panel, onClose);
  useModalViewport(true, viewport);

  return createPortal(<div ref={viewport} className={styles.overlay} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className={styles.dialog} role="dialog" aria-modal="true" data-usage-feature="assistant" aria-label="주비에게 물어보기" tabIndex={-1}>
      <div className={styles.body}>
        <DeferredJoobiChat key={`${owner}:${symbol ?? 'general'}`} symbol={symbol} name={name} onClose={onClose} embedded initialQuestion={initialQuestion} notice={showUsNotice ? <UsMarketClockNotice now={now} compact /> : undefined} />
      </div>
    </div>
  </div>, document.body);
}

type StockLike = { symbol: string; currency?: StockCurrency; demo?: boolean };

/**
 * Whether the chat should carry the US clock-change notice: the US stock being read, or, outside a stock,
 * any real (non-sample) US holding or watch. The notice itself lives in the chat and on the home dashboard,
 * never in the launcher's subtitle (2026-12-11 decision P2).
 */
export function needsUsClockNotice(symbol: string | undefined, stocks: { investing: StockLike[]; watching: StockLike[] }) {
  if (symbol) return getStockCurrency(symbol) === 'USD';
  return [...stocks.investing, ...stocks.watching].some(stock => !stock.demo && getStockCurrency(stock.symbol, stock.currency) === 'USD');
}

/**
 * Joobi's entry. On the app shell it floats at the bottom right. Inside the stock detail dialog (`inDialog`) it
 * stays within that dialog's focus boundary and asks about that stock: on wide screens the same floating button,
 * on phones a bar docked under the dialog's scroll area so it never covers what is being read (2026-12-11 P2).
 * The subtitle is always a fixed purpose line, not a notice title.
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
  // 소개 화면·홍보 글의 "주비에게 물어보기" 링크(/?ask=1, /?ask=질문, /?stock=종목&ask=질문)는 맞는 자리의 질문창을 바로 연다.
  // 홈의 질문창은 종목이 없는 링크만, 종목 화면의 질문창은 그 종목 링크만 받는다. 주소에서는 한 번만 읽고 지운다.
  const [linkedQuestion, setLinkedQuestion] = useState<string | undefined>(undefined);
  useEffect(() => {
    const link = readAskLink(window.location.search);
    if (!link) return;
    if (inDialog ? link.symbol !== symbol?.toUpperCase() : !!(link.symbol || symbol)) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('ask');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    // 주소를 이미 지웠으므로 개발 모드의 두 번째 실행에서는 열 수 없다 — 프레임을 취소하지 않는다.
    requestAnimationFrame(() => { setLinkedQuestion(link.question); setOpen(true); });
  }, [inDialog, symbol]);
  const now = useNow();
  const showUsNotice = usePortfolioStore(state => needsUsClockNotice(symbol, state.stocks));
  // Phones only (CSS): slide away while reading down, back on scroll up. The stock detail's docked bar takes
  // its own space under the scroll area, so it never needs to hide.
  const scrolledAway = useHideOnScrollDown(!open && !inDialog);
  const prompt = symbol ? `${name || symbol}, 어떤 점이 궁금하세요?` : '궁금한 주식 이야기를 들려주세요';

  const button = <button type="button" className={`${styles.launcher} ${styles.floating}${inDialog ? ` ${styles.inDialog}` : ''}${scrolledAway ? ` ${styles.scrolledAway}` : ''}`}
    // Phones on the app shell hide the text, so the button keeps a name; elsewhere it holds the visible text and
    // the name starts with it (WCAG 2.5.3). The space after <strong> keeps "주비에게 물어보기 궁금한…" apart.
    aria-label={`주비에게 물어보기 ${prompt}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
    <JoobiAvatar size={48} eager />
    <span className={styles.label}><strong>주비에게 물어보기</strong>{' '}
      <span>{prompt}</span></span>
  </button>;

  return <>
    {/* The dock is `display: contents` on wide screens, so the button floats there exactly as on the app shell. */}
    {inDialog ? <div className={styles.dock} data-joobi-dock>{button}</div> : button}
    {open && <AssistantDialog symbol={symbol ?? resumedSymbol} name={symbol ? name : undefined} showUsNotice={showUsNotice} now={now} initialQuestion={linkedQuestion} onClose={() => { setOpen(false); setResumedSymbol(undefined); setLinkedQuestion(undefined); }} />}
  </>;
}
