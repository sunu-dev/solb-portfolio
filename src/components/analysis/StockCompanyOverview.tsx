import { ArrowUpRight, FileText } from 'lucide-react';
import { StockReadingText } from './StockReading';
import { companyDetailCopy } from '@/lib/companyDetailCopy';
import { companyBusinessProfile } from '@/lib/companyBusinessProfile';
import { JUSUNG_STORY } from '@/lib/jusungBusiness';
import { classifiedSectors, sectorCompany, type SectorProfile } from '@/lib/sectorExploration';
import { explorationCompany } from '@/lib/contextExploration';
import { getStockIdentityKey } from '@/utils/stockCurrency';
import { industryArtwork, sectorArtwork } from '@/lib/sectorArtwork';
import { SectorArtworkView } from '../explore/SectorIllustration';
import readingUI from '../ui/ReadingUI.module.css';
import styles from './StockCompanyOverview.module.css';
import CompanyBusinessFlow from './CompanyBusinessFlow';
import { companyBusinessFlow } from '@/lib/companyBusinessFlow';
import StockPriceDrivers from './StockPriceDrivers';
import { withoutRepeatedGlosses } from '@/utils/repeatedGloss';
import InstrumentExplorationEntry from '../explore/InstrumentExplorationEntry';
import type { ExplorationReadingState } from '../explore/ContextExploration';
import DepositionOverview from './DepositionOverview';
import { dayLabelKo } from '@/utils/koreanDate';

