'use client';
import FinancialText from '@/components/common/FinancialText';

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { usageEvent } from '@/lib/usageTelemetry';
import { companyExploration, explorationFollowupReason, explorationCompany, explorationTopic, sectorForTopic, sectorQuestions, explorationRole, type ExplorationId } from '@/lib/contextExploration';
import { classifiedSectors, SECTORS, sectorById, sectorOverview, sectorsForCompany, type SectorId, type SectorProfile } from '@/lib/sectorExploration';
import { getStockIdentityKey } from '@/utils/stockCurrency';
import { industryGroup } from '@/lib/industryRegistry';
import CatalogIndustryExploration from './CatalogIndustryExploration';
import IndustryDirectory from './IndustryDirectory';
import CompanyBusinessExplanation from './CompanyBusinessExplanation';
import StockExplorationLink from './StockExplorationLink';
import { companyBusinessSummary, companyStory } from '@/lib/companyStories';
import readingUI from '../ui/ReadingUI.module.css';
import styles from './ContextExploration.module.css';
import SectorIllustration, { hasSectorIllustration } from './SectorIllustration';
import FundExploration, { type FundReadingState } from './FundExploration';
import { fundProfile } from '@/lib/fundExploration';
import { isDetailEtp, type DetailCompanyProfile } from '@/lib/companyBusinessProfile';
import { eunNeun } from '@/utils/koreanJosa';

type Step = { topic: ExplorationId } | { company: string } | { sector: SectorId } | { industry: string; industryCompany?: string };
export interface ExplorationReadingState { trail: Step[]; expanded: boolean; catalogDismissed: boolean; fund?:FundReadingState }
interface Props {
  topics: ExplorationId[]; context: string; industryOnly?:boolean; compact?: boolean; symbol?: string; profile?: SectorProfile & DetailCompanyProfile; isFund?: boolean;
  initialReadingState?: ExplorationReadingState;
  onReadingChange?: (reading: ExplorationReadingState) => void;
  onOpenStock?: (symbol: string, reading: ExplorationReadingState) => void;
  onNews?: () => void;
  onClose?: () => void;
}

