import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { explorationTopic } from '@/lib/contextExploration';
import { JUSUNG_PRODUCT_URL, JUSUNG_COMPANY_URL, JUSUNG_REPORT_URL, JUSUNG_STORY } from '@/lib/jusungBusiness';
import { StockReadingLink } from './StockReading';
import readingUI from '../ui/ReadingUI.module.css';
import styles from './StockCompanyOverview.module.css';

const reading = [
  { id: 'atomic-layer-deposition', context: '장비의 원리' },
  { id: 'equipment-orders', context: '실적 읽기' },
] as const;

export default function DepositionOverview({ name }: { name: string }) {
  return <section className={styles.overview} aria-label={`${name} 회사 한눈에`} data-company-overview data-company-coverage="detailed"
    data-explanation-overview="company" data-explanation-coverage="detailed">
    <div className={styles.equipmentFeature}>
      <header>
        <h3 className={styles.title}>칩을 만드는 데 쓰이는 증착 장비를 공급해요</h3>
        <p className={styles.lead} data-explanation-summary>{JUSUNG_STORY.customers}</p>
        <a className={styles.primarySource} href={JUSUNG_PRODUCT_URL} target="_blank" rel="noopener noreferrer" data-company-primary-source>
          <span>주성엔지니어링의 반도체 장비 보기</span><ArrowUpRight size={15} aria-hidden="true" /><span className="sr-only"> (새 창)</span>
        </a>
      </header>
      <figure className={styles.processFigure}>
        <div className={styles.cutaway} aria-hidden="true">
          <span className={styles.filmLabel}>얇은 막</span>
          <span className={styles.waferLabel}>웨이퍼</span>
        </div>
        <figcaption>증착 단면도 · 얇은 막이 웨이퍼의 홈을 따라 입혀져요.</figcaption>
      </figure>
    </div>
    <nav className={styles.nextReads} aria-label="증착 장비에서 이어 읽기">
      {reading.map(({ id, context }) => <StockReadingLink key={id} to={{ kind: 'topic', id }} place={'company:' + id} className={styles.nextRead}>
        <span className={styles.readTitle}><small>{context}</small><strong>{explorationTopic(id).title}</strong></span>
        <ChevronRight size={18} aria-hidden="true" />
      </StockReadingLink>)}
    </nav>
    <details className={styles.otherBusiness}>
      <summary className={readingUI.disclosure}>다른 사업과 분기보고서</summary>
      <p>디스플레이와 태양전지 생산 장비도 만들어요. 사업별 매출은 분기보고서의 ‘사업의 내용’에서 확인할 수 있어요.</p>
      <a href={JUSUNG_COMPANY_URL} target="_blank" rel="noopener noreferrer">주성엔지니어링 회사 소개 ↗<span className="sr-only"> (새 창)</span></a>
      <a href={JUSUNG_REPORT_URL} target="_blank" rel="noopener noreferrer">2026년 3분기 분기보고서 · DART ↗<span className="sr-only"> (새 창)</span></a>
    </details>
  </section>;
}
