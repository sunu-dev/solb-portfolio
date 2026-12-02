import type { StockItem } from '@/config/constants';
import { formatKrw, formatUsd, type UsdKrwState } from '@/utils/koreanNumber';
import { amountIn, holdingAmounts, quoteCurrencyOf, type HoldingAmounts } from '@/utils/mergedHoldings';
import { getStockCurrency, type StockCurrency } from '@/utils/stockCurrency';
import readingUI from '@/components/ui/ReadingUI.module.css';
import styles from './StockDetailHolding.module.css';

function money(value: number, currency: StockCurrency) {
  return currency === 'USD' ? formatUsd(value) : formatKrw(value, { prefix: false, short: false, suffix: '원' });
}
const rateText = (rate: number) => formatKrw(rate, { prefix: false, short: false, suffix: '원', maximumFractionDigits: 4 });
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const other = (unit: StockCurrency): StockCurrency => unit === 'KRW' ? 'USD' : 'KRW';

type Totals = { value: number | null; cost: number | null; pnl: number | null; pnlPct: number | null; rows: HoldingAmounts[] };
function totalsIn(lots: StockItem[], price: number, fx: UsdKrwState, unit: StockCurrency): Totals {
  const rows = lots.map(stock => holdingAmounts(stock, price > 0 ? { c: price } : null, fx, unit));
  const sum = (pick: (row: HoldingAmounts) => number | null) => {
    const values = rows.map(pick);
    return values.length && values.every(value => value !== null) ? (values as number[]).reduce((a, b) => a + b, 0) : null;
  };
  const value = sum(row => row.value), cost = sum(row => row.cost);
  const pnl = value !== null && cost !== null && cost > 0 ? value - cost : null;
  return { value, cost, pnl, pnlPct: pnl !== null && cost ? pnl / cost * 100 : null, rows };
}

function Amount({ label, primary, secondary }: { label: string; primary: { value: number; unit: StockCurrency } | null | string; secondary?: { value: number; unit: StockCurrency } | null }) {
  return <div className={styles.row}><dt>{label}</dt>
    <dd>{typeof primary === 'string' ? primary : primary ? money(primary.value, primary.unit) : '확인 필요'}
      {primary && typeof primary !== 'string' && secondary && <small>{money(secondary.value, secondary.unit)}</small>}
    </dd>
  </div>;
}

export interface DetailHoldingLot { stock: StockItem; label: string }

/**
 * 종목 상세의 '내 투자 현황'. 홈과 같은 계산(holdingAmounts)을 쓴다.
 * - 여러 계좌를 고르면 수량·원금·평가·손익을 모두 합산한다.
 * - 원화 손익은 미국 종목의 매수 환율이 있어야 계산하고, 없으면 달러 기준 손익을 이유와 함께 보여준다.
 * - 매수가가 없으면 수량과 평가 금액만 보여주고 손익은 계산하지 않는다.
 */