/** Local, session-only reading trail. No AI call, portfolio write, or tracking of reading content. */
// 국내 종목 화면에서 미국 SEC 교육 자료 대신 보여 줄 국내 공시 원문(2026-12-14 확인: 200, 제목 '전자공시시스템').
const KR_DISCLOSURE_SOURCES = [{ label: '금융감독원 전자공시시스템(DART) · 사업보고서·분기보고서 원문', url: 'https://dart.fss.or.kr/' }];
const CHIP_TOPICS = new Set<ExplorationId>(['ai', 'semiconductors', 'hbm', 'hbm-production', 'gpu', 'memory-cycle']);
export default function ContextExploration({ topics, context, industryOnly = false, compact = false, symbol, profile, isFund, initialReadingState, onReadingChange, onOpenStock, onNews, onClose }: Props) {
  const [trail, setTrail] = useState<Step[]>(initialReadingState?.trail ?? []);
  const [expanded, setExpanded] = useState(initialReadingState?.expanded ?? !compact);
  const [catalogDismissed, setCatalogDismissed] = useState(initialReadingState?.catalogDismissed ?? false);
  const [hasNavigated, setHasNavigated] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const step = trail.at(-1);
  const topic = step && 'topic' in step ? explorationTopic(step.topic) : undefined;
  const company = step && 'company' in step ? explorationCompany(step.company) : undefined;
  const classification = classifiedSectors(symbol ?? '', profile);
  const originCompany = symbol ? explorationCompany(symbol) : undefined;
  const entrySector = classification.sectors[0] ?? (!symbol && topics[0] ? sectorForTopic(topics[0]) : undefined);
  const priorSector = [...trail].reverse().map(item => 'industry' in item ? sectorById(industryGroup(item.industry)!.parent) : 'sector' in item ? sectorById(item.sector) : 'topic' in item ? sectorForTopic(item.topic) : undefined).find(Boolean) ?? entrySector;
  const companySectors = step && 'company' in step ? sectorsForCompany(step.company) : [];
  const sector = step && 'sector' in step ? sectorById(step.sector) : topic ? sectorForTopic(topic.id) ?? priorSector : company ? companySectors.find(item => item.id === priorSector?.id) ?? companySectors[0] : entrySector;
  const choices = topic?.related ?? (!step && originCompany && symbol && !compact && !industryOnly ? companyExploration(symbol) : step && 'company' in step ? sector && sector.id !== 'semiconductors' ? sectorQuestions(sector.id) : companyExploration(step.company) : sector ? sectorQuestions(sector.id) : topics);
  const companies = company ? [] : sector ? topic && sectorForTopic(topic.id) && topic.companies.length ? topic.companies : sector.companies : topic?.companies ?? [];
  const sectorIntro = !!sector && !topic && !company;
  const isOverview = !!topic && !!sector && topic.id === sectorOverview(sector.id);
  // 이미 읽은 질문을 '다음'으로 다시 띄우지 않는다. 산업 첫 화면은 그 산업의 회사 목록 질문과 같은 내용이라 빼요.
  // 종목 상세의 산업 첫 화면은 그 산업의 회사 목록이라, 몇 단계 뒤에도 같은 질문을 다시 띄우지 않는다(2026-12-14 삼성바이오로직스 걷기).
  const readTopics = new Set([...trail.flatMap(item => 'topic' in item ? [item.topic] : []), ...(sectorIntro && sector ? [sectorOverview(sector.id)] : []), ...(!compact && entrySector ? [sectorOverview(entrySector.id)] : [])]);
  // 국내 종목을 읽는데 '미국 주가는 그대로인데…'(미국 주식 환율)를 띄우지 않고, 자동차처럼 다른 산업을 읽을 때는
  // 반도체·AI 질문을 '더 보기' 뒤로 보낸다(2026-12-13 현대자동차 걷기).
  const koreanStock = !!symbol && getStockIdentityKey(symbol).startsWith('KR:');
  // 기업 비교처럼 모든 산업 목록을 이어 둔 일반 질문에서, 읽던 산업과 연결되지 않은 산업(바이오 → 산업용 가스)은 '더 보기'에만 둔다.
  // 반도체·AI 질문도 같은 기준이다: 산업 자료의 connections에 반도체가 있는 산업에서만 버튼으로 띄운다(양자컴퓨팅·사이버보안·태양광은 '더 보기').
  const nearSectors = new Set<string>(sector ? [sector.id, ...(sector.parent ? [sector.parent] : []), ...sector.connections, ...SECTORS.filter(item => item.parent === sector.id).map(item => item.id)] : []);
  const otherSector = (id: ExplorationId) => !!sector && /^sector:[^:]+$/.test(id) && !nearSectors.has(id.slice('sector:'.length));
  const offSector = (id: ExplorationId) => !!sector && (otherSector(id) || (sector.id !== 'semiconductors' && !sector.connections.includes('semiconductors') && CHIP_TOPICS.has(id)));
  // 국내 종목을 읽을 때 미국 발표 기준의 환율·물가 안내는 다음 질문으로 띄우지 않는다(2026-12-14, 시장 설명 메뉴에서는 그대로 읽을 수 있다).
  const unread = choices.filter(next => !readTopics.has(next) && !(koreanStock && (next === 'currency' || next === 'inflation')));
  const nextChoices = [...unread.filter(next => !offSector(next)), ...unread.filter(offSector)];
  // 뒤로 미루기만 하면 남은 질문이 둘뿐일 때 다시 '함께' 자리에 온다(운영 현대차 실적 화면) — 다른 산업의 칩·AI 질문은 '더 보기'에만 둔다.
  const buttonChoices = nextChoices.filter(next => !offSector(next)).slice(0, 2);
  const restChoices = nextChoices.filter(next => !buttonChoices.includes(next));
  const title = topic?.title ?? (company ? `${company.name}${eunNeun(company.name)} 어떤 역할을 하나요?` : sectorIntro && !compact ? !step && originCompany && !industryOnly ? `${originCompany.name}${eunNeun(originCompany.name)} 어떤 회사인가요?` : `${sector.name} 분야에는 어떤 회사들이 있나요?` : '투자를 이해하는 기본 개념');
  const navigate = (next: Step[]) => {
    if (next.length > trail.length) usageEvent('explore_step');
    setTrail(next);
    setHasNavigated(true);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'nearest' });
    });
  };
  const fund=symbol?fundProfile(symbol):undefined;
  const isFundReader=!compact && !!symbol && (!!isFund || !!fund || isDetailEtp(profile));
  const emitReading=useEffectEvent((reading:ExplorationReadingState)=>onReadingChange?.(reading));
  useEffect(()=>{
    if(!isFundReader) emitReading({trail,expanded,catalogDismissed});
  },[trail,expanded,catalogDismissed,isFundReader]);
  if (isFundReader && symbol) return <FundExploration key={symbol} symbol={symbol} fund={fund} initialReading={initialReadingState?.fund} onNews={onNews}
    onReadingChange={fund=>onReadingChange?.({trail,expanded,catalogDismissed,fund})}
    onOpenStock={onOpenStock?(next,fund)=>onOpenStock(next,{trail,expanded,catalogDismissed,fund}):undefined}/>;
  if (!topics.length) return null;
  const openStock = onOpenStock ? (next: string) => onOpenStock(next, { trail, expanded, catalogDismissed }) : undefined;
  const catalog = industryGroup(step && 'industry' in step ? step.industry : !step && !catalogDismissed && classification.basis === 'catalog' ? profile?.classification?.industryId : undefined);
  if (!compact && catalog) return <CatalogIndustryExploration key={catalog.id} focusOnMount={hasNavigated} group={catalog} current={profile?.classification} context={context}
    selectedCompanySymbol={step && 'industry' in step ? step.industryCompany : undefined} onOpenStock={openStock}
    onCompany={company => navigate([...trail, { industry: catalog.id, industryCompany: company }])}
    onIndustry={industry => navigate([...trail, { industry }])}
    onTopic={topic => navigate([...trail, { topic }])} onSector={sector => navigate([...trail, { sector }])}
    onExit={() => { if (!step && onClose) { onClose(); return; } if (!step) setCatalogDismissed(true); navigate(trail.slice(0, -1)); }} />;
  const questionsBesideArtwork = sectorIntro && !compact;
  const nextQuestions = nextChoices.length > 0 && <div className={styles.nextReading}>
      <div className={styles.sectionHeading}><h4>{step ? '이 설명에서 한 걸음 더' : symbol && !compact ? '이 회사를 이해하는 다음 질문' : '먼저 이 질문부터'}</h4></div>
      <div className={styles.questions} aria-label="연결된 질문">{buttonChoices.map((next, index) => <button type="button" key={next} className={index===0?styles.primaryQuestion:undefined} aria-label={explorationTopic(next).title} onClick={() => navigate([...trail, { topic: next }])}>
        <span className={styles.questionNumber} aria-hidden="true">{index===0?'다음':'함께'}</span>
        <span className={styles.questionCopy}><strong>{explorationTopic(next).title}</strong>{explorationFollowupReason(topic?.id,next) && <small>{explorationFollowupReason(topic?.id,next)}</small>}</span><span aria-hidden="true"> →</span>
      </button>)}</div>
      {restChoices.length > 0 && <details key={topic?.id ?? title} className={styles.selection}><summary className={readingUI.disclosure}><span>연결된 질문 더 보기 · {restChoices.length}개<span className={styles.nextPreview}>{explorationTopic(restChoices[0]).title}</span></span></summary><div className={styles.sectorLinks}>{restChoices.map(next => <button type="button" key={next} onClick={() => navigate([...trail, { topic: next }])}>{explorationTopic(next).title} →</button>)}</div></details>}
  </div>;
  return <section className={`${styles.explore} ${symbol && !compact ? styles.stockReader : ""}`} aria-label={`${context} 이어서 알아보기`} data-context-exploration data-sector-id={sector?.id ?? 'unclassified'}>
    {compact && <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>이 소식의 배경 알아보기 <span aria-hidden="true">{expanded ? '−' : '+'}</span></button>}
    {expanded && <div id={id}>
      <p className={styles.eyebrow}>{symbol && !compact ? step ? "종목 이해 · 이어 읽기" : "종목 이해" : `${context} · 이어서 알아보기`}</p>
      {compact && <p className={styles.note}>제목과 관련된 배경 설명이에요. 기사 본문 요약이나 이번 주가 변동의 원인 분석은 아니에요.</p>}
      {!step && symbol && classification.basis !== 'reviewed' && <p className={styles.note}>{classification.basis === 'provider' || classification.basis === 'catalog' ? '제공된 기업 지표의 업종 분류로 연결했어요. 아래는 산업의 대표 기업이며 이 종목과의 직접 거래 관계를 뜻하지 않아요.' : profile?.classification?.status === 'etp' ? '펀드·상장지수상품으로 확인된 종목이에요. 개별 기업의 업종 대신 투자 대상과 구성 종목을 확인해야 해요.' : profile?.classification?.status === 'instrument' ? '우선주·채권·워런트·유닛 등 별도 조건을 가진 증권이에요. 발행사와 상품 조건을 확인한 뒤 산업을 연결해야 해요.' : profile?.classification?.status === 'conflict' ? '자료 제공처의 종목 구분이 서로 달라 산업 연결을 보류했어요.' : profile?.classification?.status === 'shell' ? '기업인수목적회사 등으로 분류된 종목이에요. 합병 대상과 실제 사업을 확인한 뒤 산업을 연결해야 해요.' : '이 종목의 산업 연결은 아직 확인하지 못했어요. 아래에서 관심 있는 산업을 직접 살펴볼 수 있어요.'}</p>}

      {step && <nav className={styles.history} aria-label="설명 탐색 경로">
        <button type="button" onClick={() => navigate(trail.slice(0, -1))}>← 이전 설명</button>
        <button type="button" onClick={() => navigate([])}>처음 질문</button>
        <span>{trail.length}번째 설명</span>
      </nav>}
      {sector && (step || !symbol || compact) && <p className={styles.note} data-business-sector>{sector.parent ? `${sectorById(sector.parent).name} → ` : ''}{sector.name}</p>}
      <div className={`${styles.hero} ${sectorIntro && !compact && sector && hasSectorIllustration(sector.id) ? styles.sectorHero : ''}`}>
        <div>
          <h3 ref={heading} tabIndex={-1}>{title}</h3>
          {!topic && !company && <p className={styles.summary}>{!step && originCompany && !industryOnly ? companyBusinessSummary(symbol!) : sector?.intro ?? '궁금한 주제부터 이어서 읽어보세요.'}</p>}
          {questionsBesideArtwork && nextQuestions}
        </div>
        {sectorIntro && !compact && hasSectorIllustration(sector.id) && <div className={styles.diagram}>
          <SectorIllustration sector={sector.id} />
        </div>}

      </div>
      {!step && originCompany && symbol && !compact && !industryOnly && companyStory(symbol) && <details className={styles.businessEntry}>
        <summary className={readingUI.disclosure}>어떻게 돈을 벌고, 누가 이 제품을 쓸까요?</summary>
        <CompanyBusinessExplanation symbol={symbol} />
      </details>}
      {!step && classification.sectors.length > 1 && <nav className={styles.sectorLinks} aria-label="이 기업의 산업"><span>사업별로 보기</span>{classification.sectors.map(item => <button type="button" key={item.id} onClick={() => navigate([...trail, { sector: item.id }])}>{item.name}</button>)}</nav>}
      {topic && <>
        {topic.summary && <p className={styles.summary}><FinancialText>{topic.summary}</FinancialText></p>}
        {!isOverview && <ol className={styles.steps}>{topic.steps.map(item => <li key={item.title}><strong>{item.title}</strong><p><FinancialText>{item.body}</FinancialText></p></li>)}</ol>}
        {topic.watch && <div className={styles.watch}><strong>다음에 확인할 것</strong><p><FinancialText>{topic.watch}</FinancialText></p></div>}
        <p className={styles.note}><FinancialText>{topic.condition}</FinancialText></p>
        <details className={styles.sources}><summary className={readingUI.disclosure}>설명의 근거 보기</summary>{(koreanStock && topic.sources.some(source => /sec\.gov|investor\.gov/.test(source.url)) ? KR_DISCLOSURE_SOURCES : topic.sources).map(source => <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer">{source.label} ↗<span className="sr-only"> (새 창)</span></a>)}</details>
      </>}
      {company && step && 'company' in step && <>
        <p className={styles.summary}>{companyBusinessSummary(step.company)}</p>
        <CompanyBusinessExplanation key={step.company} symbol={step.company} />
        <StockExplorationLink symbol={step.company} onNavigate={openStock}>{company.name} 시세·뉴스·분석 열기</StockExplorationLink>
        <p className={styles.note}>같은 창에서 종목을 살펴볼 수 있어요. 뒤로 가면 읽던 설명으로 돌아와요.</p>
      </>}
      {!questionsBesideArtwork && nextQuestions}
      {companies.length > 0 && <div className={styles.companies}>
        <div className={styles.sectionHeading}><h4>{sector ? `${sector.name} 분야의 회사` : '역할을 함께 살펴볼 기업'}</h4></div>
        <div className={styles.companyGrid}>{companies.filter(companySymbol => isOverview || !symbol || getStockIdentityKey(companySymbol) !== getStockIdentityKey(symbol)).map(companySymbol => {
          const info = explorationCompany(companySymbol)!;
          const role = explorationRole(companySymbol);
          return <button type="button" key={companySymbol} aria-label={info.name} onClick={() => navigate([...trail, { company: companySymbol }])}>
            {role && <span className={styles.role}>{role.role}{sector?.anchor === companySymbol ? ' · 대표 기업' : ''}</span>}
            <span className={styles.companyName}>{info.name}<span aria-hidden="true"> →</span></span>
            <span className={styles.ticker}>{companySymbol}</span>
            <span className={styles.companyDetail}>{role && 'detail' in role ? role.detail : info.business}</span>
            {symbol && getStockIdentityKey(symbol) === getStockIdentityKey(companySymbol) && <span className={styles.current}>지금 보고 있는 기업</span>}
          </button>;
        })}</div>
        <details className={styles.selection}><summary className={readingUI.disclosure}>어떤 기준으로 골랐나요?</summary><p className={styles.note}>공식 사업 자료에서 제품과 고객을 확인해 고른 기업이에요. 대표 기업은 산업을 이해하는 출발점이며 시가총액·점유율 1위라는 뜻은 아니에요. 표시 순서는 순위가 아니에요. 기업을 누르면 사업 설명과 출처를 볼 수 있어요.</p></details>
      </div>}
      <details className={styles.furtherReading}>
        <summary className={readingUI.disclosure}>다른 산업과 분류 살펴보기</summary>
      {sector && <nav className={styles.sectorLinks} aria-label="이어지는 산업"><span>이 산업은 어디로 이어질까요?</span>{sector.connections.map(next => <button type="button" key={next} onClick={() => navigate([...trail, { sector: next }])}>{sectorById(next).name} →</button>)}</nav>}
      <details className={styles.directory} data-sector-directory><summary className={readingUI.disclosure}>주요 산업 이야기 <span>{SECTORS.filter(item => !item.parent).length}개 산업 · {SECTORS.filter(item => item.parent).length}개 세부 분야</span></summary><div className={styles.directoryGrid}>{SECTORS.filter(item => !item.parent).map(group => <div key={group.id}><button type="button" onClick={() => navigate([...trail, { sector: group.id }])}>{group.name} →</button>{SECTORS.filter(item => item.parent === group.id).map(child => <button type="button" key={child.id} className={styles.subsector} onClick={() => navigate([...trail, { sector: child.id }])}>{child.name} →</button>)}</div>)}</div></details>
      {!compact && (!step || ('company' in step && getStockIdentityKey(step.company) === getStockIdentityKey(symbol ?? ''))) && profile?.classification?.industryId && <details className={styles.selection}><summary className={readingUI.disclosure}>원본 업종 분류와 사업 분야의 차이</summary><p className={styles.note}>자료 제공처의 업종은 ‘{industryGroup(profile.classification.industryId)?.name}’예요. 주비의 사업 분야는 확인된 제품·서비스를 기준으로 나눴으며, 회사의 모든 사업이나 매출 비중을 뜻하지 않아요.</p><button type="button" onClick={() => navigate([...trail, { industry: profile.classification!.industryId! }])}>원본 업종의 기업 보기 →</button></details>}
      {!compact && <IndustryDirectory onSelect={industry => navigate([...trail, { industry }])} onSector={sector => navigate([...trail, { sector }])} />}
      </details>
    </div>}
  </section>;
}
