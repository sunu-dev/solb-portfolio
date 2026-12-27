import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Offer, Questions } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import HillScene from '@/components/public/calculators/HillScene';
import TankScene from '@/components/public/calculators/TankScene';
import { AVERAGE_EXAMPLE } from '@/lib/calculators/average';
import { AVERAGE_PAGE, HUB_PAGE, RETURN_PAGE } from '@/lib/calculators/copy';
import { RETURN_EXAMPLE } from '@/lib/calculators/returns';
import { publicMetadata } from '@/lib/publicMetadata';
import styles from '@/components/public/PublicPage.module.css';
import calculators from '@/components/public/calculators/Calculators.module.css';

const { path, name, title, description, lead, ask, words, faqs } = HUB_PAGE;

export const metadata: Metadata = publicMetadata({ title, description, path });

/** 카드의 그림은 예시 숫자의 마지막 모습이다. 움직이거나 고치는 것은 계산기 화면에서 한다. */
const FRAME = { progress: 1, currency: 'krw', width: 350, height: 290, alt: '' } as const;
const CARDS = [
  { page: AVERAGE_PAGE, picture: <TankScene {...FRAME} shown={AVERAGE_EXAMPLE.krw} told={AVERAGE_EXAMPLE.krw} /> },
  { page: RETURN_PAGE, picture: <HillScene {...FRAME} shown={RETURN_EXAMPLE.krw} told={RETURN_EXAMPLE.krw} /> },
];

export default function CalculatorsPage() {
  return (
    <PublicPage trail={[{ name, path }]}>
      <div className={styles.single}>
        <h1 className={styles.title}>{name}</h1>
        <p className={styles.lead}>{lead}</p>
        <ul className={calculators.cards}>
          {CARDS.map(({ page, picture }) => (
            <li key={page.path}>
              <Link href={page.path} prefetch={false}>
                <h2>{page.name} <ArrowRight size={20} aria-hidden="true" /></h2>
                <p>{page.lead}</p>
                <div aria-hidden="true">{picture}</div>
              </Link>
            </li>
          ))}
        </ul>
        <SharePage title={title} path={path} />
        <section className={`${styles.section} ${calculators.reading}`} aria-labelledby="terms">
          <h2 id="terms">계산기에 나오는 말</h2>
          <dl className={styles.points}>{words.map(word => <div key={word.name}><dt>{word.name}</dt><dd>{word.text}</dd></div>)}</dl>
        </section>
        <div className={calculators.reading}><Questions items={faqs} /></div>
        <Offer title="내 종목에는 무슨 일이 있었을까요?" ask={ask} />
      </div>
    </PublicPage>
  );
}
