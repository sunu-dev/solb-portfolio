import { describe, expect, it } from 'vitest';
import { heatmapColor, heatmapLabel } from '@/components/portfolio/PortfolioHeatmap';
import { getKrMarketLabel, nextKrOpen } from '@/utils/krMarketLabel';
import { getMarketStatus, usNextEvent, usSessionRows } from '@/utils/marketStatus';
import { marketCloseUntil } from '@/utils/alertSnooze';
import { pickMovers, sessionDateOf, type MoverItem } from '@/lib/marketMovers';
import { sessionDayLabel } from '@/components/portfolio/MarketMovers';

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

describe('포트폴리오 맵 색과 이름', () => {
  it('상승은 빨강, 하락은 파랑으로 앱의 다른 화면과 같다', () => {
    for (const value of [0.6, 2.4, 5]) { const [r, , b] = rgb(heatmapColor(value, 'today')); expect(r).toBeGreaterThan(b); }
    for (const value of [-0.6, -2.4, -5]) { const [r, , b] = rgb(heatmapColor(value, 'today')); expect(b).toBeGreaterThan(r); }
    expect(heatmapColor(0, 'today')).toBe('#414554');
    expect(heatmapColor(35, 'pnl')).toBe('#c52b40');
    expect(heatmapColor(-35, 'pnl')).toBe('#2266c5');
  });
  it('해외 종목도 다른 화면처럼 한국어 이름을 쓰고, 칸이 좁을 때만 티커로 줄인다', () => {
    const wide = heatmapLabel({ symbol: 'AAPL', label: '애플', w: 160, h: 120, pnl: 3, today: 1 }, 'today');
    expect(wide.name).toBe('애플');
    const narrow = heatmapLabel({ symbol: 'SPY', label: 'SPDR S&P 500 ETF 트러스트', w: 46, h: 40, pnl: 3, today: 1 }, 'today');
    expect(narrow.name).toBe('SPY');
    const korean = heatmapLabel({ symbol: '005930.KS', label: '삼성전자', w: 40, h: 40, pnl: 3, today: 1 }, 'today');
    expect(korean.name.startsWith('삼성')).toBe(true);
  });
});

describe('국내장 다음 일정은 실제로 다음에 일어날 일', () => {
  it('마감 뒤에는 지난 마감 시각 대신 다음 개장을 말한다', () => {
    const label = getKrMarketLabel(new Date('2026-12-02T20:15:00+09:00'));
    expect(label.text).toBe('국장 마감 · 내일 09:00 개장');
    expect(label.next).toBe('내일 09:00 정규장 시작');
    expect(getMarketStatus(new Date('2026-12-02T20:15:00+09:00')).kr.nextEvent).toBe('내일 09:00 정규장 시작');
  });
  it('주말·성탄절·연말 휴장을 건너뛴다', () => {
    expect(getKrMarketLabel(new Date('2026-12-04T16:00:00+09:00')).text).toBe('국장 마감 · 월요일 09:00 개장');
    expect(getKrMarketLabel(new Date('2026-12-24T16:00:00+09:00')).text).toBe('국장 마감 · 월요일 09:00 개장');
    // 새해 첫 거래일은 10시에 연다(한국거래소 2026-12 공지).
    expect(new Date(nextKrOpen(new Date('2026-12-30T16:00:00+09:00'))!).toISOString()).toBe('2027-01-04T01:00:00.000Z');
    expect(getKrMarketLabel(new Date('2026-12-25T10:00:00+09:00')).next).toBe('12월 28일(월) 09:00 정규장 시작');
  });
  it('장중·개장 전은 오늘 일정을 말한다', () => {
    expect(getKrMarketLabel(new Date('2026-12-02T10:00:00+09:00')).next).toBe('오늘 15:30 정규장 마감');
    expect(getKrMarketLabel(new Date('2026-12-02T08:00:00+09:00')).next).toBe('오늘 09:00 정규장 시작');
  });
});

describe('미장 시간은 한국 시간을 먼저', () => {
  it('겨울(서머타임 아님)에는 정규장이 한국 시간 23:30부터 다음 날 06:00까지', () => {
    const { rows } = usSessionRows(new Date('2026-12-02T12:00:00Z'));
    expect(rows.find(row => row.label === '정규장')).toMatchObject({ time: '23:30 – 다음 날 06:00', note: expect.stringContaining('현지 09:30 – 16:00') });
  });
  it('여름(서머타임)에는 한 시간 빠르다', () => {
    expect(usSessionRows(new Date('2026-07-15T12:00:00Z')).rows.find(row => row.label === '정규장')?.time).toBe('22:30 – 다음 날 05:00');
  });
  it('조기 종료일은 실제 마감 시각을 한국 시간으로 알려준다', () => {
    // 2026-12-24 11:00 ET = 12/25 01:00 KST, 마감 13:00 ET = 12/25 03:00 KST
    expect(usNextEvent(new Date('2026-12-24T16:00:00Z'))).toBe('오늘 03:00 정규장 마감 (조기 종료) · 한국 시간');
    expect(usSessionRows(new Date('2026-12-23T23:00:00Z')).earlyClose).toContain('현지 13:00');
    expect(usSessionRows(new Date('2026-12-02T12:00:00Z')).earlyClose).toBeNull();
  });
});

