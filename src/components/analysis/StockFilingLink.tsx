import { ArrowUpRight } from 'lucide-react';
import { companyBusinessProfile, type DetailCompanyProfile } from '@/lib/companyBusinessProfile';
import { JUSUNG_REPORT_URL } from '@/lib/jusungBusiness';
import styles from './AnalysisPanel.module.css';

interface Filing {
  title: string;
  publisher: string;
  url: string;
}

export function selectDetailFiling(listing: string, profile: DetailCompanyProfile | null): Filing | undefined {
  if (!profile?.business || profile.business.level === 'restricted') return;
  const editorial = companyBusinessProfile(listing, profile.classification, profile.business);
  if (editorial.level === 'restricted' || (editorial.origin === 'engine' && editorial.level === 'missing')) return;
  const sources = [...editorial.sources, ...profile.business.sources];
  for (const source of sources) {
    if (listing === '036930.KQ' && source.url === JUSUNG_REPORT_URL) {
      return { title: '2026년 3분기 분기보고서', publisher: '금융감독원 전자공시 · 2026.11.13', url: source.url };
    }
    if (/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\w.-]+\.htm(?:l)?$/i.test(source.url)) {
      return { title: source.label, publisher: '미국 증권거래위원회', url: source.url };
    }
    if (/^https:\/\/dart\.fss\.or\.kr\/dsaf001\/main\.do\?rcpNo=\d{14}$/.test(source.url)) {
      return { title: source.label, publisher: '금융감독원 전자공시', url: source.url };
    }
  }
}

export function StockFilingLink({ filing }: { filing: Filing }) {
  return <section className={styles.filing} id="stock-filing" aria-labelledby="stock-filing-title">
    <h3 id="stock-filing-title" className={styles.filingTitle}>확인할 공시</h3>
    <a href={filing.url} target="_blank" rel="noopener noreferrer">
      <strong>{filing.title} <ArrowUpRight size={16} aria-hidden="true" /></strong>
      <span>{filing.publisher}<span className="sr-only"> · 새 창</span></span>
    </a>
  </section>;
}
