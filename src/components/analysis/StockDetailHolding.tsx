import type { StockItem } from '@/config/constants';
import { detailAmountIn } from '@/lib/stockDetailAmount';
import { formatKrw, formatUsd, type UsdKrwState } from '@/utils/koreanNumber';
import { getStockCurrency, type StockCurrency } from '@/utils/stockCurrency';
import readingUI from '@/components/ui/ReadingUI.module.css';
import styles from './StockDetailHolding.module.css';

function money(value: number, currency: StockCurrency) {
  return currency === 'USD' ? formatUsd(value) : formatKrw(value, { prefix: false, short: false, suffix: '원' });
}

function HoldingAmount({ label, value, unit, preferred, rate }: {
  label: string; value: number | null; unit: StockCurrency; preferred: StockCurrency; rate: number | null;
}) {
  const primary = value === null ? null : detailAmountIn(value, unit, preferred, rate);
  const other = preferred === 'KRW' ? 'USD' : 'KRW';
  const secondary = value === null ? null : detailAmountIn(value, unit, other, rate);
  return <div className={styles.row}><dt>{label}</dt>
    <dd>{primary !== null ? money(primary, preferred) : value !== null && Number.isFinite(value) ? money(value, unit) : '시세 미확인'}
      {primary !== null && secondary !== null && <small>{money(secondary, other)}</small>}
    </dd>
  </div>;
}

export default function StockDetailHolding({ stock, price, fx, preferred }: {
  stock: StockItem; price: number; fx: UsdKrwState; preferred: StockCurrency;
}) {
  const { shares, avgCost, purchaseRate, targetReturn, symbol } = stock;
  if (!(Number.isFinite(avgCost) && avgCost > 0)) return null;
  const held = Number.isFinite(shares) && shares > 0;
  const goal = Number.isFinite(targetReturn) && targetReturn > 0;
  if (!held && !goal) return null;

  const quoteUnit = getStockCurrency(symbol);
  const costUnit = getStockCurrency(symbol, stock.currency);
  const rate = fx.stale ? null : fx.rate;
  const hasBuyRate = quoteUnit === 'USD' && purchaseRate !== undefined && Number.isFinite(purchaseRate) && purchaseRate > 0;
  // With no current FX, keep each original amount in the unit the user can verify.
  const costRate = rate !== null && hasBuyRate ? purchaseRate : rate;
  const hasPrice = Number.isFinite(price) && price > 0;
  const pnlUnit = rate !== null ? preferred : quoteUnit;
  const cost = detailAmountIn(avgCost * shares, costUnit, pnlUnit, costRate);
  const value = hasPrice ? detailAmountIn(price * shares, quoteUnit, pnlUnit, rate) : null;
  const pnl = cost !== null && cost > 0 && value !== null ? value - cost : null;
  const percent = pnl !== null && cost !== null ? pnl / cost * 100 : null;
  const priceInCostUnit = hasPrice ? detailAmountIn(price, quoteUnit, costUnit, rate) : null;
  const goalPercent = priceInCostUnit !== null ? (priceInCostUnit - avgCost) / avgCost * 100 : null;
  const comparisonUnit = costUnit === 'USD' ? '달러' : '원화';

  return <div className={styles.holding}>
    {held && <section aria-label="내 투자 현황">
      <h3>내 투자 현황</h3>
      <dl>
        <div className={styles.row}><dt>보유 수량</dt><dd>{shares.toLocaleString('ko-KR', { maximumFractionDigits: 12 })}주</dd></div>
        <HoldingAmount label="평균 매수가" value={avgCost} unit={costUnit} preferred={preferred} rate={costRate} />
        <HoldingAmount label="투자 원금" value={avgCost * shares} unit={costUnit} preferred={preferred} rate={costRate} />
        <HoldingAmount label="평가 금액" value={hasPrice ? price * shares : null} unit={quoteUnit} preferred={preferred} rate={rate} />
        <div className={styles.pnl}><dt>평가 손익</dt>
          <dd data-direction={pnl === null || pnl === 0 ? undefined : pnl > 0 ? 'up' : 'down'}>
            {pnl === null || percent === null ? hasPrice ? '환율 미확인' : '시세 미확인'
              : <>{pnl > 0 ? '+' : ''}{money(pnl, pnlUnit)} <small>({percent > 0 ? '+' : ''}{percent.toFixed(2)}%)</small></>}
          </dd>
        </div>
      </dl>
      <p>{rate === null ? '환율을 확인하지 못해 입력한 매수가와 시세를 각각 원래 통화로 표시해요.'
        : <>1달러당 {formatKrw(rate, { prefix: false, short: false, suffix: '원', maximumFractionDigits: 4 })}으로 환산했어요. {hasBuyRate
          ? '매입 금액을 환산할 때는 입력한 매수 환율을 적용했어요.' : '다른 통화로 표시한 매입 금액은 이 환율을 적용한 추정치예요.'}</>}</p>
    </section>}
    {goal && <section className={styles.goal} aria-label="목표 수익률 달성">
      <h3>목표 수익률</h3>
      <div className={styles.goalLine}><span>{comparisonUnit} 매수가 대비</span>
        <strong>{goalPercent === null ? hasPrice ? '환율 미확인' : '시세 미확인' : goalPercent.toFixed(1) + '%'} / 목표 {targetReturn}%</strong>
      </div>
      {goalPercent !== null && <progress aria-label="목표 수익률 달성" max={targetReturn} value={Math.max(0, Math.min(targetReturn, goalPercent))} />}
    </section>}
    {held && <details className={styles.record}>
      <summary className={readingUI.disclosure}>입력한 매수 정보</summary>
      <div className={styles.goalLine}><span>평균 매수가</span><strong>{money(avgCost, costUnit)}</strong></div>
      {hasBuyRate && <div className={styles.goalLine}><span>매수 환율</span>
        <strong>1달러당 {formatKrw(purchaseRate, { prefix: false, short: false, suffix: '원', maximumFractionDigits: 4 })}</strong>
      </div>}
    </details>}
  </div>;
}
