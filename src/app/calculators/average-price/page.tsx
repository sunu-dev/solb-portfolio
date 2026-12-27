import type { Metadata } from 'next';
import { Offer, Questions } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { AverageCalculator, AverageDrop, AverageFormula, AverageGoal, AverageSteps } from '@/components/public/calculators/AverageCalculator';
import { CalculatorProvider } from '@/components/public/calculators/Calculator';
import { Missing, NextPages } from '@/components/public/calculators/CalculatorParts';
import { exampleTexts } from '@/lib/calculators/amounts';
import { AVERAGE_EXAMPLE } from '@/lib/calculators/average';
import { AVERAGE_PAGE, HUB_PAGE } from '@/lib/calculators/copy';
import { publicMetadata } from '@/lib/publicMetadata';
import styles from '@/components/public/PublicPage.module.css';
import calculators from '@/components/public/calculators/Calculators.module.css';

const { path, name, title, description, lead, ask, missing, faqs, next } = AVERAGE_PAGE;

export const metadata: Metadata = publicMetadata({ title, description, path });

export default function AveragePricePage() {
  return (
    <PublicPage trail={[{ name: HUB_PAGE.name, path: HUB_PAGE.path }, { name, path }]}>
      <CalculatorProvider example={exampleTexts(AVERAGE_EXAMPLE)}>
        <div className={calculators.top}>
          <h1 className={styles.title}>{name}</h1>
          <p className={styles.lead}>{lead}</p>
          <AverageCalculator />
          <SharePage title={title} path={path} />
          <Offer title="내 종목에는 무슨 일이 있었을까요?" ask={ask} />
        </div>
        <div className={styles.columns}>
          <article>
            <section className={styles.section} aria-labelledby="steps">
              <h2 id="steps">더 살수록 평균은 덜 움직여요</h2>
              <AverageSteps />
            </section>
            <section className={styles.section} aria-labelledby="drop">
              <h2 id="drop">여기서 10% 내리면</h2>
              <AverageDrop />
            </section>
            <section className={styles.section} aria-labelledby="goal">
              <h2 id="goal">평균을 정하고 거꾸로 계산하기</h2>
              <AverageGoal />
            </section>
            <section className={styles.section} aria-labelledby="meaning">
              <h2 id="meaning">물타기가 뭐예요?</h2>
              <p>산 주식의 가격이 내렸을 때, 같은 주식을 더 사서 평균 산 가격을 낮추는 일이에요. 짠 국에 물을 더 부어 간을 맞추는 것과 비슷해요. 국이 계속 짜지면 물만 자꾸 늘어요.</p>
              <p>평균 산 가격은 지금까지 넣은 돈을 모두 더해 주식 수로 나눈 값이에요. 줄여서 ‘평단가’라고도 불러요.</p>
              <AverageFormula />
            </section>
            <Missing items={missing} />
            <Questions items={faqs} />
          </article>
          <NextPages links={next} />
        </div>
      </CalculatorProvider>
    </PublicPage>
  );
}
