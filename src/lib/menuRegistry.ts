import type { ComponentType } from 'react';
import { BarChart3, Sparkles, Newspaper, CalendarDays, Star, Bell, Compass, HelpCircle, ScanSearch, Info, BookOpen } from 'lucide-react';
import type { MainSection } from '@/store/portfolioStore';
import type { StockCategory } from '@/config/constants';

/**
 * 메뉴 SSOT — Header(NAV_ITEMS)·MobileNav(TABS)·FeatureDirectory(primary/관심종목/tools)가
 * 각각 하드코딩하던 메뉴 정의를 단일 소스로 통합. 3곳 표류(예: 이벤트 라벨 '이벤트 분석' vs '이벤트')를
 * 의도적 label/navLabel로 명시 분리해 SSOT화. '바로가기'(메뉴 즐겨찾기) 후보도 여기서 파생.
 *
 * 원칙(FeatureDirectory 주석 상속): 어느 화면에서든 동작하는 트리거만(섹션 전환·전역 이벤트·href·알림센터).
 *   화면 종속 트리거(chapter-shelf 등)는 데드 메뉴 방지 위해 등재하지 않는다.
 * §6: 핀 가능한 id는 PINNABLE_IDS 화이트리스트(메뉴 키)로만 제한 — 개별 종목 티커는 절대 핀 대상 아님(종목찜=watchlist).
 */

type IconType = ComponentType<{ size?: number | string; strokeWidth?: number }>;

export type MenuAction =
  | { kind: 'section'; section: MainSection; tab?: StockCategory }
  | { kind: 'event'; event: string }
  | { kind: 'href'; href: string }
  | { kind: 'alert-center' };

export interface MenuItem {
  id: string;
  label: string;        // 풀 라벨 (Header·디렉터리)
  navLabel?: string;    // 모바일 하단탭 짧은 라벨 (없으면 label) — 좁은 폭 대응(의도적)
  sub?: string;
  Icon: IconType;
  action: MenuAction;
  primaryNav: boolean;  // 최상위 4탭 여부 (Header/MobileNav 파생)
  pinnable: boolean;    // '바로가기' 핀 후보 (1급 4탭은 상시 노출이라 제외)
}

export const MENU_ITEMS: MenuItem[] = [
  { id: 'portfolio', label: '내 주식', sub: '자산·손익·챙길 일', Icon: BarChart3, action: { kind: 'section', section: 'portfolio' }, primaryNav: true, pinnable: false },
  { id: 'insights', label: '주비 리포트', sub: '시장 흐름·내 종목 설명', Icon: Sparkles, action: { kind: 'section', section: 'insights' }, primaryNav: true, pinnable: false },
  { id: 'events', label: '분석', sub: '종목 찾기·내 투자 점검·기록 돌아보기', Icon: ScanSearch, action: { kind: 'section', section: 'events' }, primaryNav: true, pinnable: false },
  { id: 'news', label: '내 종목 소식', navLabel: '소식', sub: '보유·관심 종목 뉴스', Icon: Newspaper, action: { kind: 'section', section: 'news' }, primaryNav: true, pinnable: false },
  // ── 화면 비종속 도착지/도구 — '바로가기' 핀 후보 ──
  { id: 'stock-dictionary', label: '내 주식사전', sub: '저장한 단어 뜻·내 메모·퀴즈', Icon: BookOpen, action: { kind: 'event', event: 'open-stock-dictionary' }, primaryNav: false, pinnable: true },
  { id: 'economic-calendar', label: '경제 일정', sub: '발표 일정·결과와 내 주식에 미치는 영향', Icon: CalendarDays, action: { kind: 'event', event: 'open-economic-calendar' }, primaryNav: false, pinnable: true },
  { id: 'briefing', label: '오늘의 브리핑', sub: '시장 흐름과 내 종목 변화 다시 보기', Icon: Newspaper, action: { kind: 'event', event: 'open-briefing' }, primaryNav: false, pinnable: true },
  { id: 'watchlist', label: '관심 종목', sub: '찜한 종목 모아보기', Icon: Star, action: { kind: 'section', section: 'portfolio', tab: 'watching' }, primaryNav: false, pinnable: true },
  { id: 'alerts', label: '알림 센터', sub: '주비가 챙긴 알림 모아보기', Icon: Bell, action: { kind: 'alert-center' }, primaryNav: false, pinnable: true },
  { id: 'about', label: '주비 서비스 소개', sub: '주비가 챙겨주는 것과 이용 방법', Icon: Info, action: { kind: 'href', href: '/about' }, primaryNav: false, pinnable: true },
  { id: 'tour', label: '둘러보기', sub: '주요 기능 가이드 투어', Icon: Compass, action: { kind: 'event', event: 'open-tour' }, primaryNav: false, pinnable: true },
  { id: 'help', label: '도움말', sub: '사용법·자주 묻는 질문', Icon: HelpCircle, action: { kind: 'href', href: '/help' }, primaryNav: false, pinnable: true },
];

