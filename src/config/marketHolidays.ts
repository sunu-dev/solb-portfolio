/**
 * 2026–2027 한국(KRX) + 미국(NYSE) 휴장일. 날짜 형식은 'YYYY-MM-DD'.
 *
 * 한국: 관공서 공휴일·대체공휴일·노동절과 연말(12/31, 주말이면 직전 거래일) 휴장.
 * 2027은 우주항공청 「2027년 월력요항」(2026-06-29 발표, 정책브리핑 newsId 156768474)과
 * 한국천문연구원 달력자료로 확인했고, 한국거래소 2027 휴장일 목록(open.krx.co.kr, 2026-12-27 확인)의 평일 16일과 모두 같다.
 * 임시공휴일·선거일은 정부 지정 때 추가한다.
 * 미국 2027은 usTradingCalendar.ts의 NYSE 공식 목록과 같아야 한다(테스트로 확인).
 */

export interface MarketHoliday {
  date: string;   // 'YYYY-MM-DD'
  label: string;
  market: 'KR' | 'US' | 'BOTH';
}

export const MARKET_HOLIDAYS: MarketHoliday[] = [
  // === 미국 (NYSE) ===
  { date: '2026-01-01', label: '신정', market: 'US' },
  { date: '2026-01-19', label: 'MLK Day', market: 'US' },
  { date: '2026-02-16', label: 'Presidents Day', market: 'US' },
  { date: '2026-04-03', label: 'Good Friday', market: 'US' },
  { date: '2026-05-25', label: 'Memorial Day', market: 'US' },
  { date: '2026-06-19', label: 'Juneteenth', market: 'US' },
  { date: '2026-07-03', label: '독립기념일', market: 'US' },
  { date: '2026-09-07', label: 'Labor Day', market: 'US' },
  { date: '2026-11-26', label: 'Thanksgiving', market: 'US' },
  { date: '2026-12-25', label: '크리스마스', market: 'BOTH' },

  // === 한국 (KRX) ===
  { date: '2026-01-01', label: '신정', market: 'KR' },
  // 우주항공청 2026 월력요항: 설 연휴 2/16~18, 대체공휴일 3/2·10/5.
  { date: '2026-02-16', label: '설날 연휴', market: 'KR' },
  { date: '2026-02-17', label: '설날', market: 'KR' },
  { date: '2026-02-18', label: '설날 연휴', market: 'KR' },
  { date: '2026-03-01', label: '삼일절', market: 'KR' },
  { date: '2026-03-02', label: '삼일절 대체', market: 'KR' },
  { date: '2026-05-01', label: '근로자의 날', market: 'KR' },
  { date: '2026-05-05', label: '어린이날', market: 'KR' },
  { date: '2026-05-25', label: '부처님오신날', market: 'KR' },
  { date: '2026-06-06', label: '현충일', market: 'KR' },
  { date: '2026-06-03', label: '지방선거', market: 'KR' },
  { date: '2026-07-17', label: '제헌절', market: 'KR' },
  { date: '2026-08-17', label: '광복절 대체', market: 'KR' },
  { date: '2026-09-24', label: '추석 연휴', market: 'KR' },
  { date: '2026-09-25', label: '추석', market: 'KR' },
  { date: '2026-09-26', label: '추석 연휴', market: 'KR' },
  { date: '2026-10-03', label: '개천절', market: 'KR' },
  { date: '2026-10-05', label: '개천절 대체', market: 'KR' },
  { date: '2026-10-09', label: '한글날', market: 'KR' },
  { date: '2026-12-31', label: '연말 휴장', market: 'KR' },

  // === 2027 미국 (NYSE) — 2028-01-01이 토요일이라 2027-12-31 대체 휴장은 없다 ===
  { date: '2027-01-01', label: '신정', market: 'US' },
  { date: '2027-01-18', label: 'MLK Day', market: 'US' },
  { date: '2027-02-15', label: 'Presidents Day', market: 'US' },
  { date: '2027-03-26', label: 'Good Friday', market: 'US' },
  { date: '2027-05-31', label: 'Memorial Day', market: 'US' },
  { date: '2027-06-18', label: 'Juneteenth 대체', market: 'US' },
  { date: '2027-07-05', label: '독립기념일 대체', market: 'US' },
  { date: '2027-09-06', label: 'Labor Day', market: 'US' },
  { date: '2027-11-25', label: 'Thanksgiving', market: 'US' },
  { date: '2027-12-24', label: '크리스마스 대체', market: 'US' },

  // === 2027 한국 (KRX) — 월력요항: 설날 2/7(일)·연휴 2/6~8, 대체공휴일 2/9·5/3·7/19·8/16·10/4·10/11·12/27 ===
  { date: '2027-01-01', label: '신정', market: 'KR' },
  { date: '2027-02-06', label: '설날 연휴', market: 'KR' },
  { date: '2027-02-07', label: '설날', market: 'KR' },
  { date: '2027-02-08', label: '설날 연휴', market: 'KR' },
  { date: '2027-02-09', label: '설날 대체', market: 'KR' },
  { date: '2027-03-01', label: '삼일절', market: 'KR' },
  { date: '2027-05-01', label: '노동절', market: 'KR' },
  { date: '2027-05-03', label: '노동절 대체', market: 'KR' },
  { date: '2027-05-05', label: '어린이날', market: 'KR' },
  { date: '2027-05-13', label: '부처님오신날', market: 'KR' },
  { date: '2027-06-06', label: '현충일', market: 'KR' },
  { date: '2027-07-17', label: '제헌절', market: 'KR' },
  { date: '2027-07-19', label: '제헌절 대체', market: 'KR' },
  { date: '2027-08-15', label: '광복절', market: 'KR' },
  { date: '2027-08-16', label: '광복절 대체', market: 'KR' },
  { date: '2027-09-14', label: '추석 연휴', market: 'KR' },
  { date: '2027-09-15', label: '추석', market: 'KR' },
  { date: '2027-09-16', label: '추석 연휴', market: 'KR' },
  { date: '2027-10-03', label: '개천절', market: 'KR' },
  { date: '2027-10-04', label: '개천절 대체', market: 'KR' },
  { date: '2027-10-09', label: '한글날', market: 'KR' },
  { date: '2027-10-11', label: '한글날 대체', market: 'KR' },
  { date: '2027-12-25', label: '크리스마스', market: 'KR' },
  { date: '2027-12-27', label: '크리스마스 대체', market: 'KR' },
  { date: '2027-12-31', label: '연말 휴장', market: 'KR' },
];

