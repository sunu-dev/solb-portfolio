import { StockReadingText } from './StockReading';
import { companyBusinessProfile } from '@/lib/companyBusinessProfile';
import { companyDetailCopy } from '@/lib/companyDetailCopy';
import { answerSentences } from '@/lib/answerParagraphs';
import { fundProfile, fundSummary } from '@/lib/fundExploration';
import type { SectorProfile } from '@/lib/sectorExploration';
import styles from './StockDetailIntroduction.module.css';

/** Reuse the same sourced facts as company/product understanding, including its withdrawal decision. */
export default function StockDetailIntroduction({ symbol, isFund, profile }: {
  symbol: string; isFund: boolean; profile?: SectorProfile;
}) {
  const business = companyBusinessProfile(symbol, profile?.classification, profile?.business);
  const fund = isFund ? fundProfile(symbol) : undefined;
  const first = isFund ? fund && answerSentences(fundSummary(fund))[0] : companyDetailCopy(business).intro;
  if (!first) return null;

  const daily = fund?.multiple
    ? `하루 수익률은 ${fund.multiple < 0 ? '반대 방향' : '같은 방향'} ${Math.abs(fund.multiple)}배를 목표로 해요.`
    : undefined;
  return <p className={styles.introduction} data-stock-introduction>
    <StockReadingText>{daily ? `${first} ${daily}` : first}</StockReadingText>
  </p>;
}