export const PRIMARY_SECTIONS = MENU_ITEMS.filter(m => m.primaryNav);
export const PINNABLE_ITEMS = MENU_ITEMS.filter(m => m.pinnable);
export const PINNABLE_IDS = new Set(PINNABLE_ITEMS.map(m => m.id));
export const getMenuItem = (id: string): MenuItem | undefined => MENU_ITEMS.find(m => m.id === id);

/** 저장된 즐겨찾기 id 배열 → 유효(화이트리스트 통과)·등재순 정렬된 MenuItem[]. 미지 id는 조용히 drop. */
export function resolveFavorites(ids: string[]): MenuItem[] {
  const set = new Set(ids.filter(id => PINNABLE_IDS.has(id)));
  return PINNABLE_ITEMS.filter(m => set.has(m.id)); // 등재(고정)순 — 드래그-리오더 없음
}

export interface MenuActionContext {
  setCurrentSection: (s: MainSection) => void;
  setCurrentTab: (t: StockCategory) => void;
  onNavigate: () => void;
}

/**
 * After switching to a holdings tab (관심 종목), bring the tab row into view. With no stocks at all the
 * tab row is hidden (empty-state home), so open stock search instead — the menu item must do something
 * visible (2026-12-09 audit: it looked dead at 390px).
 */
function revealStockTabs() {
  const tabs = document.querySelector<HTMLElement>('.portfolio-category-tabs');
  if (!tabs || !tabs.checkVisibility()) {
    window.dispatchEvent(new CustomEvent('open-search'));
    return;
  }
  tabs.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'center',
  });
}

/** 화면 비종속 트리거만 실행 — 데드 메뉴 방지 원칙. */
export function runMenuAction(action: MenuAction, ctx: MenuActionContext): void {
  switch (action.kind) {
    case 'section':
      ctx.setCurrentSection(action.section);
      if (action.tab) ctx.setCurrentTab(action.tab);
      ctx.onNavigate();
      if (action.tab) requestAnimationFrame(revealStockTabs);
      break;
    case 'event':
      // Close the menu first so its focus trap hands focus back to the menu button; a dialog opened
      // afterwards (e.g. 경제 일정, 오늘의 브리핑) then returns focus there on Esc instead of the page top.
      ctx.onNavigate();
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(action.event)));
      break;
    case 'href':
      ctx.onNavigate();
      window.location.href = action.href;
      break;
    case 'alert-center':
      // PC: 상시 노출된 우측 사이드바로 스크롤, 모바일: 바텀시트
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        ctx.onNavigate();
        // 시트 cleanup이 잠근 body와 이전 스크롤을 복원한 뒤 목적지로 이동한다.
        requestAnimationFrame(() => {
          const target = document.getElementById('solb-alert-center');
          if (!target) return;
          target.focus({ preventScroll: true });
          target.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
            block: 'start',
          });
        });
      } else {
        window.dispatchEvent(new CustomEvent('open-mobile-alerts'));
        ctx.onNavigate();
      }
      break;
  }
}
