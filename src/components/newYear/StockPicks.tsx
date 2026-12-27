'use client';

import { useId, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useStockSearch } from '@/hooks/useStockGlances';
import { MAX_PIECES, type Piece } from '@/lib/newYear/cake';
import { EXAMPLE_PICKS, type StockPick } from '@/lib/stockPicks';
import { Dot } from './CakeArt';
import styles from './diary.module.css';

/** 내 종목 고르기. 고르기 쉬운 여섯 종목을 먼저 두고, 나머지는 이름으로 찾는다. */
export default function StockPicks({ pieces, onToggle }: { pieces: readonly Piece[]; onToggle: (stock: StockPick) => void }) {
  const [searching, setSearching] = useState(false), [query, setQuery] = useState('');
  const { results, status } = useStockSearch(query, { funds: true });
  const inputId = useId(), listId = useId();
  const full = pieces.length >= MAX_PIECES, chosen = (symbol: string) => pieces.find(piece => piece.symbol === symbol);
  // 계좌에서 썰어 온 종목은 앞에 둔다. 예시 종목은 늘 같은 자리에 있어 눌러도 차례가 바뀌지 않는다.
  const mine = pieces.filter(piece => !EXAMPLE_PICKS.some(pick => pick.symbol === piece.symbol));
  const find = (stock: StockPick) => { onToggle(stock); setQuery(''); setSearching(false); };

  return <>
    <div className={styles.chips} role="group" aria-label="내 종목 고르기">
      {[...mine, ...EXAMPLE_PICKS].map(({ symbol, name }) => {
        const piece = chosen(symbol);
        return <button key={symbol} type="button" className={styles.chip} aria-pressed={!!piece} disabled={!piece && full} onClick={() => onToggle({ symbol, name })}>
          {piece && <Dot rice={piece.rice} />}<span>{name}</span>
        </button>;
      })}
      <button type="button" className={styles.chip} aria-expanded={searching} aria-controls={listId} disabled={full && !searching} onClick={() => setSearching(open => !open)}><Plus size={16} aria-hidden="true" />다른 종목</button>
    </div>
    <div id={listId} hidden={!searching}>
      {searching && <>
        <div className={styles.search}>
          <label htmlFor={inputId} className="sr-only">종목 이름으로 찾기</label>
          <Search size={18} aria-hidden="true" />
          <input id={inputId} type="search" autoComplete="off" enterKeyHint="search" autoFocus placeholder="종목 이름으로 찾기" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        {query.trim() && <ul className={styles.results} aria-live="polite">
          {results.map(result => <li key={result.symbol}><button type="button" disabled={full && !chosen(result.symbol)} onClick={() => find(result)}>
            <b>{result.name}</b><span>{chosen(result.symbol) ? '빼기' : '고르기'}</span></button></li>)}
          {status === 'searching' && !results.length && <li className={styles.quietLine}>찾고 있어요…</li>}
          {status === 'done' && !results.length && <li className={styles.quietLine}>찾는 종목이 없어요. 이름을 조금 다르게 적어 보세요.</li>}
          {status === 'failed' && <li className={styles.quietLine}>지금은 찾지 못했어요. 잠시 뒤 다시 적어 보세요.</li>}
        </ul>}
      </>}
    </div>
  </>;
}
