'use client';

import { Activity, ArrowUpRight, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMarketWatch } from '@/hooks/useMarketWatch';
import { useSidecarHoldings } from '@/hooks/useSidecarHoldings';
import { sidecarIsLive, type SidecarNotice } from '@/lib/marketWatch';
import { acknowledgeNotice, isNoticeAcknowledged } from '@/lib/noticeAcknowledgement';
import { currentSidecarCoverage, nextSidecarBoundary, sidecarMarketNames, todaySidecars, type MarketHolding } from '@/lib/sidecarPresentation';
import { usePortfolioStore } from '@/store/portfolioStore';
import reading from '../ui/ReadingUI.module.css';
import styles from './SidecarNoticeBar.module.css';

const koreaClock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function SidecarRow({ notice, live, holdings, detail, onStock }: {
  notice: SidecarNotice; live: boolean; holdings: MarketHolding[]; detail?: MarketHolding; onStock: (symbol: string) => void;
}) {
  const row = useRef<HTMLDetailsElement>(null);
  const stage = notice.phase === 'triggered' ? live ? 'live' : 'record' : notice.phase;
  const market = sidecarMarketNames[notice.market];
  const direction = notice.direction === 'buy' ? '매수' : notice.direction === 'sell' ? '매도' : '';
  const verb = stage === 'live' ? '발동 중' : stage === 'released' ? '해제 공시' : stage === 'withdrawn' ? '정정·취소 공시' : '발동 기록';
  const triggerTime = notice.phase === 'triggered' && notice.triggeredAt && Number.isFinite(Date.parse(notice.triggeredAt)) && notice.triggeredAt;
  const stamp = triggerTime || notice.publishedAt;
  const title = [market, direction, '사이드카', verb].filter(Boolean).join(' ');

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const clear = () => { delete element.dataset.sidecarPulse; };
    if (!live || !notice.triggeredAt) { clear(); return; }
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const id = `sidecar-${notice.market.toLowerCase()}-${notice.direction}-${Date.parse(notice.triggeredAt)}`;
    const pulse = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || !sidecarIsLive(notice, Date.now())) return;
      if (isNoticeAcknowledged(id) || !acknowledgeNotice(id) || preference.matches) return;
      element.dataset.sidecarPulse = '';
    };
    pulse();
    element.addEventListener('animationend', clear);
    preference.addEventListener('change', clear);
    document.addEventListener('visibilitychange', pulse);
    return () => {
      element.removeEventListener('animationend', clear);
      preference.removeEventListener('change', clear);
      document.removeEventListener('visibilitychange', pulse);
    };
  }, [live, notice]);

  return <details ref={row} className={styles.row} data-sidecar-market={notice.market} data-sidecar-state={stage}>
    <summary className={`${reading.disclosure} ${styles.summary}`}>
      <Activity size={18} strokeWidth={1.8} aria-hidden="true" />
      <span className={styles.copy}><strong>{title}</strong>
        <span className={styles.meta}><time dateTime={stamp}>{koreaClock.format(new Date(stamp))} {triggerTime ? '발동' : '공시'} (한국시간)</time>
          {detail ? <span data-sidecar-holdings>{detail.name} 상장 시장</span>
            : holdings.length > 0 && <span data-sidecar-holdings>내 보유 {holdings.length}종목</span>}</span>
      </span>
    </summary>
    <div className={styles.body}>
      <p>{notice.phase === 'withdrawn' ? '거래소에서 앞선 공시를 정정하거나 취소했어요. 변경된 내용을 원문에서 확인할 수 있어요.'
        : notice.phase === 'released' ? '거래소가 프로그램매매 주문의 제한을 해제했다고 공시했어요.'
        : `${market}의 프로그램매매 ${direction ? direction + ' ' : ''}주문 효력을 발동 시각부터 5분간 제한하는 조치예요.`}</p>
      <p>개별 종목의 거래정지나 내 주문의 체결 상태는 증권사에서 따로 확인해 주세요.</p>
      {!detail && holdings.length > 0 && <div className={styles.owned}><span>이 시장에 상장된 내 보유 종목</span>
        <ul>{holdings.map(stock => <li key={stock.symbol}><button type="button" onClick={() => onStock(stock.symbol)}>{stock.name}<ChevronRight size={14} aria-hidden="true" /></button></li>)}</ul></div>}
      <a href={notice.sourceUrl} target="_blank" rel="noopener noreferrer" data-sidecar-source>한국거래소 공시 원문 <ArrowUpRight size={14} aria-hidden="true" /><span className="sr-only"> (새 창)</span></a>
    </div>
  </details>;
}

export default function SidecarNoticeBar({ holdingSymbol }: { holdingSymbol?: string } = {}) {
  const { data, error } = useMarketWatch();
  const [now, setNow] = useState(Date.now);
  const investing = usePortfolioStore(state => state.stocks.investing);
  const openStock = usePortfolioStore(state => state.setAnalysisSymbol);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const time = Date.now();
      setNow(time);
      clearTimeout(timer);
      timer = setTimeout(update, nextSidecarBoundary(data, time) - time);
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pageshow', update);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', update); window.removeEventListener('pageshow', update); };
  }, [data]);
  const notices = todaySidecars(data, now);
  const holdings = useSidecarHoldings(investing, notices.length > 0);
  const symbol = holdingSymbol?.trim().toUpperCase();
  const related = notices.map(notice => ({ notice, detail: holdings[notice.market].find(stock =>
    stock.symbol === symbol || stock.symbol.slice(0, 6) === symbol) }));
  const visible = related.filter(({ notice, detail }) => symbol ? !!detail : notice.market === 'KOSPI' || holdings[notice.market].length > 0);
  if (!visible.length || !data) return null;
  return <section className={styles.band} aria-label="오늘의 거래소 시장조치" data-sidecar-location={symbol ? 'holding' : 'home'}>{visible.map(({ notice, detail }) =>
    <SidecarRow key={notice.market} notice={notice} detail={detail} live={currentSidecarCoverage(data, !!error, notice, now)}
      holdings={holdings[notice.market]} onStock={openStock} />)}</section>;
}
