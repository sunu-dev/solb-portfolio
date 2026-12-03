/**
 * 시장별 가격 변화 목록(market movers) — 같은 거래일끼리만 비교하고, 그 거래일을 함께 알려준다.
 * 2026-12-02 재감사 M-11b: 휴장일·주말에도 목록이 '오늘'처럼 보였다(조회 시각만 표시).
 */

export interface MoverItem {
  symbol: string;
  krName: string;
  market: 'US' | 'KR';
  currentPrice: number | null;
  todayChange: number | null;
  todayChangePct: number | null;
  /** 가격이 속한 거래일(거래소 현지 날짜, YYYY-MM-DD). 공급자가 시각을 주지 않으면 null. */
  sessionDate: string | null;
}

export interface MarketMovers {
  gainers: MoverItem[];
  losers: MoverItem[];
  /** 목록 가격의 거래일. 휴장일·주말에는 직전 거래일이 된다. 확인하지 못하면 null. */
  sessionDate: string | null;
}

export interface MoversResp {
  ok: boolean;
  ranAt: string;
  cached: boolean;
  us: MarketMovers;
  kr: MarketMovers;
}

const EXCHANGE_ZONE = { US: 'America/New_York', KR: 'Asia/Seoul' } as const;

/** 거래 시각(초) → 거래소 현지 날짜. 이상한 값이면 null. */
export function sessionDateOf(seconds: unknown, market: 'US' | 'KR'): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: EXCHANGE_ZONE[market], year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(seconds * 1000));
}

/**
 * 같은 거래일의 가격만 비교한다. 거래정지 등으로 지난 거래일에 멈춘 종목이 섞이면
 * 오늘 목록처럼 보이므로 가장 최근 거래일의 종목만 남긴다. 휴장일에는 직전 거래일 목록이 되고, 그 날짜를 함께 보낸다.
 */
export function pickMovers(items: MoverItem[]): MarketMovers {
  const priced = items.filter(i =>
    i.todayChangePct !== null && i.currentPrice !== null
    && Math.abs(i.todayChangePct) < 50  // outlier 차단 (delisting 등)
  );
  const dates = priced.map(i => i.sessionDate).filter((d): d is string => d !== null);
  const sessionDate = dates.length ? dates.reduce((latest, d) => d > latest ? d : latest) : null;
  const valid = sessionDate ? priced.filter(i => i.sessionDate === sessionDate) : priced;
  const sorted = [...valid].sort((a, b) => (b.todayChangePct! - a.todayChangePct!));
  // 부호로 게이트한다 — 정렬 결과의 양 끝을 그대로 쓰면
  // 전 종목 상승일에 '가장 덜 오른 종목'이 하락 탭에 실린다(역도 성립).
  // 유효 종목이 10개 미만일 때 같은 종목이 양쪽에 동시 노출되던 것도 함께 막힌다.
  const up = sorted.filter(i => i.todayChangePct! > 0);
  const down = sorted.filter(i => i.todayChangePct! < 0);
  return {
    gainers: up.slice(0, 5),
    losers: down.slice(-5).reverse(),
    sessionDate,
  };
}
