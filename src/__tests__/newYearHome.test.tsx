import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import snapshot from '@/data/economic-schedule.json';
import type { PortfolioStocks, StockItem } from '@/config/constants';
import type { NewYearPage } from '@/lib/newYear/store';

const m = vi.hoisted(() => ({ page: null as unknown, feed: {} as { data?: unknown; error?: string } }));
vi.mock('@/hooks/useNewYearPage', () => ({ useNewYearPage: () => m.page, useMounted: () => true }));
vi.mock('@/hooks/useEconomicEvents', () => ({ useEconomicEvents: () => m.feed }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn() } } }));

import StartupShell from '@/components/layout/StartupShell';
import NewYearHomeCard, { NewYearCardPlace } from '@/components/newYear/HomeCard';
import { accountPieces, keepReasons, notePlace } from '@/lib/newYear/account';
import { startLine } from '@/lib/newYear/copy';
import { BLANK_PAGE } from '@/lib/newYear/store';
import { usePortfolioStore } from '@/store/portfolioStore';

const at = (time: string) => Date.parse(`${time}+09:00`), DECEMBER = at('2026-12-28T09:00:00');
const initial = usePortfolioStore.getState();
const row = (symbol: string, extra: Partial<StockItem> = {}): StockItem => ({ symbol, avgCost: 100, shares: 2, targetReturn: 0, ...extra });
const put = (stocks: Partial<PortfolioStocks>) => usePortfolioStore.setState({ stocks: { investing: [], watching: [], sold: [], ...stocks } });
const stocks = () => usePortfolioStore.getState().stocks;

beforeEach(() => { m.page = BLANK_PAGE; m.feed = { data: { events: snapshot.events, checkedAt: '', warnings: [] } }; put({}); });
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => { usePortfolioStore.setState(initial, true); });

describe('계좌에서 떡을 썰 때', () => {
  it('여러 증권사에 나눠 담은 같은 종목은 한 조각이고, 이름은 우리말로 적는다', () => {
    const pieces = accountPieces([{ symbol: '005930.KS', value: 200 }, { symbol: 'AAPL', name: 'Apple Inc.', value: 500 }, { symbol: '005930', name: 'Samsung', value: 100 }, { symbol: 'ZZZZ', name: '낯선 회사', value: 200 }]);
    expect(pieces.map(({ name, pct }) => [name, pct])).toEqual([['애플', 50], ['삼성전자', 30], ['낯선 회사', 20]]);
    expect(accountPieces([])).toEqual([]);
  });
});

describe('산 이유를 종목 메모에 넣기', () => {
  const reason = { symbol: 'NVDA', name: '엔비디아', text: 'AI 하면 다들 이 회사 얘기를 해서' };
  it('보유 종목이 먼저, 그다음 관심 종목이고, 샘플 종목에는 넣지 않는다', () => {
    put({ investing: [row('NVDA', { demo: true }), row('005930.KS')], watching: [row('AAPL'), row('NVDA', { shares: 0 })] });
    expect(notePlace(stocks(), 'NVDA')).toEqual({ place: 'watching', index: 1 });
    expect(notePlace(stocks(), '005930')).toEqual({ place: 'investing', index: 1 });
    expect(notePlace(stocks(), 'TSLA')).toEqual({ place: 'new', index: -1 });
    put({ investing: [row('AAPL')], watching: [row('AAPL', { shares: 0 })] });
    expect(notePlace(stocks(), 'AAPL')).toEqual({ place: 'investing', index: 0 });
  });
  it('보유 종목에는 이미 적은 메모 뒤에 붙이고, 같은 글은 두 번 넣지 않는다', () => {
    const old = { text: '예전 메모', emoji: '🌱', date: '2026-03-04T01:00:00.000Z_abcd1234' };
    put({ investing: [row('NVDA', { notes: [old] }), row('AAPL')] });
    expect(keepReasons([reason])).toEqual({ kept: ['엔비디아'], holding: true, overLimit: [] });
    expect(stocks().investing[0].notes).toEqual([old, { text: reason.text, emoji: '', date: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z_/) }]);
    // 수량과 평균 매수가는 건드리지 않는다.
    expect(stocks().investing[0]).toMatchObject({ avgCost: 100, shares: 2 });
    keepReasons([{ ...reason, text: reason.text }]);
    expect(stocks().investing[0].notes).toHaveLength(2);
    expect(stocks().investing[1].notes).toBeUndefined();
  });
  it('계좌에 없는 종목은 관심 종목에 담으면서 메모로 넣고, 보유 종목에 넣었다고 하지 않는다', () => {
    put({ watching: [row('AAPL', { shares: 0, avgCost: 0 })] });
    expect(keepReasons([reason, { symbol: 'AAPL', name: '애플', text: '매일 쓰는 폰이라서' }])).toEqual({ kept: ['엔비디아', '애플'], holding: false, overLimit: [] });
    expect(stocks().investing).toEqual([]);
    expect(stocks().watching.map(stock => [stock.symbol, stock.shares, stock.notes?.map(note => note.text)])).toEqual([['AAPL', 0, ['매일 쓰는 폰이라서']], ['NVDA', 0, [reason.text]]]);
  });
  it('종목이 50개 차 있으면 새 종목은 넣지 못했다고 알리고, 이미 있는 종목에는 넣는다', () => {
    const alert = vi.fn();
    vi.stubGlobal('window', { alert, dispatchEvent: vi.fn() }); vi.stubGlobal('alert', alert);
    put({ investing: [row('AAPL'), ...Array.from({ length: 49 }, (_, i) => row(`T${i}`))] });
    expect(keepReasons([reason, { symbol: 'AAPL', name: '애플', text: '매일 쓰는 폰이라서' }])).toEqual({ kept: ['애플'], holding: true, overLimit: ['엔비디아'] });
    expect(stocks().investing).toHaveLength(50);
    expect(stocks().watching).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
  });
});

