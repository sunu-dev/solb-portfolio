'use client';

import { useEffect, useId, useState } from 'react';
import { useNow } from '@/hooks/useNow';
import { describeEarnings, EARNINGS_SOURCE_URL, selectEarningsDisplay, type StockEarningsPayload } from '@/lib/stockEarningsSchedule';
import { isKoreanStockSymbol } from '@/utils/stockCurrency';
import styles from './StockEarningsDate.module.css';

/** 같은 종목을 다시 열 때 다시 받지 않는다. 서버도 15분 캐시라 30분이면 충분하다. */
const CACHE_MS = 30 * 60 * 1000;
const cache = new Map<string, { payload: StockEarningsPayload; at: number }>();

function cached(symbol: string): StockEarningsPayload | null {
  const entry = cache.get(symbol);
  return entry && Date.now() - entry.at < CACHE_MS ? entry.payload : null;
}

function EarningsFeed({ symbol }: { symbol: string }) {
  const headingId = useId();
  const now = useNow();
  const [payload, setPayload] = useState<StockEarningsPayload | null>(() => cached(symbol));
  useEffect(() => {
    if (cached(symbol)) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/stock-earnings?symbol=${encodeURIComponent(symbol)}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) return;
        const result: StockEarningsPayload = await response.json();
        if (result?.symbol !== symbol || !Array.isArray(result.events)) return;
        if (result.events.length) cache.set(symbol, { payload: result, at: Date.now() });
        if (!controller.signal.aborted) setPayload(result);
      } catch { /* 일정을 모르면 아무것도 보여주지 않는다. */ }
    })();
    return () => controller.abort();
  }, [symbol]);

  // 시각을 모르는 첫 렌더(now=0)와 일정이 없는 종목은 빈 카드를 만들지 않는다.
  if (!payload || !now) return null;
  const display = selectEarningsDisplay(payload.events, now);
  if (!display) return null;
  const copy = describeEarnings(display, now);
  return <section className={styles.section} aria-labelledby={headingId} data-earnings={display.kind}>
    <h3 id={headingId} className={styles.title}>{copy.headline}</h3>
    <p className={styles.meta}>{copy.timing}</p>
    {copy.results && <ul className={styles.results}>{copy.results.map(line => <li key={line}>{line}</li>)}</ul>}
    <p className={styles.meaning}>{copy.meaning}</p>
    <p className={styles.source}>
      {copy.results ? '일정·숫자' : '일정'} 출처: <a href={EARNINGS_SOURCE_URL} target="_blank" rel="noopener noreferrer">Finnhub 실적 일정</a> · {copy.results ? '회사 발표문과 회계 기준이 다를 수 있어요.' : '회사 사정에 따라 날짜가 바뀔 수 있어요.'}
    </p>
  </section>;
}

/** 미국 종목만. 국내 종목은 공시(OpenDART) 연결 전이라 아무것도 그리지 않는다. */
export default function StockEarningsDate({ symbol }: { symbol: string }) {
  const ticker = symbol.trim().toUpperCase();
  if (!ticker || isKoreanStockSymbol(ticker)) return null;
  return <EarningsFeed key={ticker} symbol={ticker} />;
}
