import { type DetailPrice, type detailSessionPrices, stockQuoteZone } from '@/lib/stockDetailQuote';
import { formatKrw, formatUsd, type UsdKrwState } from '@/utils/koreanNumber';
import type { StockCurrency } from '@/utils/stockCurrency';
import styles from './StockDetailQuote.module.css';

function amount(value: number, currency: StockCurrency) {
  if (currency === 'KRW') return formatKrw(value, { prefix: false, short: false, suffix: '원' });
  if (value > 0 && value < 0.01) return '$' + value.toLocaleString('en-US', { maximumSignificantDigits: 3 });
  return formatUsd(value);
}

function comparison(quote: DetailPrice, currency: StockCurrency) {
  const { change, percent } = quote;
  if (change === undefined && percent === undefined) return null;
  const difference = change ?? percent ?? 0;
  if (difference === 0) return <span className={styles.change}>전 거래일 종가와 같아요</span>;
  const sign = difference > 0 ? '+' : '−';
  const delta = change === undefined ? null : sign + amount(Math.abs(change), currency);
  const rate = percent === undefined ? null : Math.abs(percent) < 0.005
    ? '0.01% 미만 ' + (percent > 0 ? '상승' : '하락')
    : sign + Math.abs(percent).toFixed(2) + '%';
  return <div className={styles.comparison}>
    <span>전 거래일 종가 대비</span>
    <span className={styles.change} data-direction={difference > 0 ? 'up' : 'down'}>
      {delta}{delta && rate ? ' (' + rate + ')' : rate}
    </span>
  </div>;
}

export function StockSessionMetrics({ prices, currency }: { prices: ReturnType<typeof detailSessionPrices>; currency: StockCurrency }) {
  if (!prices) return null;
  const rows = [['전일 종가', prices.previous], ['시가', prices.open], ['고가', prices.high], ['저가', prices.low]] as const;
  return <dl className={styles.metrics} aria-label={prices.date + ' 거래일 가격'}>
    {rows.map(([label, value]) => value === undefined ? null : <div key={label}><dt>{label}</dt><dd>{amount(value, currency)}</dd></div>)}
  </dl>;
}

export default function StockDetailQuote({ quote, currency, fx, loading, onRetry, liveRefresh = false }: {
  quote: DetailPrice | null; currency: StockCurrency; fx: UsdKrwState; loading: boolean; onRetry: () => void;
  /** 정규장 중 30초 자동 갱신이 켜져 있는지 — 출처 설명에만 적는다(화면 흔들림 없음). */
  liveRefresh?: boolean;
}) {
  const daily = quote?.source === 'daily';
  const provider = quote?.source === 'quote' ? quote.provider : 'Yahoo Finance';
  const zoneLabel = currency === 'KRW' ? '한국시간' : '미국 동부시간';
  const when = quote?.at && new Intl.DateTimeFormat('ko-KR', {
    timeZone: stockQuoteZone(currency), year: 'numeric', month: 'long', day: 'numeric',
    ...(daily ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  }).format(quote.at);
  return <section id="anchor-overview" className={styles.quote} aria-label="종목 가격" data-price-source={quote?.source ?? 'missing'}>
    {quote ? <>
      <div className={styles.value}>
        <p className={styles.label}>{daily ? '일별 차트 가격' : quote.source === 'intraday' ? '장중 차트 가격' : '주당 가격'}</p>
        <p className={styles.price}>{amount(quote.price, currency)}</p>
        {comparison(quote, currency)}
      </div>
      <div className={styles.context}>
        <p>{quote.at && when ? <><time dateTime={quote.at.toISOString()}>{when}</time> {zoneLabel} 기준</> : daily ? '일별 자료 날짜 미확인' : '시세 기준 시각 미확인'}</p>
        <details className={styles.source}>
          <summary className={styles.referenceSummary}>시세 출처</summary>
          <p>{provider ?? '최근 받은 종목 시세'}{quote.source === 'quote' ? ' · 주당 가격' : daily ? ' · 일별 가격' : ' · 정규장 5분봉의 마지막 가격'}. 시세와 차트는 갱신 시각이 다를 수 있어요. 시가·고가·저가는 같은 거래일에 확인된 시세 또는 일별 차트 자료를 사용해요.{liveRefresh ? ' 정규장 중에는 이 화면을 보는 동안 시세를 자동으로 다시 확인해요.' : ''}</p>
        </details>
        <details className={styles.fx}>
          <summary className={styles.referenceSummary}>{currency === 'KRW' ? '달러로 보기' : '원화로 보기'}</summary>
          {fx.stale ? <p>환산에 필요한 환율을 확인하지 못했어요.</p>
            : <p>약 {currency === 'KRW' ? amount(quote.price / fx.rate, 'USD') : amount(quote.price * fx.rate, 'KRW')}<br />1달러당 {formatKrw(fx.rate, { prefix: false, suffix: '원', short: false, maximumFractionDigits: 4 })} 기준</p>}
        </details>
      </div>
    </> : <div className={styles.unavailable}>
      <p className={styles.empty} role="status">{loading ? '시세와 차트를 확인하고 있어요.' : '표시할 가격 자료가 없어요.'}</p>
      {!loading && <button className={styles.retry} type="button" onClick={onRetry}>가격 다시 확인</button>}
    </div>}
  </section>;
}
