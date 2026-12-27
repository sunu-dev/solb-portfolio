import { KR_HOLIDAY_YEARS, MARKET_HOLIDAYS, krSessionMinutes } from '@/config/marketHolidays';

const KST_OFFSET_MS = 9 * 3600000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const UNKNOWN_SCHEDULE = '거래 일정 확인 필요';

/** `target` 시각을 한국 날짜 기준으로 읽는다: 오늘 09:00 · 내일 09:00 · 12월 7일(월) 09:00. */
export function formatKstMoment(target: number, now: number): string {
  const day = (ms: number) => Math.floor((ms + KST_OFFSET_MS) / 86400000);
  const kst = new Date(target + KST_OFFSET_MS);
  const time = `${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}`;
  const ahead = day(target) - day(now);
  if (ahead === 0) return `오늘 ${time}`;
  if (ahead === 1) return `내일 ${time}`;
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일(${WEEKDAYS[kst.getUTCDay()]}) ${time}`;
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** 다음 KRX 정규장 개장 시각(ms). 주말·휴장일을 건너뛰고, 휴장일 자료가 없는 해에 닿으면 null. 새해 첫 거래일은 10:00이다. */
export function nextKrOpen(now: Date): number | null {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  for (let ahead = 0; ahead <= 14; ahead++) {
    const day = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + ahead));
    if (!KR_HOLIDAY_YEARS.has(day.getUTCFullYear())) return null;
    const date = day.toISOString().slice(0, 10);
    if ([0, 6].includes(day.getUTCDay()) || MARKET_HOLIDAYS.some(h => h.date === date && h.market !== 'US')) continue;
    const opens = day.getTime() + krSessionMinutes(date).open * 60000 - KST_OFFSET_MS;
    if (opens > now.getTime()) return opens;
  }
  return null;
}

/** 한국 날짜 기준으로 KRX가 하루 종일 쉬는 날(주말·국장 휴장일)인지. 휴장일 자료가 없는 해는 주말만 쉬는 날로 본다. */
export function isKrxClosedDay(now: Date): boolean {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  if ([0, 6].includes(kst.getUTCDay())) return true;
  const date = kst.toISOString().slice(0, 10);
  return MARKET_HOLIDAYS.some(h => h.date === date && h.market !== 'US');
}

/**
 * KRX 정규장 기준. NXT·시간외 거래 상태와 구분한다.
 * `text`는 지금 상태, `next`는 실제로 다음에 일어날 일(이미 지난 시각을 '다음 일정'으로 보여주지 않는다).
 */
export function getKrMarketLabel(now: Date) {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const date = kst.toISOString().slice(0, 10);
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const opens = nextKrOpen(now);
  const nextOpen = opens === null ? UNKNOWN_SCHEDULE : `${formatKstMoment(opens, now.getTime())} 정규장 시작`;
  const closed = (text: string) => ({ emoji: '⚪', text, accent: 'closed' as const, next: nextOpen });
  if (!KR_HOLIDAY_YEARS.has(kst.getUTCFullYear())) return { ...closed('국장 · 거래 일정 확인 필요'), next: UNKNOWN_SCHEDULE };
  const holiday = MARKET_HOLIDAYS.find(h => h.date === date && h.market !== 'US');
  if (holiday) return closed(`국장 휴장 · ${holiday.label}`);
  if ([0, 6].includes(kst.getUTCDay())) return closed('국장 휴장 · 주말');
  const session = krSessionMinutes(date);
  if (minutes < session.open) return { emoji: '🌅', text: `국장 개장 전 · ${hhmm(session.open)} 정규장`, accent: 'soon' as const, next: `오늘 ${hhmm(session.open)} 정규장 시작` };
  if (minutes >= session.close) {
    // 마감 뒤에는 지난 마감 시각 대신 다음 개장을 알려준다. 엿새 안이면 요일이 날짜보다 읽기 쉽다.
    if (opens === null) return closed('국장 마감 · 다음 거래 일정 확인 필요');
    const ahead = Math.floor((opens + KST_OFFSET_MS) / 86400000) - Math.floor((now.getTime() + KST_OFFSET_MS) / 86400000);
    const openDay = new Date(opens + KST_OFFSET_MS);
    const when = ahead === 1 ? '내일' : ahead <= 6 ? `${WEEKDAYS[openDay.getUTCDay()]}요일` : `${openDay.getUTCMonth() + 1}월 ${openDay.getUTCDate()}일`;
    return closed(`국장 마감 · ${when} ${hhmm(openDay.getUTCHours() * 60 + openDay.getUTCMinutes())} 개장`);
  }
  const remaining = session.close - minutes;
  const duration = remaining >= 60 ? `${Math.floor(remaining / 60)}시간${remaining % 60 ? ` ${remaining % 60}분` : ''}` : `${remaining}분`;
  return { emoji: '🟢', text: `국장 진행 중 · 정규장 마감까지 ${duration}`, accent: 'live' as const, next: `오늘 ${hhmm(session.close)} 정규장 마감` };
}
