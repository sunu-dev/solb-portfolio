'use client';

import { usePortfolioStore } from '@/store/portfolioStore';
import type { MacroEntry } from '@/config/constants';
import { useNow } from '@/hooks/useNow';
import { BRIEF_TARGETS } from '@/lib/stockDailyBrief';
import { getUsTradingSession } from '@/utils/usTradingSession';
import { marketBenchmarkFor, relativeMove, relativeMoveCopy } from '@/utils/marketRelativeMove';
import styles from './StockMarketComparison.module.css';

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;
const direction = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');

/**
 * 오늘 이 종목이 시장 전체와 같이 움직였는지 — 하루 등락률 두 개로만 보여준다(원인은 정하지 않는다).
 * 미국 일일 브리핑 대상 종목도 보여준다 — 브리핑은 전 거래일 마감 기준이라, 장중에는 오늘 등락률(위쪽 시세)과
 * 어제 브리핑 등락률이 비교 없이 함께 보였다(2026-12-11 NVDA −4.88% 옆 +2.28%). 브리핑은 지난 거래일로 따로 표시한다.
 */
export default function StockMarketComparison({ symbol, name, percent, at }: {
  symbol: string; name: string; percent: number | undefined; at: Date | null | undefined;
}) {
  const now = useNow();
  const benchmark = marketBenchmarkFor(symbol);
  // 숫자 하나만 고른다(새 객체를 고르면 매번 다시 그리게 된다).
  const indexPct = usePortfolioStore(state => benchmark
    ? (state.macroData[benchmark.key] as MacroEntry | undefined)?.changePercent ?? null
    : null);
  // Daily-brief stocks also get a sector comparison after each close. Show this live comparison for them only while
  // the US regular session is open, so the two blocks never repeat the same day (2026-12-12 review).
  const covered = BRIEF_TARGETS.some(([target]) => target === symbol.toUpperCase());
  const move = !now || (covered && getUsTradingSession(new Date(now)).phase !== 'open') ? null
    : relativeMove({ symbol, stockPct: percent, stockAt: at, indexPct, now: new Date(now) });
  if (!move) return null;
  const copy = relativeMoveCopy(move, name);
  return <section className={styles.compare} aria-label="시장 전체와 비교">
    <h3 className={styles.title}>시장 전체와 비교한 등락률</h3>
    <p className={styles.meta}>전 거래일 종가 대비 · 하루 등락률</p>
    <dl className={styles.rows}>
      <div><dt>{name}</dt><dd data-direction={direction(move.stockPct)}>{signed(move.stockPct)}</dd></div>
      <div><dt>{move.benchmark.label} (시장 전체)</dt><dd data-direction={direction(move.indexPct)}>{signed(move.indexPct)}</dd></div>
    </dl>
    <p className={`${styles.reading} reading-copy`}>{copy.reading}</p>
    <p className={styles.note}>하루 등락률만 나란히 놓고 본 거예요. 움직인 원인을 확인한 결과는 아니에요.</p>
  </section>;
}
