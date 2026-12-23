'use client';

import { useState, type ChangeEvent, type ReactNode, type RefObject } from 'react';
import { changeTone } from '@/components/stocks/StockChooser';
import type { LoadedGlance } from '@/hooks/useStockGlances';
import { formatAmountInput, looksLikeWon, parseAmountInput, starterPosition } from '@/lib/starterStocks';
import { changeText, glanceMarket } from '@/lib/stockGlance';
import type { StockPick } from '@/lib/stockPicks';
import { formatKrw, formatUsd } from '@/utils/koreanNumber';
import styles from './OnboardingStart.module.css';

type Entry = { price: string; shares: string };
const EMPTY: Entry = { price: '', shares: '' };

/** 쉼표를 넣어도 적던 자리에서 커서가 튀지 않게, 커서 앞 숫자 개수를 지킨다. */
function AmountField({ label, placeholder, value, onValue }: { label: string; placeholder: string; value: string; onValue: (value: string) => void }) {
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const field = event.target;
    const digits = field.value.slice(0, field.selectionStart ?? field.value.length).replace(/[^\d.]/g, '').length;
    const next = formatAmountInput(field.value);
    onValue(next);
    requestAnimationFrame(() => {
      let at = 0;
      for (let seen = 0; at < next.length && seen < digits; at++) if (next[at] !== ',') seen++;
      if (document.activeElement === field) field.setSelectionRange(at, at);
    });
  };
  return <label>{label}<input type="text" inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value} onChange={change} /></label>;
}

function Result({ pick, loaded, price, shares, won }: { pick: StockPick; loaded: LoadedGlance | undefined; price: number; shares: number; won: boolean }) {
  const quote = loaded?.status === 'ready' ? loaded.data.quote : null;
  if (!quote) return <p className={styles.muted}>지금 가격을 불러오지 못했어요. 저장하면 내 투자 화면에서 계산해 드려요.</p>;
  const kr = glanceMarket(pick.symbol) === 'kr';
  if (won) return <p className={styles.error}>원화로 적은 것 같아요. 미국 주식은 달러로 적어 주세요. 지금은 한 주에 {formatUsd(quote.price)}예요.</p>;
  const money = (value: number) => kr ? formatKrw(Math.round(value), { prefix: false, suffix: '원', short: false }) : formatUsd(value);
  const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${money(Math.abs(value))}`;
  const position = starterPosition(quote, price, shares);
  return <div className={styles.result}>
    <small>{pick.name} {shares.toLocaleString('ko-KR', { maximumFractionDigits: 6 })}주, 지금은</small>
    <strong>{money(position.value)}</strong>
    <dl>
      <div><dt>산 가격보다</dt><dd className={changeTone(position.diff)}>{signed(position.diff)} ({changeText(position.diffPct)})</dd></div>
      <div><dt>전날 마감보다</dt><dd className={changeTone(position.sinceClose)}>{signed(position.sinceClose)}</dd></div>
    </dl>
    <p>수수료와 세금은 넣지 않은 금액이에요.{!kr && ' 원화 손익은 살 때 환율까지 적으면 볼 수 있어요. 시작한 뒤 종목 수정에서 적을 수 있어요.'}</p>
  </div>;
}

/** 갖고 있다고 한 종목의 산 가격과 수량. 비워 둔 종목은 관심 종목으로 담는다. */
export default function StarterPrice({ held, loaded, headingRef, error, onSave }: {
  held: StockPick[];
  loaded: Record<string, LoadedGlance>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  error: ReactNode;
  onSave: (prices?: Record<string, { avgCost: number; shares: number }>) => void;
}) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const rows = held.map(pick => {
    const entry = entries[pick.symbol] ?? EMPTY;
    const price = parseAmountInput(entry.price), shares = parseAmountInput(entry.shares);
    const item = loaded[pick.symbol];
    const quote = item?.status === 'ready' ? item.data.quote : null;
    // 원화로 적은 미국 주식을 그대로 저장하면 큰 손실로 보인다. 달러로 고칠 때까지 저장하지 않는다.
    const won = !!quote && price !== null && glanceMarket(pick.symbol) === 'us' && looksLikeWon(quote, price);
    return { pick, entry, price, shares, won, blank: !entry.price && !entry.shares };
  });
  const filled = rows.filter(row => row.price !== null && row.shares !== null);
  const ready = filled.length > 0 && rows.every(row => row.blank || (row.price !== null && row.shares !== null && !row.won));
  const set = (symbol: string, change: Partial<Entry>) => setEntries(current => ({ ...current, [symbol]: { ...(current[symbol] ?? EMPTY), ...change } }));
  const single = held.length === 1;

  return <>
    <div className={styles.body}>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>{single ? `${held[0].name}, 얼마에 몇 주 샀나요?` : '얼마에 몇 주 샀나요?'}</h1>
      <p className={styles.lead}>증권앱 보유 종목 화면의 ‘평균단가’와 수량을 적으면 돼요.{!single && ' 비워 둔 종목은 관심 종목으로 담아요.'}</p>
      {rows.map(({ pick, entry, price, shares, won }) => {
        const kr = glanceMarket(pick.symbol) === 'kr';
        return <section key={pick.symbol} className={styles.priceRow} aria-label={pick.name}>
          {!single && <h2>{pick.name}</h2>}
          <div className={styles.fields}>
            <AmountField label={kr ? '한 주에 얼마에 샀나요?' : '한 주에 몇 달러에 샀나요?'} placeholder={kr ? '예: 150,000' : '예: 180.5'}
              value={entry.price} onValue={value => set(pick.symbol, { price: value })} />
            <AmountField label="몇 주 갖고 있나요?" placeholder="예: 10" value={entry.shares} onValue={value => set(pick.symbol, { shares: value })} />
          </div>
          <div aria-live="polite">{price !== null && shares !== null && <Result pick={pick} loaded={loaded[pick.symbol]} price={price} shares={shares} won={won} />}</div>
        </section>;
      })}
      <p className={styles.note}>적은 내용은 암호로 바꿔 저장해요. 언제든 고치거나 지울 수 있어요.</p>
    </div>
    <div className={styles.bottom}>
      {error}
      <button type="button" className={styles.cta} disabled={!ready}
        onClick={() => onSave(Object.fromEntries(filled.map(row => [row.pick.symbol, { avgCost: row.price!, shares: row.shares! }])))}>저장하고 시작하기</button>
      <button type="button" className={styles.quiet} onClick={() => onSave()}>지금은 모르겠어요 · 관심 종목으로 담기</button>
    </div>
  </>;
}
