import type { ReactNode } from 'react';
import readingUI from '@/components/ui/ReadingUI.module.css';
import type { JoobiPricePreview, JoobiPriceWindow } from '@/lib/joobiProgress';
import { gwaWa } from '@/utils/koreanJosa';
import styles from './JoobiPriceStrip.module.css';

const dateLabel = (day: string, year = false) =>
  `${year ? day.slice(0, 4) + '년 ' : ''}${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`;

function calendarLabel(day: string, answerDay?: string) {
  if (!answerDay) return null;
  if (day === answerDay) return '오늘';
  if (Date.parse(answerDay) - Date.parse(day) === 86_400_000) return '어제';
  return null;
}

function quoteClock(row: JoobiPriceWindow, zone: JoobiPricePreview['marketZone']) {
  if (row.sessionState !== 'intraday' || !row.quoteAt || !zone) return null;
  const time = Date.parse(row.quoteAt);
  if (!Number.isFinite(time)) return null;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
  if (day !== row.day) return null;
  return new Intl.DateTimeFormat('ko-KR', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(time)
    .replace(/:(\d{2})$/, (_, minute: string) => minute === '00' ? '시' : `시 ${Number(minute)}분`);
}

function Percent({ value }: { value: number }) {
  const magnitude = Math.abs(value).toFixed(2);
  const direction = magnitude === '0.00' ? 'flat' : value < 0 ? 'down' : 'up';
  return <span className={styles.percent} data-direction={direction}>
    {direction === 'down' ? '−' : direction === 'up' ? '+' : ''}{magnitude}%
  </span>;
}

function compareLabel(label: string) {
  return label.replace(/^(코스피|코스닥) 시장$/, '$1');
}

type PriceRow = JoobiPriceWindow & { changePercent: number };

function basisSentence(row: PriceRow, preview: JoobiPricePreview, index: boolean) {
  const day = dateLabel(row.day, row.day.slice(0, 4) !== preview.answerDay?.slice(0, 4));
  const baseline = dateLabel(row.baselineDay, row.baselineDay.slice(0, 4) !== row.day.slice(0, 4));
  const clock = quoteClock(row, preview.marketZone);
  const when = row.sessionState === 'closed' ? '마감' : row.sessionState === 'intraday' ? clock || '장중' : '마지막으로 확인한';
  const value = index ? '지수는' : '가격은';
  const subject = `${day} ${when} ${value} ${baseline} 종가`;
  if (row.changePercent === 0) return `${subject}와 같았어요.`;
  const magnitude = Math.abs(row.changePercent).toFixed(2);
  if (magnitude === '0.00') return `${subject}와의 차이가 작아 등락률이 0.00%로 표시돼요.`;
  return `${subject}보다 ${magnitude}% ${row.changePercent < 0 ? '낮았어요' : '높았어요'}.`;
}

function PriceComparison({ preview }: { preview: JoobiPricePreview }) {
  const peers = preview.prices.slice(1);
  const crossesYear = preview.baselineDay.slice(0, 4) !== preview.day.slice(0, 4);
  const exchangeDay = dateLabel(preview.day, (preview.period !== '1d' && crossesYear) || preview.day.slice(0, 4) !== preview.answerDay?.slice(0, 4));
  const baseline = dateLabel(preview.baselineDay, crossesYear);
  const interval = preview.period === '1d' ? exchangeDay : `${baseline}~${exchangeDay}`;
  const markets = peers.map(peer => compareLabel(peer.label)).join(' · ');
  const label = peers.length === 1 && /[가-힣]$/.test(markets) ? `${markets}${gwaWa(markets)} 비교` : `${markets} 비교`;
  return <details className={styles.comparison} data-price-comparison="">
    <summary className={readingUI.disclosure}>{interval} {label}</summary>
    <div className={styles.comparisonBody}>
      <p>{baseline} 종가 대비 {exchangeDay} 기준{preview.marketZone === 'America/New_York' && ' · 미국 동부시간'}</p>
      <ul>{peers.map(peer => <li key={peer.symbol}><span>{peer.label}</span><Percent value={peer.changePercent} /></li>)}</ul>
      <p>시장과 같은 방향으로 움직여도 이유는 다를 수 있어요.</p>
    </div>
  </details>;
}

function lowSentence(low: number, isIndex: boolean) {
  const subject = isIndex ? '이날 지수의 장중 최저치' : '이날 장중 최저가';
  const magnitude = Math.abs(low).toFixed(2);
  if (low === 0) return `${subject}는 직전 거래일 종가와 같았어요.`;
  if (magnitude === '0.00') return `${subject}와 직전 거래일 종가의 차이가 작아 0.00%로 표시돼요.`;
  return `${subject}는 직전 거래일 종가보다 ${magnitude}% ${low < 0 ? '낮았어요' : '높았어요'}.`;
}

type PriceStripProps = {
  preview: JoobiPricePreview;
  annotations?: Readonly<Record<string, ReactNode>>;
  explainBasis?: boolean;
  intradayLowChangePercent?: number;
};

export default function PriceStrip({ preview, annotations, explainBasis = false, intradayLowChangePercent: low }: PriceStripProps) {
  const [primary, ...peers] = preview.prices;
  if (!primary) return null;
  const { answerDay, marketZone } = preview;
  const primaryRow: PriceRow = { ...preview, changePercent: primary.changePercent };
  const rows = preview.otherWindow ? [primaryRow, preview.otherWindow] : [primaryRow];
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.baselineDay.localeCompare(b.baselineDay));
  const zoneNote = marketZone === 'America/New_York' ? '미국 동부시간' : '';
  const shareDay = rows.length === 2 && rows[0].day === rows[1].day;
  const datedRows = !shareDay && preview.period === '1d' && preview.otherWindow?.period === '1d' && preview.otherWindow.symbol === primary.symbol;
  const timeline = Boolean(datedRows && (annotations || explainBasis));
  const isIndex = primary.symbol.startsWith('^');
  const title = isIndex ? `${compareLabel(primary.label)} 등락률` : `${primary.label} 주가`;
  return <section aria-label={title} className={styles.strip} data-timeline={timeline || undefined}>
    <span className={styles.caption} aria-hidden="true">{title}</span>
    <dl className={styles.rows}>
      {rows.map(row => {
        const periodLabel = row.calendar === 'lastWeek' ? '지난주' : row.calendar === 'lastMonth' ? '지난달'
          : row.period === '5d' ? '최근 5거래일' : row.period === '1m' ? '최근 20거래일'
          : shareDay && row.period === '1d' ? '최근 1거래일' : null;
        const relative = calendarLabel(row.day, answerDay);
        const day = dateLabel(row.day, row.day.slice(0, 4) !== answerDay?.slice(0, 4));
        const baseline = dateLabel(row.baselineDay, row.baselineDay.slice(0, 4) !== row.day.slice(0, 4));
        const state = row.sessionState === 'closed' ? '마감' : row.sessionState === 'intraday' ? '장중' : '마지막 가격';
        const clock = quoteClock(row, marketZone);
        const label = periodLabel || `${relative || day} ${state}`;
        const endDetail = periodLabel ? `${day} ${state}` : relative ? day : '';
        const observed = [endDetail, clock, zoneNote].filter(Boolean).join(' ');
        const annotation = datedRows ? annotations?.[row.day] : undefined;
        const basis = <>{observed && <>{observed} · </>}<span>{baseline} 종가 대비</span></>;
        return <div className={styles.row} data-price-day={row.day} key={row.day + row.baselineDay}>
          <dt>{label}</dt>
          <dd className={styles.value}><Percent value={row.changePercent} /></dd>
          <dd className={styles.basis}>
            {explainBasis ? <details className={styles.definition} data-price-basis="">
              <summary className={readingUI.disclosure}>{basis}</summary>
              <div className={styles.meaning}>
                <p>{basisSentence(row, preview, isIndex)}</p>
                <p>{isIndex ? '종가는 그날 장이 끝났을 때의 지수예요.' : '종가는 그날 장이 끝났을 때의 가격이에요.'}
                  {marketZone && ` 날짜와 시각은 ${zoneNote || '한국시간'}이에요.`}</p>
                {row === primaryRow && low !== undefined && Number.isFinite(low) && <p>{lowSentence(low, isIndex)}</p>}
                <p>등락률에는 배당금이 포함되지 않아요.</p>
              </div>
            </details> : <span className={styles.passiveBasis}>{basis}</span>}
          </dd>
          {annotation != null && <dd className={styles.annotation}>{annotation}</dd>}
          {explainBasis && row === primaryRow && peers.length > 0 && <dd className={styles.peers}><PriceComparison preview={preview} /></dd>}
        </div>;
      })}
    </dl>
  </section>;
}
