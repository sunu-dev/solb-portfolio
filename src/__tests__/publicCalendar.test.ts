import { describe, expect, it } from 'vitest';
import { KRX_SESSIONS, NXT_SESSIONS, krSessionTime, krxPopoverRows } from '@/config/krTradingHours';
import { US_SESSIONS, US_SHIFT, usSessionTime } from '@/config/usTradingHours';
import { countdown, nextIndex } from '@/lib/nextOccurrence';
import { calendarYear, closures, longBreaks, missedUsSession, usDaylightSaving, usEarlyCloses, yearOverYear } from '@/lib/publicCalendar';
import { closureRows, krClosurePage, usClosurePage, usSeason } from '@/lib/publicClosures';
import { trendGeometry } from '@/lib/trendGeometry';
import { kstDate, longDay, spokenClock, spokenMinutes } from '@/utils/kstDate';

const kst = (text: string) => Date.parse(`${text}+09:00`);
const DEC_27 = kst('2026-12-27T18:00:00');

describe('날짜와 시각 표기', () => {
  it('서버 시간대와 상관없이 한국 날짜로 적는다', () => {
    const late = kstDate('2026-12-31T15:30:00Z');
    expect(late.key).toBe('2027-01-01');
    expect(longDay(late)).toBe('1월 1일 금요일');
    expect(spokenClock(late)).toBe('새벽 12시 30분');
  });

  it('하루를 넘거나 앞선 분도 그날 시계로 읽는다', () => {
    expect([spokenMinutes(540), spokenMinutes(930), spokenMinutes(1410), spokenMinutes(1800), spokenMinutes(-240)])
      .toEqual(['오전 9시', '오후 3시 30분', '밤 11시 30분', '오전 6시', '저녁 8시']);
  });
});

describe('다음 일정 고르기', () => {
  const items = [{ at: '2027-01-14T00:00:00+09:00', timeKnown: false }, { at: '2027-01-27T19:00:00Z', timeKnown: true }];

  it('시각을 모르는 일정은 그날이 끝날 때까지, 아는 일정은 그 시각까지 다음 일정이다', () => {
    expect(nextIndex(items, kst('2027-01-14T23:00:00'))).toBe(0);
    expect(nextIndex(items, kst('2027-01-15T00:00:00'))).toBe(1);
    expect(nextIndex(items, kst('2027-01-28T04:00:00'))).toBe(1);
    expect(nextIndex(items, kst('2027-01-28T04:00:01'))).toBe(-1);
  });

  it('남은 날은 시간이 아니라 한국 날짜로 센다', () => {
    expect(countdown(items[1].at, kst('2027-01-28T00:10:00'))).toBe('오늘이에요');
    expect(countdown(items[1].at, kst('2027-01-27T23:50:00'))).toBe('내일이에요');
    expect(countdown(items[1].at, DEC_27)).toBe('32일 남았어요');
  });

  it('12월 중순부터 다음 해를 보이고, 다음 해 자료가 없으면 올해를 그대로 보인다', () => {
    expect(calendarYear(kst('2026-12-15T12:00:00'), () => true)).toBe(2026);
    expect(calendarYear(kst('2026-12-16T12:00:00'), () => true)).toBe(2027);
    expect(calendarYear(kst('2026-12-16T12:00:00'), year => year === 2026)).toBe(2026);
  });
});

