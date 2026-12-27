'use client';

import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { STOCK_KR } from '@/config/constants';
import { formatPct } from '@/utils/koreanNumber';
import {
  BUY_REASON_DISMISS_EVENT,
  parseDismissedBuyReasons,
  readDismissedBuyReasonsRaw,
  rememberDismissedBuyReason,
  selectBuyReasonRecall,
} from '@/utils/buyReasonRecall';
import appUI from '../ui/AppUI.module.css';
import styles from './BuyReasonRecall.module.css';

type Anchor = 'anchor-notes' | 'anchor-news';

function subscribeDismissed(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(BUY_REASON_DISMISS_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(BUY_REASON_DISMISS_EVENT, onChange);
  };
}
/**
 * 상세는 열린 뒤에 시세·소식·회사 설명을 차례로 그려 위쪽 높이가 계속 바뀐다.
 * 구역이 나타나면 그 위치로 옮기고, 위치가 멈출 때까지(최대 8초) 다시 맞춘다.
 * 사용자가 직접 스크롤하거나 키를 누르면 바로 멈춘다.
 */
function scrollToDetailSection(anchor: Anchor, onArrive: (target: HTMLElement) => void) {
  let userMoved = false;
  const stop = () => { userMoved = true; };
  const events = ['wheel', 'touchstart', 'keydown'] as const;
  events.forEach(name => window.addEventListener(name, stop, { passive: true }));
  const cleanup = () => events.forEach(name => window.removeEventListener(name, stop));
  let waited = 0;
  let elapsed = 0;
  let stableSince = 0;
  let lastTop = Number.NaN;
  let arrived = false;
  const tick = () => {
    if (userMoved) return cleanup();
    const target = document.getElementById(anchor);
    if (!target) {
      waited += 100;
      if (waited < 3000) window.setTimeout(tick, 100);
      else cleanup();
      return;
    }
    const top = target.getBoundingClientRect().top;
    if (!(Math.abs(top - lastTop) <= 2)) {
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
      stableSince = elapsed;
    }
    lastTop = target.getBoundingClientRect().top;
    if (!arrived) { arrived = true; onArrive(target); }
    elapsed += 150;
    if (elapsed - stableSince >= 900 || elapsed >= 8000) return cleanup();
    window.setTimeout(tick, 150);
  };
  window.setTimeout(tick, 120);
}

// 닫은 기록은 브라우저 저장소에 있다. 서버 렌더에서는 카드를 그리지 않는다(null).
const readDismissedSnapshot = () => readDismissedBuyReasonsRaw();
const serverDismissedSnapshot = () => null;

/**
 * 크게 오르거나 떨어진 날, 내가 적어둔 산 이유를 다시 보여준다.
 * 사용자의 말·적은 날짜·그날의 움직임만 보여주고 판단은 사용자에게 맡긴다(권유 문구 없음).
 */
export default function BuyReasonRecall() {
  const investing = usePortfolioStore(state => state.stocks.investing);
  const macroData = usePortfolioStore(state => state.macroData);
  const setAnalysisSymbol = usePortfolioStore(state => state.setAnalysisSymbol);
  const dismissedRaw = useSyncExternalStore(subscribeDismissed, readDismissedSnapshot, serverDismissedSnapshot);
  // 저장소 쓰기가 막힌 브라우저에서도 이번 화면에서는 닫히게 한다.
  const [closedHere, setClosedHere] = useState<ReadonlySet<string>>(() => new Set());
  // 시세 신선도 판단용 시계. 1분마다 갱신한다.
  const [now, setNow] = useState(() => Date.now());
  const titleId = useId();

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const recall = useMemo(() => {
    if (dismissedRaw === null) return null;
    const dismissed = new Set([...parseDismissedBuyReasons(dismissedRaw), ...closedHere]);
    return selectBuyReasonRecall({ investing: investing ?? [], quotes: macroData, now, dismissed });
  }, [investing, macroData, dismissedRaw, closedHere, now]);

  if (!recall) return null;

  const row = investing[recall.record.index];
  const name = STOCK_KR[recall.symbol] || row?.name || recall.symbol;
  const move = formatPct(recall.changePercent, 1);

  const openDetail = (anchor: Anchor, startNote = false) => {
    setAnalysisSymbol(recall.symbol, recall.record);
    scrollToDetailSection(anchor, target => {
      if (!startNote) return;
      target.querySelector<HTMLButtonElement>('button')?.click();
      window.setTimeout(() => target.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true }), 50);
    });
  };

  const close = () => {
    rememberDismissedBuyReason(recall.dismissKey);
    setClosedHere(previous => new Set([...previous, recall.dismissKey]));
    window.dispatchEvent(new Event(BUY_REASON_DISMISS_EVENT));
  };

  return (
    <section className={styles.card} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.title}>
        <span>{name}</span>
        <span className={styles.day}>{recall.dayLabel}</span>
        <span className={recall.changePercent > 0 ? styles.up : styles.down}>{move}</span>
      </h3>

      {recall.kind === 'note' ? (
        <>
          <p className={styles.lead}>{recall.noteLabel}에 이렇게 적어두셨어요</p>
          <blockquote className={styles.note}>
            {recall.note.emoji && <span className={styles.emoji} aria-hidden="true">{recall.note.emoji}</span>}
            <span className={styles.noteText}>“{recall.note.text.trim()}”</span>
          </blockquote>
        </>
      ) : (
        <p className={styles.lead}>왜 샀는지 한 줄 적어두면, 이렇게 크게 움직인 날 다시 보여드릴게요.</p>
      )}

      <div className={styles.actions}>
        {recall.kind === 'note' ? (
          <>
            <button type="button" className={appUI.secondaryButton} onClick={() => openDetail('anchor-notes')}>
              {recall.noteCount > 1 ? `메모 ${recall.noteCount}개 모두 보기` : '메모 보기'}
            </button>
            <button type="button" className={appUI.secondaryButton} onClick={() => openDetail('anchor-news')}>
              관련 소식 보기
            </button>
          </>
        ) : (
          <button type="button" className={appUI.secondaryButton} onClick={() => openDetail('anchor-notes', true)}>
            메모 남기기
          </button>
        )}
        <button type="button" className={`${appUI.textButton} ${styles.close}`} onClick={close}
          aria-label={`${name} 메모 카드 닫기`}>
          닫기
        </button>
      </div>
    </section>
  );
}
