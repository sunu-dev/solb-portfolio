import type { CSSProperties, ReactNode } from 'react';
import { candles, chartPanels, type ChartPanel } from '@/lib/words/chartPicture';
import type { BarPanel, ChartKind, FormulaCase, OrderBook, Picture, Term } from '@/lib/words/types';
import { formatKrw } from '@/utils/koreanNumber';
import { Flow } from './CalendarParts';
import page from './PublicPage.module.css';
import styles from './Words.module.css';

const SPOKEN = { '×': '곱하기', '÷': '나누기' };
const share = (value: number) => ({ '--share': Math.round(value * 1000) / 1000 }) as CSSProperties;

/** 용어 화면의 그림. 서버에서 모두 그려 자바스크립트가 없어도 보인다. 숫자는 그림 안에 글로도 적는다. */
export default function WordPicture({ picture }: { picture: Picture }) {
  return (
    <section className={page.section} aria-labelledby="picture">
      <h2 id="picture">{picture.title}</h2>
      {picture.lead && <p>{picture.lead}</p>}
      {drawing(picture)}
      {picture.note && <p className={page.checked}>{picture.note}</p>}
    </section>
  );
}

function drawing(picture: Picture): ReactNode {
  switch (picture.kind) {
    case 'steps': return <Flow steps={picture.steps} />;
    case 'formula': return <div className={styles.cases}>{picture.cases.map(item => <Equation key={item.label ?? item.result[1]} {...item} />)}</div>;
    case 'bars': return <Bars panels={picture.panels} />;
    case 'book': return <Book book={picture.book} />;
    case 'dots': return <Dots levels={picture.levels} />;
    case 'chart': return picture.chart === 'candle' ? <Candles /> : <Chart chart={picture.chart} label={`${picture.title}. ${picture.note ?? ''}`} />;
  }
}

const Value = ({ term: [name, value] }: { term: Term }) => <span className={styles.value}><small>{name}</small><b>{value}</b></span>;

function Equation({ label, left, sign, right, result }: FormulaCase) {
  return (
    <div className={styles.case}>
      {label && <h3>{label}</h3>}
      <p className={styles.equation}>
        <Value term={left} /><i aria-hidden="true">{sign}</i><span className="sr-only">{SPOKEN[sign]}</span><Value term={right} />
      </p>
      <p className={styles.result}><small>{result[0]}</small><strong>{result[1]}</strong></p>
    </div>
  );
}

function Bars({ panels }: { panels: BarPanel[] }) {
  const most = Math.max(...panels.flatMap(({ bars }) => bars.map(bar => bar.value)));
  return (
    <div className={panels.length > 1 ? styles.cases : undefined}>
      {panels.map(({ label, bars, note }) => (
        <div key={label ?? note} className={panels.length > 1 ? styles.case : styles.lone}>
          {label && <h3>{label}</h3>}
          <ul className={styles.bars}>
            {bars.map(({ name, value, text }) => (
              <li key={name}><span>{name}</span><span className={styles.bar}><i aria-hidden="true" style={share(value / most)} /><b>{text}</b></span></li>
            ))}
          </ul>
          <p>{note}</p>
        </div>
      ))}
    </div>
  );
}

function Book({ book: { sells, buys } }: { book: OrderBook }) {
  const most = Math.max(...[...sells, ...buys].map(([, count]) => count));
  const bar = (count: number) => <span className={styles.depth} style={share(count / most)}>{count}주</span>;
  return (
    <table className={styles.book}>
      <caption className="sr-only">호가창 예시. 위쪽은 팔려는 주문, 아래쪽은 사려는 주문이에요.</caption>
      <thead><tr><th scope="col">팔려는 주식</th><th scope="col">가격</th><th scope="col">사려는 주식</th></tr></thead>
      <tbody>
        {sells.map(([price, count], index) => <tr key={price} data-best={index === sells.length - 1 || undefined}><td>{bar(count)}</td><th scope="row">{price}</th><td /></tr>)}
        {buys.map(([price, count], index) => <tr key={price} data-best={index === 0 || undefined} data-first={index === 0 || undefined}><td /><th scope="row">{price}</th><td>{bar(count)}</td></tr>)}
      </tbody>
    </table>
  );
}

function Dots({ levels }: { levels: { rate: string; count: number }[] }) {
  const total = levels.reduce((sum, level) => sum + level.count, 0), middle = Math.ceil(total / 2);
  // 낮은 금리부터 세어 가운데에 오는 점을 찾는다.
  const below = levels.map((_, index) => levels.slice(index + 1).reduce((sum, level) => sum + level.count, 0));
  return (
    <ul className={styles.dots}>
      {levels.map(({ rate, count }, row) => {
        const inside = middle - below[row], here = inside >= 1 && inside <= count;
        return (
          <li key={rate}>
            <b>{rate}</b>
            <span className={styles.dotRow}>
              {Array.from({ length: count }, (_, index) => <i key={index} aria-hidden="true" data-middle={(here && index + 1 === inside) || undefined} />)}
              <span className="sr-only">{count}명</span>
            </span>
            {here && <em>가운데 점</em>}
          </li>
        );
      })}
    </ul>
  );
}

function Chart({ chart, label }: { chart: Exclude<ChartKind, 'candle'>; label: string }) {
  return <div className={styles.chart} role="img" aria-label={label}>{chartPanels(chart).map((panel, index) => <Panel key={index} {...panel} low={index > 0} />)}</div>;
}

function Panel({ lines, band, bars, barWidth, guides, zones, low }: ChartPanel & { low: boolean }) {
  return (
    <div className={styles.panel} data-low={low || undefined}>
      <div className={styles.plot}>
        {zones.map(zone => <span key={zone.from} className={styles.zone} style={{ top: `${zone.from}%`, height: `${zone.to - zone.from}%` }} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
          {band && <path d={band} className={styles.band} />}
          {bars.map(bar => <rect key={bar.x} x={bar.x - barWidth / 2} y={bar.y} width={barWidth} height={bar.height} className={styles.histogram} />)}
          {guides.map(guide => <path key={guide.name} d={`M0 ${guide.y}H100`} className={styles.guide} vectorEffect="non-scaling-stroke" />)}
          {lines.map(line => <path key={line.name} d={line.path} className={styles.line} data-main={line.main || undefined} vectorEffect="non-scaling-stroke" />)}
        </svg>
      </div>
      <div className={styles.names}>
        {guides.map(guide => <span key={guide.name} style={{ top: `${guide.y}%` }}>{guide.name}</span>)}
        {lines.map(line => <span key={line.name} data-main={line.main || undefined} style={{ top: `${line.labelY}%` }}>{line.name}</span>)}
      </div>
    </div>
  );
}

function Candles() {
  return (
    <div className={styles.cases}>
      {candles().map(({ name, note, rising, prices, body, wick }) => (
        <div key={name} className={styles.case}>
          <h3>{name} <small>{note}</small></h3>
          <div className={styles.candle} data-rising={rising}>
            <span aria-hidden="true" className={styles.wick} style={{ top: `${wick.top}%`, height: `${wick.height}%` }} />
            <span aria-hidden="true" className={styles.body} style={{ top: `${body.top}%`, height: `${body.height}%` }} />
            <ul>{prices.map(price => <li key={price.name} style={{ top: `${price.y}%` }}><b>{price.name}</b> {formatKrw(price.value, { suffix: '원', prefix: false })}</li>)}</ul>
          </div>
        </div>
      ))}
    </div>
  );
}
