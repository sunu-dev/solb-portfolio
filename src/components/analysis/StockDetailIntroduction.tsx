import { ChevronRight } from 'lucide-react';
import FinancialText from '../common/FinancialText';
import { companyBusinessProfile } from '@/lib/companyBusinessProfile';
import { companyStory } from '@/lib/companyStories';
import { answerSentences } from '@/lib/answerParagraphs';
import { fundProfile, fundSummary } from '@/lib/fundExploration';
import type { SectorProfile } from '@/lib/sectorExploration';
import styles from './StockDetailIntroduction.module.css';

/** Reuse the same sourced facts as company/product understanding, including its withdrawal decision. */
export default function StockDetailIntroduction({ symbol, name, isFund, profile, onOpen }: {
  symbol: string; name: string; isFund: boolean; profile?: SectorProfile; onOpen: () => void;
}) {
  const business = companyBusinessProfile(symbol, profile?.classification, profile?.business);
  const fund = isFund ? fundProfile(symbol) : undefined;
  const story = !isFund && business.summary && business.origin !== 'engine' ? companyStory(symbol) : undefined;
  const known = isFund ? fund && fundSummary(fund) : story?.headline ?? business.summary;
  const first = known && answerSentences(known)[0];
  const daily = fund?.multiple
    ? `하루 수익률은 ${fund.multiple < 0 ? '반대 방향' : '같은 방향'} ${Math.abs(fund.multiple)}배를 목표로 해요.`
    : undefined;
  const unavailable = isFund ? '이 상품의 투자 대상을 아직 확인하지 못했어요.'
    : business.availability === 'loading' ? '회사 소개를 확인하고 있어요.'
    : business.availability === 'unavailable' ? '회사 소개를 불러오지 못했어요.'
    : business.availability === 'rechecking' ? '회사 소개의 출처를 다시 확인하고 있어요.'
    : '확인된 회사 소개가 아직 없어요.';
  return <div className={styles.introduction} data-stock-introduction>
    <p className={styles.copy}>{first
      ? <FinancialText>{daily ? `${first} ${daily}` : first}</FinancialText>
      : unavailable}</p>
    <button type="button" className={styles.more} onClick={onOpen} aria-label={`${name} ${isFund ? '상품' : '회사'} 이해로 이동`}>
      {isFund ? '상품 구조' : '회사 정보'} <ChevronRight size={14} aria-hidden="true" />
    </button>
  </div>;
}
