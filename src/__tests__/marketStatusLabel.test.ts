import { describe, expect, it } from 'vitest';
import { closedMarketLabel, getMarketStatus } from '@/utils/marketStatus';

// '정규장 종료·휴장' read like a holiday on every weekday evening (2026-12-09 audit).
describe('closed market label', () => {
  it('says the regular session ended on a normal weekday evening', () => {
    expect(getMarketStatus(new Date('2026-12-09T20:00:00+09:00')).kr.labelSimple).toBe('정규장 마감');
    expect(getMarketStatus(new Date('2026-12-09T07:00:00+09:00')).us.labelSimple).toBe('정규장 마감');
  });
  it('says 휴장 only on weekends and holidays', () => {
    expect(getMarketStatus(new Date('2026-12-12T12:00:00+09:00')).kr.labelSimple).toBe('휴장');
    expect(getMarketStatus(new Date('2026-12-25T10:00:00+09:00')).kr.labelSimple).toBe('휴장');
    expect(getMarketStatus(new Date('2026-12-13T12:00:00+09:00')).us.labelSimple).toBe('휴장');
    expect(getMarketStatus(new Date('2026-09-07T15:00:00Z')).us.labelSimple).toBe('휴장');
  });
  it('keeps open and pre-open labels', () => {
    expect(getMarketStatus(new Date('2026-12-09T10:00:00+09:00')).kr.labelSimple).toBe('정규장 진행');
    expect(getMarketStatus(new Date('2026-12-09T08:00:00+09:00')).kr.labelSimple).toBe('개장 전');
  });
  it('does not guess when the calendar is unknown', () => {
    expect(closedMarketLabel('미장 · 거래 일정 확인 필요')).toBe('일정 확인 필요');
    expect(getMarketStatus(new Date('2029-01-01T15:00:00Z')).us.labelSimple).toBe('일정 확인 필요');
  });
});
