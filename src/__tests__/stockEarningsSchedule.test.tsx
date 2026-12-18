import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { describeEarnings, selectEarningsDisplay, type StockEarningsEntry } from '@/lib/stockEarningsSchedule';
import StockEarningsDate from '@/components/analysis/StockEarningsDate';

const m = vi.hoisted(() => ({ earnings: vi.fn() }));
vi.mock('@/lib/apiRoute', () => ({ defineRoute: ({ handler }: { handler: (ctx: unknown) => Promise<Response> }) => (req: NextRequest) => handler({ req }), POLICIES: { general: {} } }));
vi.mock('@/lib/earningsEvents', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/earningsEvents')>()), getEarningsReports: m.earnings }));
import { toEarningsReport } from '@/lib/earningsEvents';
import { GET } from '@/app/api/stock-earnings/route';

afterEach(() => { m.earnings.mockReset(); vi.useRealTimers(); });

// 2027-01-28(목) 미국 장 마감 뒤 = 한국 시간 1월 29일 06:00 이후(겨울 시간).
const amc: StockEarningsEntry = { date: '2027-01-28', session: 'amc', at: '2027-01-28T21:00:00.000Z', reported: false };
// 2026-10-29(목) 미국 장 시작 전 = 한국 시간 10월 29일 22:30 전(서머타임).
const bmo: StockEarningsEntry = { date: '2026-10-29', session: 'bmo', at: '2026-10-29T13:30:00.000Z', reported: true };
const now = Date.parse('2026-12-11T03:00:00Z');

describe('종목 상세 다음 실적 발표', () => {
  it('shows the nearest upcoming report in Korean time first, with session boundaries instead of invented times', () => {
    const display = selectEarningsDisplay([bmo, amc], now);
    expect(display).toEqual({ kind: 'next', event: amc });
    const copy = describeEarnings(display!, now);
    expect(copy.headline).toBe('다음 실적 발표 · 1월 29일');
    expect(copy.timing).toBe('한국 시간 1월 29일 06:00 이후 · 미국 1월 28일 장 마감 뒤');
    expect(copy.meaning).toContain('지난 분기에 얼마나 팔고 얼마나 벌었는지');
    expect(copy.meaning).toContain('크게 움직일 수 있어요');
    // 방향·매매 권유 없음.
    expect(Object.values(copy).join(' ')).not.toMatch(/오를|내릴|상승|하락|매수|매도|사세요|파세요|기회/);
    // 바로 앞날이면 '내일'을 붙인다.
    expect(describeEarnings(display!, Date.parse('2027-01-28T03:00:00Z')).headline).toBe('다음 실적 발표 · 1월 29일(내일)');
    expect(describeEarnings({ kind: 'next', event: { ...bmo, reported: false } }, Date.parse('2026-10-28T00:00:00Z')).timing)
      .toBe('한국 시간 10월 29일 22:30 전 · 미국 10월 29일 장 시작 전');
  });

  it('switches to the latest report once the date passes, and renders nothing without a known date', () => {
    const after = Date.parse('2027-01-28T23:30:00Z');
    expect(selectEarningsDisplay([bmo, amc], after)).toEqual({ kind: 'latest', event: amc });
    const copy = describeEarnings({ kind: 'latest', event: amc }, after);
    expect(copy.headline).toBe('최근 실적 발표 · 1월 29일');
    expect(copy.timing).toBe('미국 1월 28일 장 마감 뒤 발표 · 다음 발표일은 아직 확인되지 않았어요.');
    // 공급자가 결과를 보냈으면 시각과 관계없이 지난 발표다.
    expect(selectEarningsDisplay([{ ...amc, reported: true }], now)?.kind).toBe('latest');
    // 너무 오래된 발표만 있거나 일정이 없으면 카드를 만들지 않는다.
    expect(selectEarningsDisplay([bmo], Date.parse('2027-04-01T00:00:00Z'))).toBeNull();
    expect(selectEarningsDisplay([], now)).toBeNull();
    expect(selectEarningsDisplay([{ ...amc, at: 'invalid' }], now)).toBeNull();
  });

  it('shows a report from the last 7 days with its numbers before the next date (2026-12-19 마이크론)', () => {
    const reported: StockEarningsEntry = { date: '2026-12-17', session: 'amc', at: '2026-12-17T21:00:00.000Z', reported: true,
      result: { epsActual: 39.93, epsEstimate: 39.3884, revenueActual: 63_613_000_000, revenueEstimate: 63_849_053_984 } };
    const next: StockEarningsEntry = { date: '2027-03-16', session: 'unknown', at: '2027-03-16T13:30:00.000Z', reported: false };
    const dayAfter = Date.parse('2026-12-18T16:10:00Z');
    const display = selectEarningsDisplay([next, reported], dayAfter);
    expect(display).toEqual({ kind: 'latest', event: reported, next });
    const copy = describeEarnings(display!, dayAfter);
    expect(copy.headline).toBe('최근 실적 발표 · 12월 18일');
    expect(copy.timing).toBe('미국 12월 17일 장 마감 뒤 발표 · 다음 발표 3월 16일(미국 날짜)');
    expect(copy.results).toEqual([
      '주당순이익 $39.93 · 발표 전 시장 예상($39.39)보다 1.4% 높았어요',
      '매출 636억 달러 · 발표 전 시장 예상(638억 달러)보다 0.4% 낮았어요',
    ]);
    expect(copy.meaning).toContain('추정치의 평균');
    // 결과는 숫자 비교만 — 좋다·나쁘다나 주가 방향은 말하지 않는다.
    expect(Object.values(copy).flat().join(' ')).not.toMatch(/좋|나쁘|호실적|어닝\s*쇼크|오를|내릴|상승|하락|매수|매도/);
    // 7일이 지나면 다시 다음 발표일을 앞에 둔다.
    expect(selectEarningsDisplay([next, reported], Date.parse('2026-12-26T00:00:00Z'))?.kind).toBe('next');
  });

  it('does not invent a Korean time when the provider gives only a date', () => {
    const unknown: StockEarningsEntry = { date: '2027-02-03', session: 'unknown', at: '2027-02-03T14:30:00.000Z', reported: false };
    const copy = describeEarnings({ kind: 'next', event: unknown }, now);
    expect(copy.headline).toBe('다음 실적 발표 · 2월 3일(미국 날짜)');
    expect(copy.timing).toContain('발표 시각은 아직 확인되지 않았어요');
    expect(copy.timing).not.toMatch(/\d{2}:\d{2}/);
  });

  it('renders nothing for Korean stocks or before the schedule arrives', () => {
    expect(renderToStaticMarkup(<StockEarningsDate symbol="005930.KS" />)).toBe('');
    expect(renderToStaticMarkup(<StockEarningsDate symbol="AAPL" />)).toBe('');
  });
});

describe('/api/stock-earnings', () => {
  it('returns one stock’s report dates with the provider session, reusing the shared earnings calendar', async () => {
    m.earnings.mockResolvedValue([
      toEarningsReport({ symbol: 'AAPL', date: '2027-01-28', hour: 'amc' }),
      toEarningsReport({ symbol: 'AAPL', date: '2026-10-29', hour: 'bmo', epsActual: 1.85, epsEstimate: 1.77, revenueActual: 102.5e9, revenueEstimate: 101.2e9 }),
      toEarningsReport({ symbol: 'AAPL', date: '2027-04-30', hour: '' }),
    ]);
    const response = await GET(new NextRequest('http://localhost/api/stock-earnings?symbol=aapl'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(m.earnings).toHaveBeenCalledWith('AAPL', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(body.events).toEqual([
      { date: '2027-01-28', session: 'amc', at: '2027-01-28T21:00:00.000Z', reported: false },
      { date: '2026-10-29', session: 'bmo', at: '2026-10-29T13:30:00.000Z', reported: true, result: { epsActual: 1.85, epsEstimate: 1.77, revenueActual: 102.5e9, revenueEstimate: 101.2e9 } },
      { date: '2027-04-30', session: 'unknown', at: '2027-04-30T13:30:00.000Z', reported: false },
    ]);
    expect(response.headers.get('Cache-Control')).toContain('s-maxage');
  });

  it('skips Korean stocks, rejects bad symbols and never caches an empty or failed answer', async () => {
    const kr = await GET(new NextRequest('http://localhost/api/stock-earnings?symbol=005930.KS'));
    expect((await kr.json()).events).toEqual([]);
    expect(kr.headers.get('Cache-Control')).toBe('private, no-store');
    expect(m.earnings).not.toHaveBeenCalled();
    expect((await GET(new NextRequest('http://localhost/api/stock-earnings?symbol=%3Cx%3E'))).status).toBe(400);
    m.earnings.mockResolvedValue([]);
    expect((await GET(new NextRequest('http://localhost/api/stock-earnings?symbol=MSFT'))).headers.get('Cache-Control')).toBe('private, no-store');
    m.earnings.mockRejectedValue(new Error('earnings unavailable'));
    const failed = await GET(new NextRequest('http://localhost/api/stock-earnings?symbol=MSFT'));
    expect(failed.status).toBe(502);
    expect(failed.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
