import type { Metadata } from 'next';
import { Offer, Questions, Sources } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { CalculatorProvider } from '@/components/public/calculators/Calculator';
import { BreakEven, Missing, NextPages } from '@/components/public/calculators/CalculatorParts';
import { ReturnCalculator, ReturnFormula, ReturnMoves } from '@/components/public/calculators/ReturnCalculator';
import { exampleTexts } from '@/lib/calculators/amounts';
import { CALCULATORS_CHECKED_ON, HUB_PAGE, RETURN_PAGE, SALE_TAX_COPY, SALE_TAX_NOTE, SALE_TAX_SOURCES } from '@/lib/calculators/copy';
import { RETURN_EXAMPLE } from '@/lib/calculators/returns';
import { publicMetadata } from '@/lib/publicMetadata';
import styles from '@/components/public/PublicPage.module.css';
import calculators from '@/components/public/calculators/Calculators.module.css';

const { path, name, title, description, lead, ask, missing, faqs, next } = RETURN_PAGE;

export const metadata: Metadata = publicMetadata({ title, description, path });

export default function ReturnPage() {
  return (
    <PublicPage trail={[{ name: HUB_PAGE.name, path: HUB_PAGE.path }, { name: '수익률 계산기', path }]}>
      <CalculatorProvider example={exampleTexts(RETURN_EXAMPLE)}>
        <div className={calculators.top}>
          <h1 className={styles.title}>{name}</h1>
          <p className={styles.lead}>{lead}</p>
          <ReturnCalculator taxNote={SALE_TAX_NOTE} />
          <SharePage title={title} path={path} />
          <Offer title="내 종목에는 무슨 일이 있었을까요?" ask={ask} />
        </div>
        <div className={styles.columns}>
          <article>
            <section className={styles.section} aria-labelledby="moves">
              <h2 id="moves">가격이 이만큼 움직이면</h2>
              <ReturnMoves />
            </section>
            <BreakEven />
            <section className={styles.section} aria-labelledby="formula">
              <h2 id="formula">수익률은 이렇게 계산해요</h2>
              <p>산 가격에서 얼마나 움직였는지를 산 가격으로 나눠요. 넣은 돈 100원마다 몇 원을 벌거나 잃었는지와 같은 말이에요.</p>
              <ReturnFormula />
            </section>
            <section className={styles.section} aria-labelledby="tax">
              <h2 id="tax">팔 때 내는 거래세</h2>
              {SALE_TAX_COPY.map(text => <p key={text}>{text}</p>)}
            </section>
            <Missing items={missing} />
            <Questions items={faqs} />
            <Sources items={SALE_TAX_SOURCES} checkedOn={CALCULATORS_CHECKED_ON} />
          </article>
          <NextPages links={next} />
        </div>
      </CalculatorProvider>
    </PublicPage>
  );
}