export default function StockCompanyOverview({ symbol, name, profile, onRetry, exploration, onExplorationChange, onOpenStock }: {
  symbol: string; name: string; profile?: SectorProfile; onRetry?: () => void;
  exploration?: { open?: boolean; reading?: ExplorationReadingState };
  onExplorationChange?: (state: { open?: boolean; reading?: ExplorationReadingState }) => void;
  onOpenStock?: (symbol: string, reading: ExplorationReadingState) => void;
}) {
  const business = companyBusinessProfile(symbol, profile?.classification, profile?.business);
  const restricted = business.level === 'restricted';
  const summary = business.summary;
  const { story, guide, continuation } = companyDetailCopy(business);
  if (story === JUSUNG_STORY) return <DepositionOverview name={name} />;
  const detail = business.origin === 'engine' ? (business.level === 'detailed' ? business : undefined) : story;
  const firstQuestion = story?.questions[0];
  const comparison = guide?.comparison;
  const earnings = guide?.paths.earnings;
  const title = comparison?.title ?? firstQuestion?.question ?? (earnings ? '실적에서 확인할 점'
    : detail ? (continuation ? '제품과 사업' : '고객과 수익 구조') : summary ? (business.level === 'products' ? '거래소에 등록된 주요 제품' : '제품과 사업') : '종목·업종 정보');
  const rawLead = comparison ? undefined : firstQuestion?.answer ?? earnings?.watch ?? continuation;
  // 같은 화면의 문단끼리 같은 용어 풀이를 되풀이하지 않는다(TSLA: FSD·로보택시 풀이가 두 번, 2026-12-13).
  const [availableLead, customers, revenue, watch] = withoutRepeatedGlosses([rawLead, detail?.customers, detail?.revenue, detail?.watch?.replace(/^주비의 점검 관점이에요\.\s*/, '')]);
  const primarySource = comparison && guide.source;
  const sources = business.sources.filter(source => source.url !== primarySource?.url);
  const peer = comparison && sectorCompany(comparison.peer);
  // The comparison company's material is not evidence about this company (2026-12-11: Samsung listed a Sandisk source).
  const peerSource = peer?.source && { ...peer.source, label: `비교 회사 자료 · ${peer.source.label}` };
  for (const source of [primarySource ? undefined : guide?.source, peerSource]) {
    if (source && !sources.some(item => item.url === source.url)) sources.push(source);
  }
  const classification = classifiedSectors(symbol, profile);
  const sector = classification.sectors[0];
  const peers = sector?.companies.filter(id => getStockIdentityKey(id) !== getStockIdentityKey(symbol))
    .map(id => explorationCompany(id)?.name).filter(Boolean).slice(0, 2);
  const reviewedArt = classification.basis === 'reviewed' && sector && sectorArtwork(sector.id)
    ? { id:sector.id, artwork:sectorArtwork(sector.id) } : undefined;
  const art = restricted || !summary ? undefined : reviewedArt
    || (profile?.classification?.industryId && industryArtwork(profile.classification.industryId))
    || (sector && sectorArtwork(sector.id) ? { id:sector.id, artwork:sectorArtwork(sector.id) } : undefined);

  return <section className={styles.overview} aria-label={`${name} 회사 한눈에`} data-company-overview data-company-coverage={business.level}
    data-explanation-overview="company" data-explanation-coverage={business.level}>
    <header>
      <h3 className={styles.title}>{title}</h3>
      {availableLead && <p className={styles.lead} data-explanation-summary><StockReadingText>{availableLead}</StockReadingText></p>}
      {!summary && <p className={styles.lead} data-explanation-summary>{restricted
        ? '이 종목은 증권 종류나 기업 상태를 먼저 확인해야 해요.'
        : business.availability === 'loading' ? '사업 소개를 확인하고 있어요.'
        : business.availability === 'unavailable' ? '사업 소개를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.'
        : business.availability === 'rechecking' ? '사업 소개의 근거를 다시 확인하고 있어요.'
        : '이 회사의 사업 소개는 주비에 아직 준비되지 않았어요.'}</p>}
      {business.availability === 'unavailable' && onRetry && <button type="button" className={styles.retry} onClick={onRetry}>회사 설명 다시 불러오기</button>}
    </header>
    {comparison && <dl className={styles.comparison} data-business-comparison>
      {comparison.rows.map(row => <div key={row.label}>
        <dt>{row.label}</dt><dd><StockReadingText>{row.body}</StockReadingText></dd>
      </div>)}
    </dl>}
    {primarySource && <a className={styles.primarySource} href={primarySource.url} target="_blank" rel="noopener noreferrer" data-company-primary-source>
      <FileText size={16} aria-hidden="true" /><span>{primarySource.label}</span><ArrowUpRight size={14} aria-hidden="true" /><span className="sr-only"> (새 창)</span>
    </a>}
    {detail && !restricted && <div className={styles.chapters}>
      {firstQuestion && continuation && <section className={styles.chapter}><h4>제품과 쓰임</h4><p><StockReadingText>{continuation}</StockReadingText></p></section>}
      <section className={styles.chapter}><h4>누가, 왜 쓰나요?</h4><p><StockReadingText>{customers ?? ''}</StockReadingText></p></section>
      <section className={styles.chapter}><h4>어떻게 돈을 버나요?</h4><p><StockReadingText>{revenue ?? ''}</StockReadingText></p>
        {business.origin !== 'engine' && companyBusinessFlow(symbol) && <details className={styles.businessFlow}><summary className={readingUI.disclosure}>돈이 들어오는 과정 살펴보기</summary><CompanyBusinessFlow symbol={symbol} /></details>}
      </section>
    </div>}
    {detail && !restricted && <details className={styles.businessQuestion}><summary className={readingUI.disclosure}>실적을 볼 때 무엇을 확인할까요?</summary>
      <p><StockReadingText>{watch ?? ''}</StockReadingText></p><span className={styles.editorialNote}>주비의 점검 관점</span>
    </details>}
    {story && story.questions.length > 1 && <div className={styles.companyQuestions} aria-label={`${name} 더 알아보기`}>{story.questions.slice(1).map(question => <details key={question.id} className={styles.businessQuestion}>
      <summary className={readingUI.disclosure}>{question.question}</summary>
      <p><StockReadingText>{question.answer}</StockReadingText></p>
    </details>)}</div>}
    {!restricted && <div data-company-exploration-anchor className={comparison ? styles.peerComparison : undefined}>
      {comparison && peer && <p data-company-peer-comparison><StockReadingText>{comparison.peerReason}</StockReadingText></p>}
      <InstrumentExplorationEntry label={sector ? `${sector.name} ${classification.basis === 'reviewed' ? '기업 비교' : '업종 둘러보기'}` : '산업 둘러보기'} symbol={symbol} profile={profile} sector={sector?.id}
      description={comparison ? undefined : classification.basis === 'reviewed' && peers?.length ? peers.join(' · ') : sector ? '이 업종에서 다루는 제품과 서비스' : '관심 있는 산업에서 기업 찾아보기'}
      scope={sector ? undefined : '이 종목의 업종 정보는 아직 없어요. 관심 있는 산업을 직접 골라볼 수 있어요.'}
      open={exploration?.open} onOpenChange={open => onExplorationChange?.({ ...exploration, open })}
      reading={exploration?.reading} onReadingChange={reading => onExplorationChange?.({ ...exploration, reading })} onOpenStock={onOpenStock} /></div>}
    {summary && !restricted && <StockPriceDrivers />}
    {!detail && summary && !comparison && <p className={styles.note}>사업별 매출 비중과 자세한 수익 구조는 아직 정리하지 못했어요.</p>}
    <div className={styles.references}>
      {story && business.origin !== 'engine' && !restricted && <details><summary className={readingUI.disclosure}>생활 속 예로 이해하기</summary><p>{story.example}</p><small>이해를 돕기 위한 가상 상황이에요.</small></details>}
      {sector && !restricted && <p className={styles.businessLabel}>{sector.name} · {classification.basis === 'reviewed' ? '확인한 사업 분야' : '거래소·자료 제공처의 업종'}</p>}
      {business.origin === 'engine' && business.sourcePublishedAt && <p className={styles.businessLabel}>사업 자료 {business.sourcePublishedAt.slice(0, 10).replaceAll('-', '. ')} 발표 기준</p>}
      {sources.length > 0 && <section className={styles.sourceList} aria-label="사업 설명의 근거"><h4>사업 설명의 근거</h4>{sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer">{source.label}{'reviewedAt' in source && source.reviewedAt ? ` · ${dayLabelKo(source.reviewedAt, { year: true })} 확인` : ''} ↗<span className="sr-only"> (새 창)</span></a>)}</section>}
      {art && <details className={styles.industryVisual}><summary className={readingUI.disclosure}>산업 그림으로 살펴보기</summary><div className={styles.artwork}>
        <SectorArtworkView key={art.id} id={art.id} art={art.artwork} />
        <p className={styles.artNote}>산업을 설명하는 대표 장면이에요. 이 회사의 실제 설비는 아니에요.</p>
      </div></details>}
    </div>
  </section>;
}
