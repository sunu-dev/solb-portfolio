import type { StockItem } from '@/config/constants';

/**
 * 게스트(비로그인) 체험용 샘플 보유 — '보유 거울'을 populated 상태로 보여주기 위한 데모 데이터.
 *
 * 격리(전략회의 decision #4): demo:true 마킹 → ① partialize에서 strip돼 localStorage 미persist(세션 한정)
 *   ② savePortfolioToDB의 stripDemoStocks로 서버 미동기화 ③ 로그인 시 clearGuestDemo로 제거(계정 미이전).
 * §6: 샘플 '보유'는 UI 시연(추천 아님). '체험 모드 · 샘플 데이터' 라벨로 명시.
 */
// 미국 샘플에는 매수 환율(purchaseRate)을 넣는다. 비워 두면 홈은 원화 손익을 보류하는데 예시가
// 그 상태로 시작하면 체험의 핵심 숫자가 비어 보인다. 환율은 각 매수가 무렵의 대략적인 수준(가상 예시).
export const GUEST_DEMO_STOCKS: StockItem[] = [
  { symbol: '005930.KS', avgCost: 71000, shares: 10, targetReturn: 0, demo: true },
  { symbol: 'AAPL',      avgCost: 178,   shares: 5,  targetReturn: 0, purchaseRate: 1360, demo: true },
  { symbol: 'SPY',       avgCost: 480,   shares: 3,  targetReturn: 0, purchaseRate: 1330, demo: true },
];

/** 빈 포트폴리오의 '예시 포트폴리오 체험' 버튼 — 투자 중 샘플(demo:true는 추가하는 쪽에서 붙인다). */
export const SAMPLE_PORTFOLIO_STOCKS: Omit<StockItem, 'demo'>[] = [
  { symbol: 'NVDA', avgCost: 95,  shares: 10, targetReturn: 30, purchaseRate: 1330 },
  { symbol: 'AAPL', avgCost: 175, shares: 5,  targetReturn: 15, purchaseRate: 1360 },
  { symbol: 'MSFT', avgCost: 380, shares: 3,  targetReturn: 20, purchaseRate: 1310 },
];
