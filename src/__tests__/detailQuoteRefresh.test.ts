import { describe, expect, it } from 'vitest';
import { DETAIL_QUOTE_REFRESH_MS, isNewerOrSameQuote, isRegularSessionOpen, nextDetailQuoteTick } from '@/lib/detailQuoteRefresh';

const base = { visible: true, sessionOpen: true, wasOpen: true, coveredByWorkspace: false, inFlight: false, lastFetchedAt: 0, now: DETAIL_QUOTE_REFRESH_MS };

describe('종목 상세 장중 시세 자동 갱신', () => {
  it('follows each market’s regular session in its own time zone', () => {
    // 2026-12-08(화) 10:00 미국 동부 = 정규장, 한국은 자정 무렵이라 장 마감.
    expect(isRegularSessionOpen('USD', new Date('2026-12-08T15:00:00Z'))).toBe(true);
    expect(isRegularSessionOpen('KRW', new Date('2026-12-08T15:00:00Z'))).toBe(false);
    // 2026-12-08(화) 10:00 한국 시간 = KRX 정규장, 미국은 밤이라 장 마감.
    expect(isRegularSessionOpen('KRW', new Date('2026-12-08T01:00:00Z'))).toBe(true);
    expect(isRegularSessionOpen('USD', new Date('2026-12-08T01:00:00Z'))).toBe(false);
    // 프리마켓·주말은 정규장이 아니다.
    expect(isRegularSessionOpen('USD', new Date('2026-12-08T13:00:00Z'))).toBe(false);
    expect(isRegularSessionOpen('USD', new Date('2026-12-12T16:00:00Z'))).toBe(false);
    expect(isRegularSessionOpen('KRW', new Date('2026-12-12T01:00:00Z'))).toBe(false);
  });

  it('refreshes every 30 seconds only while visible, idle and not already refreshed by the workspace', () => {
    expect(nextDetailQuoteTick(base)).toEqual({ fetch: true, wasOpen: true });
    expect(nextDetailQuoteTick({ ...base, visible: false }).fetch).toBe(false);
    expect(nextDetailQuoteTick({ ...base, inFlight: true }).fetch).toBe(false);
    expect(nextDetailQuoteTick({ ...base, now: 10_000 }).fetch).toBe(false);
    expect(nextDetailQuoteTick({ ...base, coveredByWorkspace: true }).fetch).toBe(false);
  });

  it('takes one closing quote after the session ends, then stops', () => {
    const closing = nextDetailQuoteTick({ ...base, sessionOpen: false });
    expect(closing).toEqual({ fetch: true, wasOpen: false });
    expect(nextDetailQuoteTick({ ...base, sessionOpen: false, wasOpen: closing.wasOpen, now: DETAIL_QUOTE_REFRESH_MS * 3 }))
      .toEqual({ fetch: false, wasOpen: false });
    // 가려진 채로 장이 끝나면 다시 보일 때 마감 가격을 한 번 받는다.
    const hidden = nextDetailQuoteTick({ ...base, sessionOpen: false, visible: false });
    expect(hidden).toEqual({ fetch: false, wasOpen: true });
    expect(nextDetailQuoteTick({ ...base, sessionOpen: false, wasOpen: hidden.wasOpen }).fetch).toBe(true);
    // 장 밖에서 연 상세는 처음부터 받지 않는다.
    expect(nextDetailQuoteTick({ ...base, sessionOpen: false, wasOpen: false }).fetch).toBe(false);
  });

  it('never replaces the shown quote with an older provider fallback', () => {
    expect(isNewerOrSameQuote({ t: 1_765_000_100 }, { t: 1_765_000_000 })).toBe(false);
    expect(isNewerOrSameQuote({ t: 1_765_000_000 }, { t: 1_765_000_100 })).toBe(true);
    expect(isNewerOrSameQuote({ t: 1_765_000_000_000 }, { t: 1_765_000_030 })).toBe(true);
    expect(isNewerOrSameQuote(undefined, { t: 1 })).toBe(true);
    expect(isNewerOrSameQuote({ t: 1_765_000_000 }, { t: 0 })).toBe(true);
  });
});
