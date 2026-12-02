import { afterEach, describe, expect, it, vi } from 'vitest';
import { MARKET_HOLIDAYS_2026, getUpcomingHolidaysForMarket } from '@/config/marketHolidays';

afterEach(() => vi.useRealTimers());

describe('market holiday list', () => {
  it('lists each closed date once per market, counting dates shared by both markets', () => {
    for (const market of ['KR', 'US'] as const) {
      const dates = MARKET_HOLIDAYS_2026.filter(h => h.market === market || h.market === 'BOTH').map(h => h.date);
      expect(new Set(dates).size, market).toBe(dates.length);
    }
  });

  it('shows Christmas once in the Korean market popover', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T09:00:00+09:00'));
    const upcoming = getUpcomingHolidaysForMarket('KR', 30);
    expect(upcoming.filter(h => h.date === '2026-12-25')).toHaveLength(1);
    expect(upcoming.map(h => h.date)).toEqual(['2026-12-25', '2026-12-31']);
  });
});
