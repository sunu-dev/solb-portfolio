'use client';

import { usePortfolioStore } from '@/store/portfolioStore';
import type { MacroEntry } from '@/config/constants';
import { BRIEF_TARGETS } from '@/lib/stockDailyBrief';
import { useNow } from '@/hooks/useNow';
import { marketBenchmarkFor, relativeMove, relativeMoveCopy } from '@/utils/marketRelativeMove';
import styles from './StockMarketComparison.module.css';

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;
const direction = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');

/**
 * 오늘 이 종목이 시장 전체와 같이 움직였는지 — 하루 등락률 두 개로만 보여준다(원인은 정하지 않는다).
 * 미국 일일 브리핑 대상 18개 종목은 업종까지 비교하는 브리핑이 따로 있어 여기서 다시 보여주지 않는다.
 */
export default function StockMarketComparison({ symbol, name, percent, at }: {
  symbol: string; name: string; percent: number | undefined; at: Date | null | undefined;
}) {
  const now = useNow();
  const ticker = symbol.toUpperCase();
  const covered = BRIEF_TARGETS.some(([target]) => target === ticker);
  const benchmark = marketBenchmarkFor(symbol);
  // 숫자 하나만 고른다(새 객체를 고르면 매번 다시 그리게 된다).
  const indexPct = usePortfolioStore(state => benchmark
    ? (state.macroData[benchmark.key] as MacroEntry | undefined)?.changePercent ?? null
    : null);
  const move = covered || !now ? null
    : relativeMove({ symbol, stockPct: percent, stockAt: at, indexPct, now: new Date(now) });
  if (!move) return null;
  const copy = relativeMoveCopy(move, name);
  return <section className={styles.compare} aria-label="시장 전체와 비교">
    <p className={styles.kicker}>전 거래일 종가 대비 · 하루 등락률</p>
    <h3 className={styles.title}>시장 전체와 비교한 등락률</h3>
    <dl className={styles.rows}>
      <div><dt>{name}</dt><dd data-direction={direction(move.stockPct)}>{signed(move.stockPct)}</dd></div>
      <div><dt>{move.benchmark.label} (시장 전체)</dt><dd data-direction={direction(move.indexPct)}>{signed(move.indexPct)}</dd></div>
    </dl>
    <p className={`${styles.reading} reading-copy`}>{copy.reading}</p>
    <p className={styles.note}>하루 등락률만 나란히 놓고 본 거예요. 움직인 원인을 확인한 결과는 아니에요.</p>
  </section>;
}
