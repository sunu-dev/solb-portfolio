import type { Metadata } from 'next';
import { Offer } from '@/components/public/CalendarParts';
import JsonLd from '@/components/public/JsonLd';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import WordFinder from '@/components/public/WordFinder';
import { PLAIN_WORDS, WORD_GROUPS, WORD_PAGES, wordPath } from '@/lib/words';
import { publicMetadata } from '@/lib/publicMetadata';
import styles from '@/components/public/PublicPage.module.css';

const PATH = '/words', HEADING = '주식 용어 사전';

export const metadata: Metadata = publicMetadata({
  title: '주식 용어 정리 — 초보자도 이해하는 쉬운 뜻풀이',
  description: `공매도, 배당락, PER, 시가총액처럼 뉴스와 앱에서 만나는 주식 용어 ${WORD_PAGES.length + PLAIN_WORDS.length}개를 쉬운 말로 풀었어요. 뜻과 예시, 뉴스에서 쓰이는 모습, 내 주식과의 관계까지 볼 수 있어요.`,
  path: PATH,
});

export default function WordsPage() {
  const groups = WORD_GROUPS.map(({ id, title, note, words }) => ({ id, title, note, words: words.map(({ slug, name, summary, aliases }) => ({ slug, name, summary, keys: (aliases ?? []).join(' ') })) }));
  return (
    <PublicPage trail={[{ name: '용어 사전', path: PATH }]}>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'DefinedTermSet', '@id': `https://joobi.kr${PATH}`, name: '주비 주식 용어 사전', url: `https://joobi.kr${PATH}`, inLanguage: 'ko',
        hasDefinedTerm: WORD_PAGES.map(({ slug, name, summary }) => ({ '@type': 'DefinedTerm', name, description: summary, url: `https://joobi.kr${wordPath(slug)}` })),
      }} />
      <div className={styles.single}>
        <h1 className={styles.title}>{HEADING}</h1>
        <p className={styles.lead}>뉴스와 앱에서 만나는 주식 용어를 쉬운 말로 풀었어요. 궁금한 말을 누르면 뜻과 예시, 뉴스에서 쓰이는 모습, 내 주식과의 관계까지 이어져요.</p>
        <WordFinder groups={groups} plain={PLAIN_WORDS} />
        <SharePage title={HEADING} path={PATH} />
        <Offer title="이 말들이 내 종목에서는 어떻게 쓰일까요?" ask="주식을 처음 시작하는데 어떤 용어부터 알면 돼요?" />
      </div>
    </PublicPage>
  );
}