/** 한국 휴장일을 확인해 넣은 해. 여기에 없는 해는 국장 상태를 단정하지 않는다. */
export const KR_HOLIDAY_YEARS: ReadonlySet<number> = new Set([2026, 2027]);

/**
 * 한국 정규장이 평소(09:00~15:30)와 다른 시각에 열리는 날. 분 단위(한국 시간).
 * 새해 첫 거래일은 한 시간 늦게 열고 마감은 같다(한국거래소 2026-12-17 안내: 2027-01-04 10:00 개장).
 * 수능일은 보통 10:00~16:30인데 거래소가 11월에 따로 알리므로, 알린 뒤에 넣는다.
 */
export const KR_SPECIAL_HOURS: Readonly<Record<string, { open: number; close: number; reason: string }>> = {
  '2027-01-04': { open: 600, close: 930, reason: '새해 첫 거래일' },
};
/** 그날 한국 정규장의 시작·마감(분). 휴장일인지는 따로 본다. */
export const krSessionMinutes = (date: string) => KR_SPECIAL_HOURS[date] ?? { open: 540, close: 930 };

/**
 * 오늘 또는 이후 N일 내 휴장일 반환
 */
export function getUpcomingHolidays(days = 7): MarketHoliday[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setDate(end.getDate() + days);

  return MARKET_HOLIDAYS.filter(h => {
    const d = new Date(h.date);
    return d >= today && d <= end;
  });
}

/**
 * 오늘이 특정 시장 휴장일인지 확인
 */
export function isTodayHoliday(market: 'KR' | 'US', now: Date = new Date()): MarketHoliday | null {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: market === 'KR' ? 'Asia/Seoul' : 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const value = (key: string) => parts.find(p => p.type === key)!.value;
  const today = `${value('year')}-${value('month')}-${value('day')}`;
  return MARKET_HOLIDAYS.find(h =>
    h.date === today && (h.market === market || h.market === 'BOTH')
  ) || null;
}

/**
 * 특정 시장의 향후 N일 내 휴장일 (오늘 포함). market 필터 + 정렬 + D-N 정보 포함.
 *
 * MarketPopover 내부 "휴장 일정" 섹션 전용. 당일 + 다가오는 휴장 한 번에 반환.
 * (정책: 9인 패널 회의 결과 — popover에 D-30 시야)
 */
export interface UpcomingHolidayForMarket extends MarketHoliday {
  /** D-N (오늘=0, 내일=1, …) — 캘린더일 기준 */
  daysAhead: number;
  /** 당일 휴장 여부 (강조 표시용) */
  isToday: boolean;
  /** 요일 한 글자 ('월'~'일') */
  weekdayKr: string;
}

const WEEKDAY_KR = ['일', '월', '화', '수', '목', '금', '토'];

export function getUpcomingHolidaysForMarket(
  market: 'KR' | 'US',
  days = 30,
): UpcomingHolidayForMarket[] {
  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);
  const todayMs = todayDate.getTime();
  const endMs = todayMs + days * 86400_000;

  return MARKET_HOLIDAYS
    .filter(h => h.market === market || h.market === 'BOTH')
    .map(h => {
      const d = new Date(h.date);
      d.setHours(0, 0, 0, 0);
      const diffMs = d.getTime() - todayMs;
      return {
        ...h,
        daysAhead: Math.round(diffMs / 86400_000),
        isToday: d.getTime() === todayMs,
        weekdayKr: WEEKDAY_KR[d.getDay()],
      };
    })
    .filter(h => {
      const t = new Date(h.date).setHours(0, 0, 0, 0);
      // 주말(토·일)과 겹치는 공휴일은 시장이 이미 휴장이라 '다음 휴장'으로 표시하지 않는다.
      // (예: 2026 현충일 06-06은 토요일 → 거래일 휴장 아님. 대체공휴일이 생기는 명절·광복절 등은
      //  별도 '대체' 항목으로 평일 날짜가 이미 데이터에 들어 있어 그쪽이 표시됨.)
      const isWeekend = h.weekdayKr === '토' || h.weekdayKr === '일';
      return t >= todayMs && t <= endMs && !isWeekend;
    })
    // A date listed for both markets and again for one market must show once.
    .filter((h, index, list) => list.findIndex(other => other.date === h.date) === index)
    .sort((a, b) => a.daysAhead - b.daysAhead);
}
