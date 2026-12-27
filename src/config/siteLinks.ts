/** 공개 화면끼리 이어 주는 링크. 검색 엔진은 이 링크를 따라 화면을 찾는다. */
export interface SiteLink { label: string; href: string }

export const CALENDAR_LINKS: SiteLink[] = [
  { label: '올해 주식 일정', href: '/calendar' },
  { label: '미국 CPI 발표일', href: '/calendar/us-cpi' },
  { label: 'FOMC 일정', href: '/calendar/fomc' },
  { label: '미국 고용보고서 발표일', href: '/calendar/us-jobs' },
  { label: '미국 PCE 물가 발표일', href: '/calendar/us-pce' },
  { label: '한국은행 기준금리 결정일', href: '/calendar/bok' },
  { label: '한국 주식 휴장일', href: '/calendar/kr-holidays' },
  { label: '미국 주식 휴장일', href: '/calendar/us-holidays' },
  { label: '한국 주식 거래시간', href: '/calendar/kr-hours' },
  { label: '미국 주식 거래시간', href: '/calendar/us-hours' },
];

/** 사람들이 많이 찾는 용어만 뽑았다. 나머지는 용어 사전에서 이어진다. */
export const WORD_LINKS: SiteLink[] = [
  { label: '주식 용어 사전', href: '/words' },
  { label: '공매도 뜻', href: '/words/short-selling' },
  { label: '배당락일 뜻', href: '/words/ex-dividend' },
  { label: 'PER 뜻', href: '/words/per' },
  { label: '시가총액 뜻', href: '/words/market-cap' },
  { label: '유상증자 뜻', href: '/words/rights-offering' },
  { label: '사이드카 뜻', href: '/words/sidecar' },
  { label: '서킷브레이커 뜻', href: '/words/circuit-breaker' },
  { label: 'ETF 뜻', href: '/words/etf' },
  { label: '레버리지 뜻', href: '/words/leverage' },
];

export const CALCULATOR_LINKS: SiteLink[] = [
  { label: '주식 계산기', href: '/calculators' },
  { label: '물타기 계산기', href: '/calculators/average-price' },
  { label: '주식 수익률 계산기', href: '/calculators/return' },
];

/** 홈 맨 아래. 앱 화면이라 큰 갈래만 둔다. */
export const HOME_LINKS: SiteLink[] = [
  { label: '주비 서비스 소개', href: '/about' },
  { label: '올해 주식 일정', href: '/calendar' },
  { label: '주식 용어 사전', href: '/words' },
  { label: '주식 계산기', href: '/calculators' },
  { label: '2027 새해 첫 장', href: '/new-year' },
  { label: '이용 도움말', href: '/help' },
];

export const SITE_LINKS: { title: string; links: SiteLink[] }[] = [
  { title: '주식 일정', links: CALENDAR_LINKS },
  { title: '주식 용어', links: WORD_LINKS },
  { title: '주식 계산기', links: CALCULATOR_LINKS },
  { title: '주비', links: [
    { label: '주비 소개', href: '/about' },
    { label: '2027 새해 첫 장', href: '/new-year' },
    { label: '이용 도움말', href: '/help' },
    { label: '공지사항', href: '/notices' },
    { label: '이용약관', href: '/terms' },
    { label: '개인정보처리방침', href: '/privacy' },
  ] },
];