export default function StockDetailHolding({ lots, price, fx, preferred, scope = 'account' }: {
  lots: DetailHoldingLot[]; price: number; fx: UsdKrwState; preferred: StockCurrency; scope?: 'total' | 'account';
}) {
  const held = lots.filter(lot => positive(lot.stock.shares));
  const stocks = held.map(lot => lot.stock);
  const shares = stocks.reduce((sum, stock) => sum + stock.shares, 0);
  const symbol = lots[0]?.stock.symbol ?? '';
  const quoteUnit = quoteCurrencyOf(symbol);
  const rateKnown = !fx.stale && positive(fx.rate);
  const hasPrice = positive(price);

  // 목표 수익률: 한 계좌이거나, 모든 계좌의 목표·매입 통화가 같을 때만 합친 평균 매수가와 비교한다.
  const targets = new Set(lots.map(lot => lot.stock.targetReturn));
  const costUnits = new Set(lots.map(lot => getStockCurrency(lot.stock.symbol, lot.stock.currency)));
  const targetReturn = lots[0]?.stock.targetReturn ?? 0;
  const goal = targets.size === 1 && costUnits.size === 1 && positive(targetReturn);
  if (!shares && !goal) return null;

  const totals = { KRW: totalsIn(stocks, price, fx, 'KRW'), USD: totalsIn(stocks, price, fx, 'USD') };
  const missingCost = totals.KRW.rows.some(row => row.missingCost);
  const missingPurchaseRate = preferred === 'KRW' && totals.KRW.rows.some(row => row.missingPurchaseRate);

  const valueUnit = totals[preferred].value !== null ? preferred : quoteUnit;
  const valueMain = totals[valueUnit].value;
  const valueSub = totals[other(valueUnit)].value;

  const costUnit = totals[preferred].cost !== null ? preferred : totals[other(preferred)].cost !== null ? other(preferred) : null;
  const costMain = costUnit ? totals[costUnit].cost : null;
  const costSub = costUnit ? totals[other(costUnit)].cost : null;

  // 손익: 원하는 통화 → 안 되면 다른 통화(이유를 밝힘) → 둘 다 안 되면 보류.
  const pnlUnit = totals[preferred].pnl !== null ? preferred : totals[other(preferred)].pnl !== null ? other(preferred) : null;
  const pnl = pnlUnit ? totals[pnlUnit].pnl : null;
  const percent = pnlUnit ? totals[pnlUnit].pnlPct : null;
  const pnlMissing = !hasPrice ? '시세 미확인' : missingCost ? '매수가 미입력' : '환율 미확인';

  const allDollarCostsRated = stocks.every(stock => getStockCurrency(stock.symbol, stock.currency) !== 'USD' || positive(stock.purchaseRate));
  const anyDollarCost = stocks.some(stock => getStockCurrency(stock.symbol, stock.currency) === 'USD');

  const goalCostUnit = [...costUnits][0] ?? quoteUnit;
  const goalAvg = goal && stocks.length && stocks.every(stock => positive(stock.avgCost))
    ? stocks.reduce((sum, stock) => sum + stock.avgCost * stock.shares, 0) / shares
    : goal && !shares && positive(lots[0]?.stock.avgCost) ? lots[0].stock.avgCost : null;
  const priceInCostUnit = hasPrice ? amountIn(price, quoteUnit, goalCostUnit, fx) : null;
  const goalPercent = priceInCostUnit !== null && goalAvg !== null ? (priceInCostUnit - goalAvg) / goalAvg * 100 : null;
  const comparisonUnit = goalCostUnit === 'USD' ? '달러' : '원화';
  const unitOf = (value: number | null, unit: StockCurrency | null) => value !== null && unit ? { value, unit } : null;

  return <div className={styles.holding}>
    {shares > 0 && <section aria-label="내 투자 현황">
      <h3>{scope === 'total' ? '내 투자 현황 · 전체 계좌 합계' : '내 투자 현황'}</h3>
      <dl>
        <div className={styles.row}><dt>보유 수량</dt><dd>{shares.toLocaleString('ko-KR', { maximumFractionDigits: 12 })}주
          {scope === 'total' && <small>{held.length}개 계좌</small>}</dd></div>
        <Amount label="평균 매수가" primary={missingCost ? '미입력' : unitOf(costMain === null ? null : costMain / shares, costUnit)}
          secondary={unitOf(costSub === null ? null : costSub / shares, costUnit && other(costUnit))} />
        <Amount label="투자 원금" primary={missingCost ? '미입력' : unitOf(costMain, costUnit)} secondary={unitOf(costSub, costUnit && other(costUnit))} />
        <Amount label="평가 금액" primary={hasPrice ? unitOf(valueMain, valueUnit) : '시세 미확인'} secondary={unitOf(valueSub, other(valueUnit))} />
        <div className={styles.pnl}><dt>평가 손익</dt>
          <dd data-direction={pnl === null || pnl === 0 ? undefined : pnl > 0 ? 'up' : 'down'}>
            {pnl === null || percent === null || !pnlUnit ? pnlMissing
              : <>{pnl > 0 ? '+' : ''}{money(pnl, pnlUnit)} <small>({percent > 0 ? '+' : ''}{percent.toFixed(2)}%)</small></>}
          </dd>
        </div>
      </dl>
      <p>{!rateKnown ? '환율을 확인하지 못해 입력한 매수가와 시세를 각각 원래 통화로 표시해요.'
        : <>1달러당 {rateText(fx.rate)}으로 환산했어요. {missingPurchaseRate
          ? '미국 주식을 살 때의 환율이 비어 있어 원화 손익 대신 주가로만 본 달러 손익을 보여드려요. 수정에서 매수 환율을 입력하면 환율 변화까지 반영한 원화 손익을 볼 수 있어요.'
          : anyDollarCost && allDollarCostsRated ? '매입 금액을 원화로 볼 때는 입력한 매수 환율을 적용했어요.'
            : '다른 통화로 표시한 매입 금액은 이 환율을 적용한 추정치예요.'}</>}
        {missingCost && ' 매수가를 입력하면 손익과 평균 매수가를 계산해요.'}</p>
    </section>}
    {goal && <section className={styles.goal} aria-label="목표 수익률 달성">
      <h3>목표 수익률</h3>
      <div className={styles.goalLine}><span>{comparisonUnit} 매수가 대비</span>
        <strong>{goalPercent === null ? goalAvg === null ? '매수가 미입력' : hasPrice ? '환율 미확인' : '시세 미확인' : goalPercent.toFixed(1) + '%'} / 목표 {targetReturn}%</strong>
      </div>
      {goalPercent !== null && <progress aria-label="목표 수익률 달성" max={targetReturn} value={Math.max(0, Math.min(targetReturn, goalPercent))} />}
    </section>}
    {shares > 0 && <details className={styles.record}>
      <summary className={readingUI.disclosure}>{scope === 'total' ? '계좌별 입력한 매수 정보' : '입력한 매수 정보'}</summary>
      {held.map(({ stock, label }, index) => {
        const unit = getStockCurrency(stock.symbol, stock.currency);
        return <div key={label + index}>
          {scope === 'total' && <div className={styles.goalLine}><span>{label}</span><strong>{stock.shares.toLocaleString('ko-KR', { maximumFractionDigits: 12 })}주</strong></div>}
          <div className={styles.goalLine}><span>평균 매수가</span><strong>{positive(stock.avgCost) ? money(stock.avgCost, unit) : '미입력'}</strong></div>
          {unit === 'USD' && <div className={styles.goalLine}><span>매수 환율</span>
            <strong>{positive(stock.purchaseRate) ? '1달러당 ' + rateText(stock.purchaseRate) : '미입력'}</strong>
          </div>}
        </div>;
      })}
    </details>}
  </div>;
}
