import { ArrowRight } from 'lucide-react';
import { StockReadingEntry, StockReadingText } from './StockReading';
import { companyBusinessProfile } from '@/lib/companyBusinessProfile';
import { companyDetailCopy } from '@/lib/companyDetailCopy';
import { answerSentences } from '@/lib/answerParagraphs';
import { fundProfile, fundSummary } from '@/lib/fundExploration';
import { JUSUNG_STORY } from '@/lib/jusungBusiness';
import type { SectorProfile } from '@/lib/sectorExploration';
import styles from './StockDetailIntroduction.module.css';

/** Reuse the same sourced facts as company/product understanding, including its withdrawal decision. */
export default function StockDetailIntroduction({ symbol, isFund, profile, onOpen }: {
  symbol: string; isFund: boolean; profile?: SectorProfile; onOpen?: () => void;
}) {
  const business = companyBusinessProfile(symbol, profile?.classification, profile?.business);
  const { story, intro } = companyDetailCopy(business);
  const fund = isFund ? fundProfile(symbol) : undefined;
  const first = isFund ? fund && answerSentences(fundSummary(fund))[0] : intro ?? (onOpen ? business.summary : undefined);
  if (!first) return null;

  const daily = fund?.multiple
    ? `하루 수익률은 ${fund.multiple < 0 ? '반대 방향' : '같은 방향'} ${Math.abs(fund.multiple)}배를 목표로 해요.`
    : undefined;
  if (!onOpen) return <p className={styles.introduction} data-stock-introduction><StockReadingText>{daily ? `${first} ${daily}` : first}</StockReadingText></p>;

  const isProductListing = business.level === 'products' && !isFund;
  const isEquipment = story === JUSUNG_STORY && !isFund;
  const label = isFund ? '이 상품의 투자 대상' : isProductListing ? '거래소 등록 제품' : isEquipment ? '이 회사의 장비' : '이 회사의 사업';
  const headline = isProductListing ? profile?.classification?.products || first : first;
  return <section className={styles.card} aria-label={label} data-stock-introduction>
    <span className={styles.label}>{label}</span>
    <h3 className={styles.headline}>{headline}</h3>
    {isEquipment && <>
      <p className={styles.copy}>반도체 칩의 바탕이 되는 얇은 원판이 웨이퍼예요. 증착 장비는 이 표면을 필요한 물질로 고르게 덮어요.</p>
      <figure className={styles.waferFigure} data-company-product-illustration>
        <div className={styles.waferLayers} aria-hidden="true"><span className={styles.wafer} /><span className={styles.film} /></div>
        <figcaption><span>웨이퍼와 증착막</span> 분리해 그린 개념도</figcaption>
      </figure>
    </>}
    {daily && <p className={styles.copy}>{daily}</p>}
    <button type="button" onClick={onOpen} className={styles.open}>
      {isFund ? '상품 살펴보기' : isProductListing ? '등록 정보 보기' : isEquipment ? '장비가 하는 일' : '사업 살펴보기'}<ArrowRight size={16} aria-hidden="true" />
    </button>
    {!isEquipment && !isProductListing && <StockReadingEntry />}
  </section>;
}
