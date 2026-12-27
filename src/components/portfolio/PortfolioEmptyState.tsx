'use client';

import Image from 'next/image';
import { ArrowRight, ChevronRight, Search } from 'lucide-react';
import CompanyMark from '../common/CompanyMark';
import LineArtDarkFilter from '../common/LineArtDarkFilter';
import NewYearHomeCard from '../newYear/HomeCard';
import { useNow } from '@/hooks/useNow';
import appUI from '../ui/AppUI.module.css';
import styles from './PortfolioEmptyState.module.css';

type Props = {
  title: string;
  // A short business line per company; looking it up from the exploration library pulled ~120KB into the home page (2026-12-09).
  suggestions: readonly { symbol: string; label: string; description: string }[];
  onSearch: () => void;
  /** 보유 종목 등록. 찾은 종목을 '투자 중'으로 열어 매수가·수량부터 묻는다. */
  onRegister: () => void;
  onStock: (symbol: string) => void;
  onSample: () => void;
  onReport?: () => void;
  /** Opens the morning briefing again; shown inside the report card so the home has one entry. */
  onBriefing?: () => void;
  onImport?: () => void;
};
export default function PortfolioEmptyState({ title, suggestions, onSearch, onRegister, onStock, onSample, onReport, onBriefing, onImport }: Props) {
  const now = useNow();
  return <section className={styles.empty} aria-label="내 투자 시작하기">
    <header className={styles.intro}>
      <div><h1>{onReport ? '내 투자' : title}</h1>
        {/* 첫 화면에서 주비가 무엇을 해주는지 말한다(2026-12-02 초보자 점검: '종목 모아보기'로만 보였다). */}
        <p className={styles.eyebrow}>{onReport ? '시장의 변화가 내 종목에 어떻게 닿는지 쉬운 말로 챙겨드려요.' : '관심 있는 회사와 보유 종목을 모아보세요.'}</p>
      </div>
    </header>
    <div className={styles.newYear}><NewYearHomeCard now={now} /></div>
    {/* 시장 상태는 위쪽 지수 띠가 이미 보여 주어 제목 아래 상태 문구는 뺐다(2026-12-11 홈 한 초점). */}
    <button type="button" className={`${appUI.secondaryButton} ${styles.search}`} onClick={onSearch}><Search size={20} strokeWidth={1.8} aria-hidden="true" /><span>어떤 종목을 찾으세요?</span><span className={styles.searchHint}>회사명 · 종목 코드</span></button>
    <aside className={styles.start} aria-label="내 투자 화면 시작하기">
      <span className={styles.startLabel}>내 종목 시작하기</span>
      <h2>{onReport ? <>보유한 종목부터{/* keep-br: tagline */}<br />한곳에 모아보세요</> : title}</h2>
      <p>{onImport
        ? '토스·키움 같은 증권앱의 보유 종목 화면을 캡처해 올리면 종목과 수량을 한 번에 읽어요. 직접 등록해도 괜찮아요.'
        : '증권사가 달라도 한곳에서 챙겨드려요.'}</p>
      <div className={styles.startBottom}>
        {/* 캡처 가져오기가 켜져 있으면 그게 첫 입구다(2026-12-02). 직접 입력보다 시작이 빠르다. */}
        <div className={styles.startActions}>
          {onImport ? <>
            <button type="button" className={appUI.accentButton} onClick={onImport}>캡처 한 장으로 가져오기 <ArrowRight size={16} aria-hidden="true" /></button>
            <button type="button" className={appUI.textButton} onClick={onRegister}>직접 등록하기</button>
          </> : <button type="button" className={appUI.accentButton} onClick={onRegister}>내 종목 등록하기 <ArrowRight size={16} aria-hidden="true" /></button>}
          {/* 예시 체험 입구는 여기 하나다. 위쪽 '샘플로 주비 둘러보기' 배너는 빈 홈에서 숨긴다(2026-12-11). */}
          <button type="button" className={`${appUI.textButton} ${styles.sample}`} onClick={onSample}>예시로 먼저 둘러보기</button>
        </div>
        <Image className={styles.startArtwork} src="/illustrations/home/portfolio-handdrawn-v2.png" alt="" width={1536} height={1024} sizes="(max-width:700px) 140px, 180px" loading="eager" />
      </div>
    </aside>
    <div className={styles.explore}>
      <div className={styles.sectionTitle}><h2>기업 둘러보기</h2></div>
      <ul>{suggestions.map(stock => <li key={stock.symbol}><button type="button" onClick={() => onStock(stock.symbol)}>
        <CompanyMark symbol={stock.symbol} />
        <span className={styles.company}>{stock.label}<small>{stock.description}</small></span>
        <span className={styles.symbol}>{stock.symbol.replace('.KS', '')}</span>
        {/* Visible text first, then the action (WCAG 2.5.3 label in name). */}
        <span className="sr-only"> 살펴보기</span>
        <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
      </button></li>)}</ul>
    </div>
    {onReport && <div className={styles.report}>
      <button type="button" className={styles.reportMain} onClick={onReport}><span><small>주비 리포트 · 시장 흐름과 기업 소식</small><strong>오늘 시장은 어떤가요?</strong></span><span className={styles.reportArrow}><ArrowRight size={20} aria-hidden="true" /></span></button>
      {onBriefing && <button type="button" className={styles.reportBriefing} onClick={onBriefing}>오늘의 브리핑 다시 보기</button>}
    </div>}
    <LineArtDarkFilter id="empty-start-lineart" />
  </section>;
}
