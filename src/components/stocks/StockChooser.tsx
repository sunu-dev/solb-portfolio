'use client';

import { useEffect, useId } from 'react';
import { Search } from 'lucide-react';
import { useStockSearch, type LoadedGlance } from '@/hooks/useStockGlances';
import { changeText, glanceMarket } from '@/lib/stockGlance';
import { EXAMPLE_PICKS, MAX_STOCK_PICKS, hasPick, type StockPick } from '@/lib/stockPicks';
import styles from './StockChooser.module.css';

export function changeTone(changePct: number | undefined) {
  if (!changePct) return styles.flat;
  return changePct > 0 ? styles.up : styles.down;
}
const marketName = (symbol: string) => glanceMarket(symbol) === 'kr' ? '국내' : '미국';

/** 예시 종목 단추와 회사 이름 찾기. 소개 화면과 첫 안내가 함께 쓴다. */
export default function StockChooser({ picks, loaded, load, query, onQuery, onToggle, onFound, twoColumns = false }: {
  picks: StockPick[];
  loaded: Record<string, LoadedGlance>;
  load: (symbol: string) => void;
  query: string;
  onQuery: (query: string) => void;
  onToggle: (pick: StockPick) => void;
  onFound: (pick: StockPick) => void;
  twoColumns?: boolean;
}) {
  const inputId = useId();
  const { results, status } = useStockSearch(query);
  // 처음 고를 수 있는 종목은 미리 불러와, 고르는 순간 바로 보이게 한다(종목별 CDN 5분 캐시).
  useEffect(() => { EXAMPLE_PICKS.forEach(pick => load(pick.symbol)); }, [load]);
  const full = picks.length >= MAX_STOCK_PICKS;
  const extra = picks.filter(pick => !hasPick(EXAMPLE_PICKS, pick.symbol));

  return <>
    <div className={`${styles.chips} ${twoColumns ? styles.two : ''}`} role="group" aria-label="종목 고르기">
      {[...EXAMPLE_PICKS, ...extra].map(pick => {
        const item = loaded[pick.symbol];
        const quote = item?.status === 'ready' ? item.data.quote : null;
        const selected = hasPick(picks, pick.symbol);
        return <button key={pick.symbol} type="button" className={styles.chip} aria-pressed={selected} onClick={() => onToggle(pick)} disabled={!selected && full}>
          <b>{pick.name}</b>
          <span>{marketName(pick.symbol)}{quote && <> · <span className={changeTone(quote.changePct)}>{changeText(quote.changePct)}</span></>}</span>
        </button>;
      })}
    </div>
    <p className={styles.note}>고르기 쉬운 예시 종목이에요. 추천이 아니에요.{full && ` 한 번에 ${MAX_STOCK_PICKS}개까지 볼 수 있어요.`}</p>
    <div className={styles.search}>
      <label htmlFor={inputId} className="sr-only">다른 회사 이름으로 찾기</label>
      <Search size={18} aria-hidden="true" />
      <input id={inputId} type="search" autoComplete="off" enterKeyHint="search" placeholder="다른 회사 이름으로 찾기" value={query} onChange={event => onQuery(event.target.value)} />
    </div>
    {query.trim() && <ul className={styles.results} aria-live="polite">
      {results.map(result => <li key={result.symbol}><button type="button" onClick={() => onFound(result)} disabled={full && !hasPick(picks, result.symbol)}>
        <b>{result.name}</b><span>{marketName(result.symbol)} · {hasPick(picks, result.symbol) ? '골랐어요' : '고르기'}</span></button></li>)}
      {status === 'searching' && !results.length && <li className={styles.muted}>찾고 있어요…</li>}
      {status === 'done' && !results.length && <li className={styles.muted}>찾는 회사가 없어요. 이름을 조금 다르게 적어 보세요.</li>}
      {status === 'failed' && <li className={styles.muted}>지금은 찾지 못했어요. 잠시 뒤 다시 적어 보세요.</li>}
    </ul>}
  </>;
}