describe('휴장일', () => {
  it('2027년에 평일로 쉬는 날은 한국 16일, 미국 10일이다(한국거래소·뉴욕증권거래소 공고와 대조)', () => {
    expect(closures('KR', 2027).map(day => day.date.slice(5))).toEqual([
      '01-01', '02-08', '02-09', '03-01', '05-03', '05-05', '05-13', '07-19', '08-16', '09-14', '09-15', '09-16', '10-04', '10-11', '12-27', '12-31',
    ]);
    expect(closures('US', 2027).map(day => day.date.slice(5))).toEqual(['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24']);
  });

  it('주말까지 이어 쉬는 기간은 해를 넘겨서도 센다', () => {
    expect(longBreaks('KR', 2027)[0]).toEqual({ from: '2026-12-31', to: '2027-01-03', days: 4, label: '연말연시' });
    expect(longBreaks('KR', 2027)[1]).toEqual({ from: '2027-02-06', to: '2027-02-09', days: 4, label: '설날' });
  });

  it('12월에는 올해 남은 휴장일을 앞에 붙이고 어느 해인지 적는다', () => {
    const rows = closureRows('KR', 2027, DEC_27);
    expect(rows.length).toBe(17);
    expect(rows[0]).toMatchObject({ date: '2026-12-31', year: '2026년', span: '12월 31일~1월 3일', days: 4 });
    expect(rows[1]).toMatchObject({ date: '2027-01-01', year: null });
    expect(closureRows('KR', 2027, kst('2027-01-02T00:00:00')).length).toBe(16);
  });

  it('새해 첫 거래일, 배당 기준일, 연휴 앞 결제일을 한국거래소 규칙대로 센다', () => {
    const page = krClosurePage(DEC_27);
    expect(page.opening).toEqual({ last: '12월 30일 수요일', first: '1월 4일 월요일', rest: '12월 31일~1월 3일', days: 4, opensAt: '오전 10시', closesAt: '오후 3시 30분' });
    expect(page.dividend).toEqual({ year: 2026, buyBy: '12월 28일 월요일', exDate: '12월 29일 화요일' });
    expect(page.settlement).toEqual({ name: '설날', sold: '2월 5일 금요일', paid: '2월 11일 목요일' });
    expect(page.weekend.find(row => row.name === '현충일')).toEqual({ name: '현충일', days: '6월 6일 (일)', instead: '없음' });
  });

  it('지난 연휴로 예를 들지 않고, 배당 기준일은 지나면 올해 것으로 바꾼다', () => {
    const page = krClosurePage(kst('2027-03-02T09:00:00'));
    expect(page.settlement?.name).not.toBe('설날');
    expect(page.dividend.year).toBe(2027);
  });

  it('미국 휴장일은 한국에서 비는 밤으로, 일찍 닫는 날은 한국 시각으로 바꾼다', () => {
    expect(missedUsSession('2027-01-18')).toBe('1월 18일 밤 ~ 19일 새벽');
    expect(missedUsSession('2027-05-31')).toBe('5월 31일 밤 ~ 6월 1일 새벽');
    expect(usEarlyCloses(2027)).toEqual([{ date: '2027-11-26', closesAt: '2027-11-26T18:00:00.000Z' }]);
    expect(usClosurePage(DEC_27).early).toEqual([{ day: '11월 26일 (금)', closes: '11월 27일 (토) 새벽 3시', at: '2027-11-26T18:00:00.000Z' }]);
  });

  it('서머타임은 3월 둘째 일요일에 시작해 11월 첫째 일요일에 끝난다', () => {
    expect(usDaylightSaving(2026)).toEqual({ start: '2026-03-08', end: '2026-11-01' });
    expect(usDaylightSaving(2027)).toEqual({ start: '2027-03-14', end: '2027-11-07' });
    expect(usSeason(DEC_27)).toMatchObject({ year: 2027, firstSummerNight: '3월 15일 월요일', firstWinterNight: '11월 8일 월요일' });
  });
});

describe('거래시간', () => {
  it('한 거래소 안에서는 시간이 겹치지 않고 늦은 것이 뒤에 온다', () => {
    for (const sessions of [KRX_SESSIONS, NXT_SESSIONS, US_SESSIONS]) {
      sessions.forEach((session, index) => {
        expect(session.to).toBeGreaterThan(session.from);
        if (index) expect(session.from).toBeGreaterThanOrEqual(sessions[index - 1].to);
      });
      expect(sessions.filter(session => session.main)).toHaveLength(1);
    }
  });

  it('정규장을 한국 시각으로 적는다', () => {
    const regular = US_SESSIONS.find(session => session.main)!;
    expect(krSessionTime(KRX_SESSIONS[1])).toBe('오전 9시 ~ 오후 3시 30분');
    expect(usSessionTime(regular, US_SHIFT.winter)).toBe('밤 11시 30분 ~ 다음 날 오전 6시');
    expect(usSessionTime(regular, US_SHIFT.summer)).toBe('밤 10시 30분 ~ 다음 날 새벽 5시');
  });

  it('상단 시간표에는 없어진 시간외 단일가가 없고, 새해 첫 거래일은 10시에 연다', () => {
    const time = (date: string, label: string) => krxPopoverRows(date).find(row => row.label === label)?.time;
    expect(krxPopoverRows('2026-12-28').some(row => row.label.includes('단일가') && row.label !== '종가단일가')).toBe(false);
    expect(time('2026-12-28', '정규장')).toBe('09:00 – 15:30');
    expect(time('2026-12-28', '애프터마켓')).toBe('16:00 – 20:00');
    expect(time('2027-01-04', '동시호가')).toBe('09:30 – 10:00');
    expect(time('2027-01-04', '정규장')).toBe('10:00 – 15:30');
  });
});

describe('흐름 그림', () => {
  it('비교할 숫자가 없는 달은 비워 두고 앞쪽 빈 달은 뺀다', () => {
    const series = new Map([['2025-01-01', 100], ['2025-02-01', 100], ['2026-01-01', 103], ['2026-02-01', 102], ['2026-03-01', 104]]);
    const points = yearOverYear(series, 6);
    expect(points.map(point => [point.label, point.text])).toEqual([['2026년 1월', '3.0%'], ['2026년 2월', '2.0%'], ['2026년 3월', '숫자 없음']]);
  });

  it('눈금은 자료를 모두 감싸고, 빈 달에서 선이 끊긴다', () => {
    const { ticks, ys, line } = trendGeometry([3.0, 3.4, null, 3.8, 3.7], false);
    expect(ticks[0].value).toBeLessThanOrEqual(3.0);
    expect(ticks.at(-1)!.value).toBeGreaterThanOrEqual(3.8);
    for (const y of ys) if (y !== null) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(100); }
    expect(line.match(/M/g)).toHaveLength(2);
  });

  it('기준금리는 다음 결정까지 그대로 이어지는 계단으로 그린다', () => {
    const { line, ys } = trendGeometry([2.5, 2.5, 2.75], true);
    expect(line).toBe(`M0 ${ys[0]}H50V${ys[1]}H100V${ys[2]}`);
    expect(ys[2]!).toBeLessThan(ys[1]!);
  });
});
