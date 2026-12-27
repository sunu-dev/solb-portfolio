import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { SiteLink } from '@/config/siteLinks';
import { wordPath } from '@/lib/words';
import type { WordGroup, WordPage, WordTable } from '@/lib/words/types';
import page from './PublicPage.module.css';
import styles from './Words.module.css';

/** 휴대폰에서 줄을 묶음으로 펼치면 표의 뜻이 사라진다. role을 적어 두어 화면을 읽어 주는 기능이 계속 표로 읽게 한다. */
export function Table({ table, index }: { table: WordTable; index: number }) {
  const id = `table-${index}`, [corner, ...heads] = table.head;
  // 두 칸짜리 표는 칸 이름을 되풀이하지 않아도 읽힌다.
  const labelled = table.stack && heads.length > 1;
  const numbers = table.rows.every(([, ...cells]) => cells.every(cell => /^[-−+]?\d/.test(cell)));
  return (
    <section className={page.section} aria-labelledby={id}>
      <h2 id={id}>{table.title}</h2>
      {table.lead && <p>{table.lead}</p>}
      <table role="table" aria-labelledby={id} className={styles.table} data-words={table.stack || undefined} data-numbers={(!table.stack && numbers) || undefined}>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">{corner || <span className="sr-only">무엇을 견주나요</span>}</th>
            {heads.map(head => <th key={head} role="columnheader" scope="col">{head}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {table.rows.map(([name, ...cells]) => (
            <tr key={name} role="row">
              <th role="rowheader" scope="row">{name}</th>
              {cells.map((cell, at) => <td key={heads[at]} role="cell" data-label={labelled ? heads[at] : undefined}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {table.note && <p className={page.checked}>{table.note}</p>}
    </section>
  );
}

export function News({ items }: { items: WordPage['news'] }) {
  return (
    <section className={page.section} aria-labelledby="news">
      <h2 id="news">뉴스에서 이렇게 만나요</h2>
      <dl className={page.points}>
        {items.map(({ phrase, meaning }) => <div key={phrase}><dt className={styles.quote}>{phrase}</dt><dd>{meaning}</dd></div>)}
      </dl>
    </section>
  );
}

export function SeeAlso({ links }: { links: SiteLink[] }) {
  return (
    <ul className={styles.seeAlso}>
      {links.map(({ label, href }) => <li key={href}><Link href={href} prefetch={false}>{label}<ChevronRight size={16} aria-hidden="true" /></Link></li>)}
    </ul>
  );
}

export function Compare({ items }: { items: WordPage['compare'] }) {
  return (
    <section className={page.section} aria-labelledby="compare">
      <h2 id="compare">함께 알아두면 덜 헷갈려요</h2>
      <ul className={styles.compare}>
        {items.map(({ name, slug, text }) => (
          <li key={name}>
            {slug
              ? <Link href={wordPath(slug)} prefetch={false} className={styles.compareItem}><strong>{name}<ChevronRight size={18} aria-hidden="true" /></strong><span>{text}</span></Link>
              : <div className={styles.compareItem}><strong>{name}</strong><span>{text}</span></div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OtherWords({ group, current }: { group: WordGroup; current: string }) {
  return (
    <aside className={page.aside} aria-labelledby="others">
      <div className={page.asideInner}>
        <h2 id="others">{group.title}</h2>
        <ul>
          {group.words.filter(word => word.slug !== current).map(word => (
            <li key={word.slug}><Link href={wordPath(word.slug)} prefetch={false}>{word.name}<small>{word.summary}</small></Link></li>
          ))}
          <li><Link href="/words" prefetch={false}>용어 모두 보기<small>주식의 기본부터 차트와 금리까지</small></Link></li>
        </ul>
      </div>
    </aside>
  );
}