describe('홈의 새해 카드', () => {
  const card = (props: Parameters<typeof NewYearHomeCard>[0]) => renderToStaticMarkup(<NewYearHomeCard {...props} />);
  const mine = [{ symbol: 'NVDA', name: '엔비디아', pct: 60, rice: 1 }, { symbol: 'AAPL', name: '애플', pct: 40, rice: 2 }];
  /** 그림에 그려진 떡 조각의 수. 조각마다 자른 면(ellipse)이 하나씩 있다. */
  const bodies = (html: string) => (html.match(/<ellipse/g) ?? []).length;
  it('처음 온 사람에게는 썰지 않은 떡, 종목을 담아 둔 사람에게는 계좌대로 썬 떡이 나온다', () => {
    const fresh = card({ now: DECEMBER }), holder = card({ now: DECEMBER, pieces: mine });
    expect(fresh).toContain('href="/new-year"');
    expect(fresh).toContain(startLine(null, false));
    expect(holder).toContain(startLine(null, true));
    // 폭이 다른 그림이 둘이다(좁은 화면과 넓은 화면).
    expect([bodies(fresh), bodies(holder)]).toEqual([2, 4]);
    // 계좌의 몫은 주소에 적지 않는다.
    expect(holder).not.toMatch(/href="[^"]*(?:NVDA|60)/);
    m.page = { ...BLANK_PAGE, pieces: mine.slice(0, 1).map(piece => ({ ...piece, pct: 100 })) };
    // 카드를 누르기만 하고 돌아온 사람이다. 떡은 썰려 있고 적은 것은 없다.
    expect(card({ now: DECEMBER, pieces: mine })).toContain(startLine('reason', true));
    expect(bodies(card({ now: DECEMBER, pieces: mine }))).toBe(2);
  });
  it('도장을 찍었거나 2월이 되면 카드가 없다', () => {
    expect(card({ now: at('2027-02-01T00:00:00') })).toBe('');
    m.page = { ...BLANK_PAGE, stamped: '2026-12-28' };
    expect(card({ now: DECEMBER })).toBe('');
  });
  it('동그라미 친 날에는 그날의 일정과 적어 둔 떡이 나오고, 일정을 받기 전에는 줄만 비워 둔다', () => {
    m.page = { ...BLANK_PAGE, pieces: mine, marks: ['2027-01-13', '2027-03-02'], stamped: '2026-12-28' } satisfies NewYearPage;
    const day = card({ now: at('2027-01-13T08:00:00') });
    expect(day).toContain('오늘은 동그라미 친 날이에요');
    expect(day).toContain('밤 10시 30분에 미국 물가가 나와요.');
    expect(bodies(day)).toBe(2);
    expect(day).toContain('새해에 썬 떡');
    expect(card({ now: at('2027-03-02T08:00:00') })).toContain('새해 첫 장을 다시 펼쳐 보세요.');
    m.feed = {};
    const waiting = card({ now: at('2027-01-13T08:00:00') });
    expect(waiting).toContain('오늘은 동그라미 친 날이에요');
    expect(waiting).not.toMatch(/미국 물가|다시 펼쳐/);
    // 일정을 못 받으면 우리가 아는 쉬는 날은 말하고, 발표는 지어내지 않는다.
    m.feed = { error: '일정을 불러오지 못했어요.' };
    expect(card({ now: at('2027-01-13T08:00:00') })).toContain('새해 첫 장을 다시 펼쳐 보세요.');
    // 떡을 썰지 않고 동그라미만 친 사람에게 썬 떡이라고 하지 않는다.
    m.page = { ...BLANK_PAGE, marks: ['2027-01-13'] };
    expect(card({ now: at('2027-01-13T08:00:00') })).not.toContain('썬 떡');
  });
  it('준비되는 동안의 자리는 시작 카드와 같은 모양이라 카드가 와도 아래가 밀리지 않는다', () => {
    const inside = (html: string) => html.replace(/^<[^>]+>/, '').replace(/<\/\w+>$/, '');
    expect(inside(renderToStaticMarkup(<NewYearCardPlace />))).toBe(inside(card({ now: DECEMBER })));
    expect(renderToStaticMarkup(<StartupShell newYear />)).toContain(startLine(null, false));
    expect(renderToStaticMarkup(<StartupShell />)).not.toContain(startLine(null, false));
    // 도장을 찍은 브라우저에는 카드가 없으므로 자리도 없어야 한다.
    expect(readFileSync('src/components/newYear/home.module.css', 'utf8')).toMatch(/:global\(html\[data-new-year='stamped'\]\) \.place \{\s*display: none;/);
  });
});
