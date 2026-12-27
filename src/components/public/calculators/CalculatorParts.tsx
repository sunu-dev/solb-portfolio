import Link from 'next/link';
import { BREAK_EVEN, type CalculatorPage } from '@/lib/calculators/copy';
import page from '../PublicPage.module.css';
import styles from './Calculators.module.css';

/** 내린 폭마다 본전까지 올라야 하는 폭. 숫자를 적어 바뀌는 표와 같은 모양으로 그린다. */
export function BreakEven() {
  const { title, lead, head, rows } = BREAK_EVEN;
  return (
    <section className={page.section} aria-labelledby="break-even">
      <h2 id="break-even">{title}</h2>
      <p>{lead}</p>
      <div className={styles.tableBox}>
        <table className={styles.table}>
          <thead><tr>{head.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{rows.map(([drop, back]) => <tr key={drop}><th scope="row">{drop}</th><td>{back}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

export function Missing({ items }: { items: CalculatorPage['missing'] }) {
  return (
    <section className={page.section} aria-labelledby="missing">
      <h2 id="missing">이 계산에 들어 있지 않은 것</h2>
      <dl className={page.points}>
        {items.map(({ name, text }) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
      </dl>
    </section>
  );
}

export function NextPages({ links }: { links: CalculatorPage['next'] }) {
  return (
    <aside className={`${page.aside} ${styles.next}`} aria-labelledby="others">
      <div className={page.asideInner}>
        <h2 id="others">이어서 볼까요?</h2>
        <ul>{links.map(({ label, href, note }) => <li key={href}><Link href={href} prefetch={false}>{label}<small>{note}</small></Link></li>)}</ul>
      </div>
    </aside>
  );
}
