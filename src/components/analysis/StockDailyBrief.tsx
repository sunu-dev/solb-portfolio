'use client';

import { useEffect, useState } from 'react';
import { BRIEF_TARGETS, isBriefDelayed, publicDailyBrief, type DailyBrief } from '@/lib/stockDailyBrief';
import readingUI from '../ui/ReadingUI.module.css';
import styles from './StockDailyBrief.module.css';

type Feed = { status: 'ok' | 'pending' | 'unsupported'; brief: DailyBrief | null };

const koreanTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const koreanDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
});

const usDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
/** "2026-12-09" → "12월 9일" (화면 날짜 표기 통일). */
const monthDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일` : day;

function briefTime(at: string, format: Intl.DateTimeFormat) {
  const stamp = Date.parse(at);
  return Number.isFinite(stamp) ? <time dateTime={at}>{format.format(stamp)} · 한국시간</time> : '미확인';
}

export function StockDailyBriefContent({ brief, quoteAt }: { brief: DailyBrief; quoteAt?: Date | null }) {
  const b = publicDailyBrief(brief);
  const rows = [b.quote, ...b.comparisons];
  // The brief is built after each US close. While a newer session's quote is on screen, it is the previous trading day.
  const earlier = !!quoteAt && Number.isFinite(quoteAt.getTime()) && b.quote.day < usDay.format(quoteAt);
  return <section className={styles.brief} aria-label="최근 거래일 브리핑">
    <p className={styles.kicker}><time dateTime={b.quote.day}>{monthDay(b.quote.day)}</time> 미국 거래일 마감{earlier ? ' · 지난 거래일' : ''}</p>
    <h3 className={styles.title}>{earlier ? '지난 거래일, 업종과 비교한 등락률' : b.comparisons.length ? '시장과 비교한 등락률' : '이 종목의 등락률'}</h3>
    <p className={styles.basis}>전 거래일 종가 대비</p>
    <dl className={styles.comparisons}>
      {rows.map(q => <div key={q.symbol}>
        <dt>{q.label}</dt>
        <dd data-direction={q.change > 0 ? 'up' : q.change < 0 ? 'down' : 'flat'}>
          {q.change > 0 ? '+' : ''}{q.change.toFixed(2)}%
        </dd>
      </div>)}
    </dl>
    <p className={styles.summary}>등락률은 가격의 변화를 보여줘요. 움직인 이유는 그날의 공시와 보도를 함께 살펴봐야 해요.</p>
    {isBriefDelayed(b.checkedAt) && <p className={styles.status} role="status">갱신이 늦어 마지막으로 확인한 거래일을 표시했어요.</p>}
    <details className={styles.details}>
      <summary className={readingUI.disclosure}>비교 기준과 출처</summary>
      <p>{b.summary}</p>
      <p>업종 ETF는 해당 업종에 투자하는 미국 상장 상품이에요. 변동 폭은 과거 최대 60거래일과 비교하고, 자료가 40일 미만이면 평소 대비 판정을 생략해요.</p>
      <a href={`https://finance.yahoo.com/quote/${encodeURIComponent(b.symbol)}/history/`} target="_blank" rel="noopener noreferrer">Yahoo Finance 가격 자료</a>
      <p className={styles.meta}>시세 관측 {briefTime(b.quote.at, koreanTime)}</p>
      {b.sources.length > 0 && <>
        <h4>함께 살펴볼 보도</h4>
        <ul>{b.sources.map(source => <li key={source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
          <span className={styles.meta}>{source.publisher} · {source.searched ? '검색일' : '발행일'} {briefTime(source.at, koreanDate)}</span>
        </li>)}</ul>
      </>}
      {b.warnings.map(warning => <p key={warning} className={styles.meta}>{warning}</p>)}
    </details>
  </section>;
}

function DailyBriefFeed({ symbol, quoteAt }: { symbol: string; quoteAt?: Date | null }) {
  const [feed, setFeed] = useState<Feed | 'error' | null>(null);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/stock-daily-brief?symbol=${encodeURIComponent(symbol)}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw new Error('unavailable');
        const result: Feed = await response.json();
        if (result.status === 'ok' && (result.brief?.symbol !== symbol || result.brief.quote.symbol !== symbol)) throw new Error('invalid_brief');
        if (!controller.signal.aborted) setFeed(result);
      } catch {
        if (!controller.signal.aborted) setFeed('error');
      }
    }
    void load();
    return () => controller.abort();
  }, [symbol, request]);

  if (feed === 'error') return <aside className={styles.availability} aria-label="최근 거래일 브리핑">
    <p role="status">거래일 브리핑을 불러오지 못했어요.</p>
    <button type="button" onClick={() => { setFeed(null); setRequest(value => value + 1); }}>다시 불러오기</button>
  </aside>;
  if (feed?.status === 'unsupported') return null;
  if (feed?.brief) return <StockDailyBriefContent brief={feed.brief} quoteAt={quoteAt} />;
  return <p className={styles.availability} role="status">{feed ? '첫 거래일 브리핑을 준비하고 있어요.' : '최근 거래일 브리핑을 확인하고 있어요…'}</p>;
}

export default function StockDailyBrief({ symbol, quoteAt }: { symbol: string; quoteAt?: Date | null }) {
  const ticker = symbol.toUpperCase();
  return BRIEF_TARGETS.some(([target]) => target === ticker) ? <DailyBriefFeed key={ticker} symbol={ticker} quoteAt={quoteAt} /> : null;
}
