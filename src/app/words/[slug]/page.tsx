import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Offer, Questions, Sources } from '@/components/public/CalendarParts';
import JsonLd from '@/components/public/JsonLd';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { Compare, News, OtherWords, SeeAlso, Table } from '@/components/public/WordParts';
import WordPicture from '@/components/public/WordPicture';
import { WORD_PAGES, WORDS_CHECKED_ON, wordDescription, wordExample, wordGroupOf, wordMeaning, wordPage, wordPath } from '@/lib/words';
import { publicMetadata } from '@/lib/publicMetadata';
import styles from '@/components/public/PublicPage.module.css';
import words from '@/components/public/Words.module.css';

export const dynamicParams = false;
export const generateStaticParams = () => WORD_PAGES.map(({ slug }) => ({ slug }));

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const word = wordPage((await params).slug);
  return word ? publicMetadata({ title: `${word.name} 뜻 — ${word.summary}`, description: wordDescription(word), path: wordPath(word.slug) }) : {};
}

export default async function WordDetailPage({ params }: Params) {
  const word = wordPage((await params).slug), group = word && wordGroupOf(word.slug);
  if (!word || !group) notFound();
  const path = wordPath(word.slug), heading = `${word.name} 뜻`, meaning = wordMeaning(word), example = wordExample(word);
  return (
    <PublicPage trail={[{ name: '용어 사전', path: '/words' }, { name: word.name, path }]}>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'DefinedTerm', name: word.name, ...(word.aliases ? { alternateName: word.aliases } : {}),
        description: meaning, url: `https://joobi.kr${path}`, inLanguage: 'ko', inDefinedTermSet: 'https://joobi.kr/words',
      }} />
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{heading}</h1>
          <p className={words.gist}><span>{word.summary}</span></p>
          <p className={styles.lead}>{meaning}</p>
          {example && <div className={styles.example}><p><strong>예를 들면</strong>{example}</p></div>}
          <SharePage title={`${heading} — ${word.summary}`} path={path} />

          {word.picture && <WordPicture picture={word.picture} />}
          {word.tables?.map((table, index) => <Table key={table.title} table={table} index={index} />)}

          <News items={word.news} />

          <section className={styles.section} aria-labelledby="mine">
            <h2 id="mine">내 주식과는 어떻게 이어질까요?</h2>
            <p>{word.mine}</p>
            {word.seeAlso && <SeeAlso links={word.seeAlso} />}
          </section>

          <Compare items={word.compare} />
          <Offer title="내가 고른 종목으로 이어서 볼까요?" ask={word.ask} />
          <Questions items={word.faqs} />
          <Sources items={word.sources} checkedOn={WORDS_CHECKED_ON} />
        </article>
        <OtherWords group={group} current={word.slug} />
      </div>
    </PublicPage>
  );
}
