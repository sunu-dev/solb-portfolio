'use client';

import { Bell, BookOpen, HelpCircle, LayoutGrid, Menu, Moon, Search, Settings, Sun } from 'lucide-react';
import JoobiLockup from '@/components/brand/JoobiLockup';
import { PRIMARY_SECTIONS } from '@/lib/menuRegistry';
import AccountAccessStatus from '@/components/auth/AccountAccessStatus';
import { NewYearCardPlace } from '@/components/newYear/HomeCard';
import HomeFooter from './HomeFooter';
import nav from './Navigation.module.css';
import frame from '@/app/AppFrame.module.css';
import appUI from '@/components/ui/AppUI.module.css';
import empty from '@/components/portfolio/PortfolioEmptyState.module.css';
import styles from './StartupShell.module.css';

/**
 * 첫 화면을 그리는 동안 보여 주는 홈의 뼈대 (2026-12-14).
 * 예전에는 서버가 보내는 첫 화면이 '화면을 불러오고 있어요' 로딩 화면이라 느린 휴대폰 망에서 5초 가까이 그 화면만 보였다
 * (지인이 '접속이 안 된다'고 함). 이제 비로그인 방문자는 서버 HTML에서 바로 홈의 머리·제목·검색창을 보고, 데이터 자리는 회색으로 비워 둔다.
 * 로그인 기록이 있는 브라우저는 layout의 첫 스크립트가 html[data-auth-hint="member"]를 붙여 기존 로딩 화면을 그대로 본다
 * (손님 화면이 잠깐 보였다가 내 종목 화면으로 바뀌는 깜빡임을 막는다). 버튼은 화면 준비가 끝나기 전에는 동작하지 않는다.
 */
export default function StartupShell({ slow = false, newYear = false }: { slow?: boolean; newYear?: boolean }) {
  return <>
    <div className={styles.guest} data-startup-shell aria-busy="true">
      <header className={`main-header ${nav.header}`}>
        <div className={nav.inner}>
          <span className={nav.home}><JoobiLockup variant="header" /></span>
          <nav className={nav.desktop} aria-label="주요 메뉴">
            {PRIMARY_SECTIONS.map((item, index) => <span key={item.label} className={nav.item} aria-current={index === 0 ? 'page' : undefined}>{item.label}</span>)}
            <span className={nav.item}><LayoutGrid size={15} aria-hidden="true" />전체</span>
          </nav>
          <div className={nav.actions} aria-hidden="true">
            <span className={nav.action}><BookOpen size={18} /></span>
            <span className={`${nav.action} ${nav.theme}`}><Moon size={18} className={styles.moon} /><Sun size={18} className={styles.sun} /></span>
            <span className={`${nav.action} ${nav.help}`}><HelpCircle size={18} /></span>
            <span className={`${nav.action} ${nav.notification}`}><Bell size={18} /></span>
            <span className={nav.searchWrap}><span className={nav.search}><Search size={18} /><span>종목 검색</span><kbd>/</kbd></span></span>
            <span className={`${nav.action} ${nav.guestSettings}`}><Settings size={18} /></span>
            <span className={nav.login}>로그인</span>
          </div>
        </div>
      </header>
      <div className={styles.strip}><div className={styles.stripInner}>
        <span className="skeleton-shimmer" /><span className="skeleton-shimmer" />
      </div></div>
      <div className={`flex flex-1 app-shell ${frame.frame}`}>
        <main className={`main-content ${frame.content}`}>
          <p className="sr-only" role="status">주비 화면을 불러오고 있어요.</p>
          <div className={styles.section}><section className={empty.empty} aria-hidden="true">
            <header className={empty.intro}><div><h1>내 투자</h1>
              <p className={empty.eyebrow}>시장의 변화가 내 종목에 어떻게 닿는지 쉬운 말로 챙겨드려요.</p></div></header>
            {newYear && <div className={empty.newYear}><NewYearCardPlace /></div>}
            {/* 홈과 같은 규칙(.empty button.search)을 받도록 button으로 그리되, 준비 전이라 초점·누름은 받지 않는다. */}
            <button type="button" tabIndex={-1} className={`${appUI.secondaryButton} ${empty.search}`}><Search size={20} strokeWidth={1.8} /><span>어떤 종목을 찾으세요?</span><span className={empty.searchHint}>회사명 · 종목 코드</span></button>
            {/* 홈의 '내 종목 시작하기' 카드와 '기업 둘러보기' 목록 자리. 넓은 화면에서는 홈처럼 좌우 두 칸으로 놓인다. */}
            <span className={`skeleton-shimmer ${styles.card}`} />
            <span className={`skeleton-shimmer ${styles.list}`} />
          </section></div>
        </main>
        <aside className={frame.sidebar} aria-hidden="true" />
      </div>
      <HomeFooter />
      <nav className={`mobile-bottom-nav ${nav.bottom}`} aria-hidden="true">
        {[...PRIMARY_SECTIONS.map(item => ({ label: item.navLabel ?? item.label, Icon: item.Icon })), { label: '더보기', Icon: Menu }].map((tab, index) =>
          <span key={tab.label} className={nav.bottomItem} aria-current={index === 0 ? 'page' : undefined}>
            <span className={nav.bottomIcon}><tab.Icon size={22} strokeWidth={index === 0 ? 2.1 : 1.7} /></span><span>{tab.label}</span>
          </span>)}
      </nav>
    </div>
    <div className={styles.member}><AccountAccessStatus phase="session" slow={slow} /></div>
  </>;
}