describe("알림 '장 마감까지' 숨기기", () => {
  it('조기 종료일에는 13:00 ET에 끝난다 (예전 16:00)', () => {
    expect(new Date(marketCloseUntil(new Date('2026-12-24T16:00:00Z'))).toISOString()).toBe('2026-12-24T18:00:00.000Z');
  });
  it('마감 뒤·휴장일에는 다음 거래일 마감까지', () => {
    // 12/24 오후 → 12/25 휴장, 주말 → 12/28(월) 16:00 ET
    expect(new Date(marketCloseUntil(new Date('2026-12-24T19:00:00Z'))).toISOString()).toBe('2026-12-28T21:00:00.000Z');
    // 2027-01-15(금) 마감 뒤 → 1/18 마틴 루서 킹 기념일 → 1/19(화)
    expect(new Date(marketCloseUntil(new Date('2027-01-15T22:00:00Z'))).toISOString()).toBe('2027-01-19T21:00:00.000Z');
  });
  it('평일 장중에는 그날 16:00 ET', () => {
    expect(new Date(marketCloseUntil(new Date('2026-12-02T16:00:00Z'))).toISOString()).toBe('2026-12-02T21:00:00.000Z');
  });
});

describe('시장별 가격 변화 목록의 거래일', () => {
  const item = (symbol: string, pct: number, sessionDate: string | null): MoverItem => ({
    symbol, krName: symbol, market: 'KR', currentPrice: 100, todayChange: pct, todayChangePct: pct, sessionDate,
  });
  it('가장 최근 거래일의 종목만 비교하고 그 날짜를 함께 보낸다', () => {
    const result = pickMovers([item('A', 5, '2026-12-24'), item('B', 9, '2026-12-23'), item('C', -3, '2026-12-24')]);
    expect(result.sessionDate).toBe('2026-12-24');
    expect(result.gainers.map(i => i.symbol)).toEqual(['A']);
    expect(result.losers.map(i => i.symbol)).toEqual(['C']);
  });
  it('공급자가 시각을 주지 않으면 날짜를 지어내지 않는다', () => {
    expect(pickMovers([item('A', 5, null)]).sessionDate).toBeNull();
    expect(sessionDateOf(undefined, 'US')).toBeNull();
  });
  it('거래 시각을 거래소 현지 날짜로 읽는다', () => {
    // 2026-12-01 16:00 ET = 2026-12-02 06:00 KST → 미국 기준 12월 1일
    expect(sessionDateOf(Date.parse('2026-12-01T21:00:00Z') / 1000, 'US')).toBe('2026-12-01');
    expect(sessionDateOf(Date.parse('2026-12-02T06:30:00Z') / 1000, 'KR')).toBe('2026-12-02');
    expect(sessionDayLabel('2026-12-01')).toBe('12월 1일(화)');
    expect(sessionDayLabel('bad')).toBeNull();
  });
});

describe('Nasdaq 23-hour trading (2026-12-07)', () => {
  it('adds the daytime session to the US table from the first overnight session, in Korean time', async () => {
    const { usSessionRows } = await import('@/utils/marketStatus');
    expect(usSessionRows(new Date('2026-12-07T01:59:00Z')).rows.map(row => row.label)).not.toContain('주간거래');
    const after = usSessionRows(new Date('2026-12-07T05:00:00Z')).rows;
    expect(after[0]).toMatchObject({ label: '주간거래', time: '10:00 – 18:00', note: expect.stringContaining('11:00부터 나스닥 등 정규거래소') });
    expect(after.map(row => row.label)).toEqual(['주간거래', '프리마켓', '정규장', '애프터마켓']);
    expect(usSessionRows(new Date('2027-07-15T05:00:00Z')).rows[0]).toMatchObject({ time: '09:00 – 17:00', note: expect.stringContaining('10:00부터') });
  });

  it('shows a two-week notice, after any clock-change notice', async () => {
    const { getUsMarketNotice, getUsOvernightNotice } = await import('@/utils/usClockChange');
    expect(getUsOvernightNotice(new Date('2026-12-07T01:00:00Z'))).toBeNull();
    const notice = getUsMarketNotice(new Date('2026-12-07T05:00:00Z'))!;
    expect(notice).toMatchObject({ id: 'us-overnight-2026-12', title: '미국 정규거래소가 주간거래 시간에도 열려요' });
    expect(notice.message).toContain('대체거래소에서만');
    expect(notice.message).toContain('오전 11시부터 나스닥 등 정규거래소');
    expect(notice.explanation).toContain('예를 들어');
    expect(notice.sources?.[0].href).toBe('https://www.nasdaq.com/23-5-trading');
    expect(getUsOvernightNotice(new Date('2026-12-21T03:00:00Z'))).toBeNull();
  });
});
