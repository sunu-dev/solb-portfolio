'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import type { SiteLink } from '@/config/siteLinks';
import { askLinkHref } from '@/lib/joobiAskLink';
import styles from './Words.module.css';

export interface FinderWord { slug: string; name: string; summary: string; keys: string }
export interface FinderGroup { id: string; title: string; note: string; words: FinderWord[] }
export interface FinderPlain { id: string; name: string; summary: string; meaning: string; link?: SiteLink }

const squash = (text: string) => text.toLowerCase().replace(/[\s·]/g, '');
/** '공매도 뜻', 'PER이란?'처럼 검색하던 버릇대로 적어도 용어만 남긴다. */
export const askedWord = (text: string) => text.trim().replace(/\s*(?:이?란|뜻|의미)?\s*\?*$/, '') || text.trim();

/** 용어 목록과 찾기. 처음 화면(서버 HTML)에는 모든 용어와 링크가 들어 있고, 글자를 넣으면 맞는 것만 남긴다. */
export default function WordFinder({ groups, plain }: { groups: FinderGroup[]; plain: FinderPlain[] }) {
  const [text, setText] = useState('');
  const field = useId(), word = askedWord(text), query = squash(word);
  const fits = (...parts: string[]) => !query || parts.some(part => squash(part).includes(query));
  const shown = groups.map(group => ({ ...group, words: group.words.filter(item => fits(item.name, item.keys, item.summary)) })).filter(group => group.words.length);
  const others = plain.filter(item => fits(item.name, item.summary));
  const count = shown.reduce((sum, group) => sum + group.words.length, 0) + others.length;
  return (
    <>
      <div className={styles.finder}>
        <label htmlFor={field}>용어 찾기</label>
        <span className={styles.field}>
          <Search size={20} aria-hidden="true" />
          <input id={field} type="search" value={text} onChange={event => setText(event.target.value)} placeholder="예: 시총, 빚투, 20일선" autoComplete="off" enterKeyHint="search" />
        </span>
        <p className={styles.found} role="status">
          {query && (count
            ? `${count}개를 찾았어요.`
            : <>찾는 말이 아직 없어요. <Link href={askLinkHref(`${word}, 무슨 뜻이에요?`)} prefetch={false}>주비에게 물어보기</Link></>)}
        </p>
      </div>
      {shown.map(({ id, title, note, words }) => (
        <section key={id} className={styles.group} aria-labelledby={id}>
          <h2 id={id}>{title}<small>{note}</small></h2>
          <ul className={styles.words}>
            {words.map(({ slug, name, summary }) => <li key={slug}><Link href={`/words/${slug}`} prefetch={false}><strong>{name}</strong><span>{summary}</span></Link></li>)}
          </ul>
        </section>
      ))}
      {others.length > 0 && (
        <section className={styles.group} aria-labelledby="more">
          <h2 id="more">짧게 알아두기<small>뜻만 보면 되는 말</small></h2>
          <dl className={styles.plain}>
            {others.map(({ id, name, meaning, link }) => (
              <div key={id}><dt>{name}</dt><dd>{meaning}{link && <Link href={link.href} prefetch={false}>{link.label}</Link>}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}
