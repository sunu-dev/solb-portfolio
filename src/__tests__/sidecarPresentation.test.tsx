import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidecarRow } from '@/components/market/SidecarNoticeBar';
import { currentSidecarCoverage, isOwnedSidecarCandidate, nextSidecarBoundary, sidecarHoldings, todaySidecars } from '@/lib/sidecarPresentation';
import type { SidecarNotice, WatchEvent, WatchFeed } from '@/lib/marketWatch';
import type { StockItem } from '@/config/constants';

const start = '2026-12-01T00:31:05.000Z';
const at = Date.parse(start);
const receipt = '20261201000123';
const notice: SidecarNotice = { market: 'KOSPI', direction: 'sell', receipt, publishedAt: start, triggeredAt: start,
  phase: 'triggered', sourceUrl: 'https://kind.krx.co.kr/common/disclsviewer.do?method=searchInitInfo&acptNo=' + receipt };
const event = (sidecar?: SidecarNotice) => ({ kind: 'sidecar', sidecar }) as WatchEvent;
const feed = (events: WatchEvent[]): WatchFeed => ({ events, servedAt: start, runs: [{ scope: 'market', checkedAt: start, warnings: [],
  coverage: [{ id: 'krx', label: '한국거래소', available: 1, total: 1, checkedAt: start }] }] });
const stock = (symbol: string, shares = 1, demo = false): StockItem => ({ symbol, shares, demo, targetReturn: 0, avgCost: 0 });
const source = feed([event(notice)]);

describe('sidecar scope and current status', () => {
  it('counts only distinct positive real holdings from the matching exchange, including unambiguous legacy codes', () => {
    const items = [stock('005930'), stock('005930.ks'), stock('0123A0'), stock('340810.KQ'), stock('AAPL'), stock('777777'),
      stock('111111.KS', 4, true), stock('222222.KS', 0), stock('333333.KQ', NaN), stock('444444.KS', -1), stock('555555.KS'), stock('555555.KQ')];
    const result = sidecarHoldings(items, [{ symbol: '005930.KS', name: '삼성전자' }, { symbol: '0123A0.KQ', name: '테스트' }]);
    expect(result.KOSPI).toEqual([{ symbol: '005930.KS', name: '삼성전자' }]);
    expect(result.KOSDAQ.map(item => item.symbol)).toEqual(['0123A0.KQ', '340810.KQ']);
    expect(sidecarHoldings([stock('005930')]).KOSPI[0].name).toBe('삼성전자');
    expect(isOwnedSidecarCandidate('0123A0.KQ', items)).toBe(true);
    expect(isOwnedSidecarCandidate('340810.KS', items)).toBe(false);
    expect(isOwnedSidecarCandidate('AAPL', items)).toBe(false);
    expect(isOwnedSidecarCandidate('111111.KS', items)).toBe(false);
  });

  it('renders only today’s newest official record per market, independent of feed ordering', () => {
    const released = { ...notice, publishedAt: new Date(at + 60_000).toISOString(), receipt: '20261201000129', phase: 'released' as const };
    const other = { ...notice, market: 'KOSDAQ' as const };
    const data = feed([event(), event(other), event(released), event(notice)]);
    expect(todaySidecars(data, at + 60_000)).toEqual([released, other]);
    expect(todaySidecars(data, at - 1)).toEqual([]);
    expect(todaySidecars(data, Date.parse('2026-12-01T15:00:00Z'))).toEqual([]);
  });

  it('uses the exact five-minute cutoff and the next Korean midnight, even between polls', () => {
    expect(currentSidecarCoverage(source, false, notice, at + 299_999)).toBe(true);
    expect(nextSidecarBoundary(source, at + 299_999)).toBe(at + 300_000);
    expect(currentSidecarCoverage(source, false, notice, at + 300_000)).toBe(false);
    expect(nextSidecarBoundary(source, at + 300_000)).toBe(Date.parse('2026-12-01T15:00:00Z'));
  });

  it('suppresses current status on failure, stale coverage, unknown time/direction and release or revision', () => {
    expect(currentSidecarCoverage(source, true, notice, at)).toBe(false);
    for (const record of [{ ...notice, direction: null }, { ...notice, triggeredAt: null }, { ...notice, phase: 'released' as const }, { ...notice, phase: 'withdrawn' as const }]) {
      expect(currentSidecarCoverage(source, false, record, at)).toBe(false);
    }
    const failed = structuredClone(source);
    failed.runs[0].failed = true;
    expect(currentSidecarCoverage(failed, false, notice, at)).toBe(false);
    failed.runs[0].failed = false; failed.runs[0].coverage[0].available = 0;
    expect(currentSidecarCoverage(failed, false, notice, at)).toBe(false);
    failed.runs[0].coverage[0].available = 1; failed.runs[0].coverage[0].checkedAt = new Date(at - 1).toISOString();
    expect(currentSidecarCoverage(failed, false, notice, at)).toBe(false);
  });

  it('labels publication and action times, separates a market measure from personal holdings and has a direct source', () => {
    const html = (record: SidecarNotice, live: boolean, holdings: { symbol: string; name: string }[] = []) => renderToStaticMarkup(
      <SidecarRow notice={record} live={live} holdings={holdings} onStock={() => {}} />);
    const publicOnly = html(notice, true);
    expect(publicOnly).toContain('코스피 매도 사이드카 발동 중');
    expect(publicOnly).toContain('09:31:05 발동 (한국시간)');
    expect(publicOnly).not.toContain('data-sidecar-holdings');
    expect(publicOnly).toContain('kind.krx.co.kr/common/disclsviewer.do');
    const mapped = html(notice, false, [{ symbol: '005930.KS', name: '삼성전자' }]);
    expect(mapped).toContain('발동 기록');
    expect(mapped).toContain('내 보유 1종목');
    expect(mapped).toContain('삼성전자');
    expect(html({ ...notice, triggeredAt: null, direction: null }, false)).toContain('09:31:05 공시 (한국시간)');
    expect(html({ ...notice, phase: 'released' }, false)).toContain('해제 공시');
    expect(html({ ...notice, phase: 'withdrawn' }, false)).toContain('정정·취소 공시');
  });
});
