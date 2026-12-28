import { describe, expect, it, vi } from 'vitest';
import { balance, fitNote, pictureNote, pictureText } from '@/components/newYear/picture';
import snapshot from '@/data/economic-schedule.json';
import type { EconomicEvent } from '@/lib/economicEvents';
import { CAKE, MAX_PIECES, REST, cutAt, knifeAt, layCake, layRow, longest, pctAt, placeNames, sliceAccount, togglePiece, type Piece } from '@/lib/newYear/cake';
import { NEW_YEAR_FAQS, NEW_YEAR_PAGE, cakeAnswer, comesBack, forgotHint, knifeLabel, stampDate, startLine, type Move } from '@/lib/newYear/copy';
import { DAY_KINDS, PLAIN_DAY, circledLine, dayText, isRestDay, type NewYearDay } from '@/lib/newYear/days';
import { newYearDays } from '@/lib/newYear/daysData';
import { icsHref, newYearIcs, readMarkedDays } from '@/lib/newYear/ics';
import { BLANK_PAGE, NEW_YEAR_HINT, answerKeep, askToKeep, clearNewYearPage, homeCard, isNewYearSaved, isNewYearSeason, newYearKey, nextStep, parseNewYearPage, readNewYearPage, updateNewYearPage, writtenReasons, type NewYearPage, type Step } from '@/lib/newYear/store';
import { EXAMPLE_PICKS } from '@/lib/stockPicks';

const SEC = { symbol: '005930.KS', name: '삼성전자' }, NVDA = { symbol: 'NVDA', name: '엔비디아' }, AAPL = { symbol: 'AAPL', name: '애플' }, HMC = { symbol: '005380.KS', name: '현대차' };
const cut = (...list: [Pick<Piece, 'symbol' | 'name'>, number][]): Piece[] => list.map(([stock, pct], rice) => ({ ...stock, pct, rice }));
const sum = (pieces: readonly Piece[]) => pieces.reduce((total, piece) => total + piece.pct, 0);
const shares = (pieces: readonly Piece[]) => pieces.map(piece => `${piece.name} ${piece.pct}`);
const STEPS: Step[] = ['cake', 'reason', 'day', 'stamp'];
const say = (pieces: Piece[], move: Move = 0) => { const a = cakeAnswer(pieces, move)!; return `${a.head} ${a.when} ${a.total}${a.amount} ${a.then}`; };

describe('떡 썰기', () => {
  it('고를 때마다 가장 긴 조각이 반으로 나뉘고, 몫을 모두 더하면 늘 100이다', () => {
    let pieces: Piece[] = [];
    const seen: string[][] = [];
    for (const stock of [SEC, NVDA, AAPL, HMC]) { pieces = togglePiece(pieces, stock); seen.push(shares(pieces)); expect(sum(pieces)).toBe(100); }
    expect(seen).toEqual([['삼성전자 100'], ['삼성전자 50', '엔비디아 50'], ['삼성전자 25', '애플 25', '엔비디아 50'], ['삼성전자 25', '애플 25', '엔비디아 25', '현대차 25']]);
    expect(new Set(pieces.map(piece => piece.rice)).size).toBe(4);
    // 넷이 차면 더 고를 수 없다.
    expect(togglePiece(pieces, { symbol: 'TSLA', name: '테슬라' })).toEqual(pieces);
  });
  it('다시 고르면 빠지고, 그 몫은 바로 옆 조각에 붙으며, 비운 색을 다음 종목이 쓴다', () => {
    const pieces = cut([SEC, 45], [NVDA, 30], [AAPL, 25]);
    expect(shares(togglePiece(pieces, NVDA))).toEqual(['삼성전자 75', '애플 25']);
    expect(shares(togglePiece(pieces, SEC))).toEqual(['엔비디아 75', '애플 25']);
    expect(togglePiece(togglePiece(pieces, NVDA), HMC).find(piece => piece.symbol === HMC.symbol)!.rice).toBe(1);
    expect(togglePiece(cut([SEC, 100]), SEC)).toEqual([]);
  });
  it('칼은 5%씩 움직이고 양옆 두 조각만 바뀐다', () => {
    const pieces = cut([SEC, 45], [NVDA, 30], [AAPL, 25]);
    expect(shares(cutAt(pieces, 0, 52))).toEqual(['삼성전자 50', '엔비디아 25', '애플 25']);
    expect(shares(cutAt(pieces, 1, 60))).toEqual(['삼성전자 45', '엔비디아 15', '애플 40']);
    // 끝까지 밀어도 한 조각은 5%가 남는다.
    expect(shares(cutAt(pieces, 0, -40))).toEqual(['삼성전자 5', '엔비디아 70', '애플 25']);
    expect(shares(cutAt(pieces, 0, 400))).toEqual(['삼성전자 70', '엔비디아 5', '애플 25']);
    expect(knifeAt(pieces, 1)).toBe(75);
    expect(cutAt(pieces, 2, 50)).toEqual(pieces);
  });
  it('계좌에서 온 아주 짧은 조각 사이에서도 칼이 조각을 없애지 않는다', () => {
    const pieces = cut([SEC, 93], [NVDA, 4], [AAPL, 3]);
    for (const at of [-50, 95, 97, 150]) { const next = cutAt(pieces, 1, at); expect(sum(next)).toBe(100); expect(Math.min(...next.map(piece => piece.pct))).toBeGreaterThan(0); }
  });
  it('계좌를 금액대로 썰면 합이 100이고, 다섯 종목부터는 셋과 나머지로 묶는다', () => {
    expect(shares(sliceAccount([{ ...SEC, value: 4_500_000 }, { ...AAPL, value: 2_500_000 }, { ...NVDA, value: 3_000_000 }]))).toEqual(['삼성전자 45', '엔비디아 30', '애플 25']);
    const thirds = sliceAccount([{ ...SEC, value: 1 }, { ...NVDA, value: 1 }, { ...AAPL, value: 1 }]);
    expect(thirds.map(piece => piece.pct)).toEqual([34, 33, 33]);
    const many = sliceAccount([{ ...SEC, value: 40 }, { ...NVDA, value: 20 }, { ...AAPL, value: 15 }, { ...HMC, value: 13 }, { symbol: 'TSLA', name: '테슬라', value: 12 }]);
    expect(shares(many)).toEqual(['삼성전자 40', '엔비디아 20', '애플 15', '나머지 2종목 25']);
    expect(many.at(-1)).toMatchObject({ symbol: REST, rice: -1 });
    // 아주 작은 종목도 보이게 1%를 주고, 그래도 합은 100이다.
    const tiny = sliceAccount([{ ...SEC, value: 999_000 }, { ...NVDA, value: 500 }, { ...AAPL, value: 400 }, { ...HMC, value: 100 }]);
    expect(shares(tiny)).toEqual(['삼성전자 97', '엔비디아 1', '애플 1', '현대차 1']);
    expect(sliceAccount([])).toEqual([]);
    expect(sliceAccount([{ ...SEC, value: 0 }, { ...NVDA, value: Number.NaN }])).toEqual([]);
    for (let seed = 1; seed < 400; seed++) {
      const holdings = Array.from({ length: 1 + seed % 9 }, (_, i) => ({ symbol: `S${i}`, name: `종목${i}`, value: ((seed * 7919 + i * 104729) % 997 + 1) ** 2 }));
      const pieces = sliceAccount(holdings);
      expect(sum(pieces)).toBe(100);
      expect(pieces.length).toBe(Math.min(holdings.length, MAX_PIECES));
      expect(Math.min(...pieces.map(piece => piece.pct))).toBeGreaterThan(0);
      expect(parseNewYearPage(JSON.stringify({ pieces })).pieces).toEqual(pieces);
    }
  });
  it('떡과 이름표는 어느 폭에서도 도마 안에 있고 이름끼리 겹치지 않는다', () => {
    for (let width = 284; width <= 1000; width += 13) {
      for (const pieces of [cut([SEC, 100]), cut([SEC, 90], [NVDA, 5], [AAPL, 5]), cut([SEC, 25], [AAPL, 25], [NVDA, 25], [HMC, 25]), cut([SEC, 5], [AAPL, 5], [NVDA, 5], [HMC, 85])]) {
        const top = longest(pieces)!, { at } = layCake(width, pieces.map(piece => ({ ...piece, grow: piece.symbol === top.symbol ? 1.1 : 1 })));
        expect(at.at(-1)!.x1 + CAKE.rx).toBeLessThanOrEqual(width - CAKE.pad + .01);
        const widths = pieces.map(piece => (piece.name.length + 3) * 13), xs = placeNames(width, at, widths);
        // 넷의 이름을 모두 합한 폭보다 도마가 넓을 때만 겹치지 않게 놓을 수 있다.
        if (widths.reduce((a, b) => a + b + 10, -10) > width) continue;
        xs.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(0); expect(x + widths[i]).toBeLessThanOrEqual(width + .01); if (i) expect(x).toBeGreaterThanOrEqual(xs[i - 1] + widths[i - 1] + 10 - .01); });
      }
    }
  });
  it('조각을 왼쪽부터 같은 사이로 늘어놓고, 늘어난 조각 뒤의 조각은 그만큼 밀린다', () => {
    const at = layRow([{ pct: 50 }, { pct: 30, grow: 1.1 }, { pct: 20 }], 10, 200, 8).map(({ x0, x1 }) => [x0, x1].map(Math.round));
    expect(at).toEqual([[10, 110], [118, 184], [192, 232]]);
    expect(layRow([], 10, 200, 8)).toEqual([]);
  });
  it('칼이 선 자리를 되짚으면 처음 몫이 나온다', () => {
    const pieces = cut([SEC, 45], [NVDA, 30], [AAPL, 25]), { at } = layCake(354, pieces);
    expect(pctAt(at[0].x1 + 10, 354, 3, 0)).toBeCloseTo(45);
    expect(pctAt(at[1].x1 + 10, 354, 3, 1)).toBeCloseTo(75);
  });
});

describe('떡 아래의 문장', () => {
  it('가장 긴 조각과 10%의 뜻을 말한다', () => {
    const pieces = cut([SEC, 45], [NVDA, 30], [AAPL, 25]);
    expect(say(pieces)).toBe('가장 긴 조각은 삼성전자, 45%예요. 삼성전자가 10% 움직이면 계좌 전체는 약 4.5% 움직여요.');
    expect(say(pieces, 1)).toBe('가장 긴 조각은 삼성전자, 45%예요. 삼성전자가 10% 오르면 계좌 전체는 약 4.5% 늘어요.');
    expect(say(pieces, -1)).toBe('가장 긴 조각은 삼성전자, 45%예요. 삼성전자가 10% 내리면 계좌 전체는 약 4.5% 줄어요.');
  });
  it('하나뿐이거나, 길이가 같거나, 나머지가 더 길 때', () => {
    expect(say(cut([SEC, 100]))).toBe('떡 하나가 통째로 삼성전자예요. 삼성전자가 10% 움직이면 계좌 전체는 10% 움직여요.');
    expect(say(cut([AAPL, 100]))).toContain('통째로 애플이에요.');
    expect(say(cut([SEC, 50], [NVDA, 50]))).toBe('조각 길이가 모두 같아요. 50%씩이에요. 그 가운데 하나가 10% 움직이면 계좌 전체는 약 5% 움직여요.');
    expect(say(cut([SEC, 40], [NVDA, 40], [AAPL, 20]))).toContain('가장 긴 조각은 삼성전자와 엔비디아, 40%씩이에요.');
    expect(say(cut([AAPL, 40], [NVDA, 40], [SEC, 20]))).toContain('애플과 엔비디아');
    expect(say(cut([SEC, 30], [NVDA, 30], [AAPL, 30], [HMC, 10]))).toContain('가장 긴 조각은 삼성전자, 엔비디아, 애플, 30%씩이에요.');
    const rest: Piece = { symbol: REST, name: '나머지 9종목', pct: 60, rice: -1 };
    expect(say([...cut([SEC, 20], [NVDA, 12], [AAPL, 8]), rest])).toBe('한 종목으로는 삼성전자가 가장 길어요. 20%예요. 삼성전자가 10% 움직이면 계좌 전체는 약 2% 움직여요.');
    // 나머지가 더 길어도 세 종목의 길이가 모두 같으면 '모두 같다'고 하지 않는다.
    expect(say([...cut([SEC, 20], [NVDA, 20], [AAPL, 20]), { ...rest, pct: 40 }])).toContain('가장 긴 조각은 삼성전자, 엔비디아, 애플, 20%씩이에요.');
    expect(cakeAnswer([], 0)).toBeNull();
  });
  it('칼의 이름과 도장에 적는 날', () => {
    const [left, right] = cut([SEC, 45], [NVDA, 55]);
    expect(knifeLabel(left, right)).toEqual({ label: '삼성전자와 엔비디아 사이의 칼', text: '삼성전자 45%, 엔비디아 55%' });
    expect(stampDate('2027-01-01')).toBe('2027. 1. 1');
    expect(stampDate('2026-12-28')).toBe('2026. 12. 28');
  });
  it('동그라미 친 날 가운데 아직 오지 않은 첫날을 말한다', () => {
    expect(comesBack(['2027-02-07', '2027-01-13'], '2026-12-28')).toBe('1월 13일 수요일에 주비를 열면 다시 보여 드릴게요.');
    expect(comesBack(['2027-02-07', '2027-01-13'], '2027-01-13')).toBe('2월 7일 일요일에 주비를 열면 다시 보여 드릴게요.');
    expect(comesBack(['2027-01-13'], '2027-03-01')).toBe('적은 내용은 언제든 고칠 수 있어요.');
  });
  it('예시 종목에는 모두 무엇을 하는 회사인지 한 줄이 있다', () => {
    for (const { symbol, name } of EXAMPLE_PICKS) expect(forgotHint(symbol), name).toMatch(/회사예요\. 떠오르지 않으면/);
    expect(forgotHint('MSFT')).toBe('떠오르지 않으면 지금 이 회사에서 궁금한 것을 적어도 돼요.');
  });
});

describe('2027년 달력', () => {
  const days = newYearDays(snapshot.events as EconomicEvent[]), on = (date: string) => days.filter(day => day.date === date);
  it('발표와 쉬는 날이 빠짐없이 들어 있다', () => {
    const count = (kind: string) => days.filter(day => day.kind === kind).length;
    expect({ cpi: count('cpi'), jobs: count('jobs'), fomc: count('fomc'), bok: count('bok'), open: count('open'), seol: count('seol') }).toEqual({ cpi: 12, jobs: 12, fomc: 8, bok: 8, open: 1, seol: 1 });
    // 한국거래소의 2027년 평일 휴장일 16일(이 가운데 하루는 미국도 쉰다), 미국만 쉬는 날 9일.
    expect({ kr: count('off') + count('both'), both: count('both'), us: count('usoff') }).toEqual({ kr: 16, both: 1, us: 9 });
    expect(days.every(day => day.date.startsWith('2027-'))).toBe(true);
    expect(days.map(day => day.date)).toEqual(days.map(day => day.date).sort());
  });
  it('1월과 설날의 날짜와 말', () => {
    expect(on('2027-01-01')).toEqual([{ date: '2027-01-01', kind: 'both', label: '신정' }]);
    expect(dayText(on('2027-01-01')[0])).toMatchObject({ name: '한국·미국 증시 휴장', note: '새해 첫날이라 쉬는 날이에요', today: '한국과 미국 증시가 쉬어요' });
    expect(on('2027-01-04')).toEqual([{ date: '2027-01-04', kind: 'open', time: '오전 10시', at: '2027-01-04T01:00:00.000Z' }]);
    expect(on('2027-01-13')).toEqual([{ date: '2027-01-13', kind: 'cpi', time: '밤 10시 30분', at: '2027-01-13T13:30:00.000Z' }]);
    expect(on('2027-01-28')).toEqual([{ date: '2027-01-28', kind: 'fomc', time: '새벽 4시', at: '2027-01-27T19:00:00.000Z' }]);
    expect(on('2027-02-07').map(day => day.kind)).toEqual(['seol']);
    expect(dayText(on('2027-02-08')[0]).note).toBe('설날 연휴라 쉬는 날이에요');
    expect(dayText(on('2027-02-09')[0]).note).toBe('설날 대체공휴일이라 쉬는 날이에요');
    expect(dayText(on('2027-12-31')[0]).note).toBe('한 해의 마지막 날이라 쉬는 날이에요');
    expect(on('2027-02-07').every(isRestDay)).toBe(true);
    expect(on('2027-01-18').every(isRestDay)).toBe(false);
  });
});

describe('동그라미 친 날', () => {
  const days = newYearDays(snapshot.events as EconomicEvent[]), on = (date: string) => days.filter(day => day.date === date), at = (time: string) => Date.parse(`${time}+09:00`);
  it('그날 홈에서 하는 말은 시각과 함께 나오고, 나온 숫자를 확인한 뒤에만 나왔다고 한다', () => {
    expect(circledLine(on('2027-01-13'), at('2027-01-13T09:00:00'))).toBe('밤 10시 30분에 미국 물가가 나와요.');
    expect(circledLine(on('2027-01-13'), at('2027-01-13T23:50:00'))).toBe('밤 10시 30분에 미국 물가가 나와요.');
    const out = newYearDays((snapshot.events as EconomicEvent[]).map(event => ({ ...event, result: { summary: '' } } as unknown as EconomicEvent))).filter(day => day.date === '2027-01-13');
    expect(circledLine(out, at('2027-01-13T23:50:00'))).toBe('밤 10시 30분에 미국 물가가 나왔어요.');
    expect(circledLine(on('2027-01-28'), at('2027-01-28T08:00:00'))).toBe('새벽 4시에 미국 금리가 정해져요.');
    expect(circledLine(on('2027-01-04'), at('2027-01-04T09:59:00'))).toBe('오전 10시에 한국 증시가 한 시간 늦게 열려요.');
    expect(circledLine(on('2027-01-04'), at('2027-01-04T10:00:00'))).toBe('오전 10시에 한국 증시가 한 시간 늦게 열렸어요.');
    expect(circledLine(on('2027-02-07'), at('2027-02-07T09:00:00'))).toBe('설날이에요.');
    expect(circledLine([], at('2027-03-02T09:00:00'))).toBe(`${PLAIN_DAY.today}.`);
  });
  it('주소의 날짜는 올해에 있는 날 셋까지만 받는다', () => {
    expect(readMarkedDays('2027-02-07,2027-01-13,2027-01-13')).toEqual(['2027-01-13', '2027-02-07']);
    for (const value of [null, '', ',', '2026-12-31', '2028-01-01', '2027-02-30', '2027-13-01', '2027-1-3', '2027-01-13,x', '2027-01-13;2027-01-14', '2027-01-01,2027-01-02,2027-01-03,2027-01-04']) expect(readMarkedDays(value), String(value)).toBeNull();
    const marks = ['2027-02-07', '2027-01-13'];
    expect(icsHref(marks)).toBe('/new-year/days.ics?d=2027-01-13,2027-02-07');
    expect(readMarkedDays(new URL(icsHref(marks), 'https://joobi.kr').searchParams.get('d'))).toEqual(['2027-01-13', '2027-02-07']);
    // 주소를 만들어도 화면에 적힌 차례는 그대로다.
    expect(marks).toEqual(['2027-02-07', '2027-01-13']);
  });
  it('달력 파일은 규격대로 쓰고, 시각이 있는 날과 하루 종일인 날을 가려 적는다', () => {
    const file = newYearIcs(['2027-02-07', '2027-01-13', '2027-03-02'], days, Date.parse('2026-12-28T00:00:00Z'));
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(file.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length, line).toBeLessThanOrEqual(75);
    const lines = file.replaceAll('\r\n ', '').split('\r\n'), blocks = lines.join('\n').split('BEGIN:VEVENT').slice(1);
    expect(lines.filter(line => line.startsWith('SUMMARY:'))).toEqual(['SUMMARY:미국 물가 발표', 'SUMMARY:설날', 'SUMMARY:새해 첫 장 다시 보기']);
    // 한국 시각 밤 10시 30분은 UTC 13시 30분이다.
    expect(blocks[0]).toContain('DTSTART:20270113T133000Z\nDTEND:20270113T140000Z');
    expect(blocks[0]).toContain('TRIGGER:-PT10M');
    expect(blocks[1]).toContain('DTSTART;VALUE=DATE:20270207\nDTEND;VALUE=DATE:20270208\nTRANSP:TRANSPARENT');
    expect(blocks[1]).toContain('TRIGGER:PT9H');
    expect(blocks[2]).toContain('DTSTART;VALUE=DATE:20270302\nDTEND;VALUE=DATE:20270303');
    expect(blocks[0]).toContain('DESCRIPTION:미국 물가가 1년 전보다 얼마나 올랐는지 나와요.\\n새해 첫 장 보기: https://joobi.kr/new-year');
    const ids = lines.filter(line => line.startsWith('UID:'));
    expect(new Set(ids).size).toBe(ids.length);
    for (const [open, close] of [['BEGIN:VEVENT', 'END:VEVENT'], ['BEGIN:VALARM', 'END:VALARM']]) expect(lines.filter(line => line === open).length).toBe(lines.filter(line => line === close).length);
  });
  it('어느 날에 동그라미를 쳐도 달력 파일이 만들어지고, 쉼표와 쌍반점은 달력이 읽을 수 있게 적는다', () => {
    for (const { date } of days) {
      const file = newYearIcs([date], days, 0), body = file.replaceAll('\r\n ', '');
      expect(body.match(/BEGIN:VEVENT/g)?.length, date).toBe(on(date).length);
      for (const [, text] of body.matchAll(/^(?:SUMMARY|DESCRIPTION):(.*)$/gm)) expect(text.replaceAll('\\,', '').replaceAll('\\;', ''), date).not.toMatch(/[,;]/);
    }
    const odd: NewYearDay = { date: '2027-05-05', kind: 'off', label: '쉼표, 쌍반점; 날' };
    expect(newYearIcs(['2027-05-05'], [odd], 0).replaceAll('\r\n ', '')).toContain('쉼표\\, 쌍반점\\; 날');
  });
});

describe('그림으로 남기기', () => {
  const page: NewYearPage = { ...BLANK_PAGE, pieces: cut([SEC, 25], [NVDA, 45], [AAPL, 30]), marks: ['2027-02-07', '2027-01-13'], stamped: '2027-01-01',
    reasons: { [SEC.symbol]: { text: '매일 쓰는 폰이라서', from: [] }, NVDA: { text: ' 엔비디아 칩이 없으면 AI를 못 만든대서 ', from: ['뉴스'] }, TSLA: { text: '떡에서 뺀 종목의 글', from: [] } } };
  const days = newYearDays(snapshot.events as EconomicEvent[]);
  it('가장 긴 조각의 이유 하나만 들어가고, 이름을 가리면 글 속의 이름도 가린다', () => {
    expect(writtenReasons(page).map(reason => reason.name)).toEqual(['엔비디아', '삼성전자']);
    expect(pictureNote(page, false)).toBe('엔비디아 칩이 없으면 AI를 못 만든대서');
    expect(pictureNote(page, true)).toBe('○○ 칩이 없으면 AI를 못 만든대서');
    expect(pictureNote({ ...page, reasons: {} }, false)).toBe('');
    // 말을 고르기만 하고 글은 적지 않은 종목은 적은 것으로 보지 않는다.
    expect(writtenReasons({ ...page, reasons: { NVDA: { text: '  ', from: ['뉴스'] } } })).toEqual([]);
    // 가장 긴 조각에 적은 글이 없으면 그다음으로 긴 조각의 글이다.
    expect(pictureNote({ ...page, reasons: { [SEC.symbol]: page.reasons[SEC.symbol] } }, false)).toBe('매일 쓰는 폰이라서');
  });
  it('그림을 읽어 주는 글에 떡과 이유, 동그라미가 모두 있고, 이름을 가리면 종목 이름이 어디에도 없다', () => {
    expect(pictureText({ page, days, hideNames: false })).toBe('2027 새해 첫 장 그림. 삼성전자 25%, 엔비디아 45%, 애플 30%. 엔비디아 칩이 없으면 AI를 못 만든대서. 동그라미 친 날: 1월 13일 미국 물가 발표, 2월 7일 설날');
    const hidden = pictureText({ page, days, hideNames: true });
    expect(hidden).toContain('쑥떡 25%, 치자떡 45%, 고구마떡 30%');
    for (const { name } of page.pieces) expect(hidden).not.toContain(name);
    expect(pictureText({ page: { ...BLANK_PAGE, stamped: '2027-01-01' }, days, hideNames: false })).toBe('2027 새해 첫 장 그림');
  });
  // 글자 하나의 폭을 글씨 크기와 같게 본다(한글은 실제로 이보다 좁다). 빈칸은 3분의 1.
  const measureAt = (size: number) => (text: string) => [...text].reduce((sum, letter) => sum + (letter === ' ' ? size / 3 : size), 0);
  it('줄은 띄어쓰기에서 바뀌고 길이가 고르며, 글자를 잃지 않는다', () => {
    const text = '매일 쓰는 폰이고 앞으로도 계속 쓸 것 같아서', lines = balance(text, 200, measureAt(20));
    expect(lines.join(' ')).toBe(text);
    const widths = lines.map(measureAt(20));
    expect(Math.max(...widths)).toBeLessThanOrEqual(200);
    expect(Math.min(...widths) / Math.max(...widths)).toBeGreaterThan(.5);
    // 띄어쓰기가 없는 긴 글은 글자 사이에서 끊는다.
    const long = balance('가'.repeat(45), 200, measureAt(20));
    expect(long.join('')).toBe('가'.repeat(45));
    expect(Math.max(...long.map(line => line.length))).toBeLessThanOrEqual(10);
    // 적은 사람이 줄을 바꾼 곳은 그대로 둔다.
    expect(balance('첫 줄\n둘째 줄', 400, measureAt(20))).toEqual(['첫 줄', '둘째 줄']);
  });
  it('빈자리에 들어가는 가장 큰 글씨를 고르고, 다 못 넣으면 줄임표로 끝낸다', () => {
    expect(fitNote('오래 모으려고', 320, 180, measureAt)).toMatchObject({ size: 27, lines: ['오래 모으려고'] });
    const full = '가나다라 마바사아 '.repeat(13).trim().slice(0, 120), fit = fitNote(full, 320, 180, measureAt);
    expect(fit.lines.length * fit.lead).toBeLessThanOrEqual(180);
    const tight = fitNote(full, 320, 60, measureAt);
    expect(tight.size).toBe(17.5);
    expect(tight.lines.length * tight.lead).toBeLessThanOrEqual(60);
    expect(tight.lines.at(-1)).toMatch(/[^ ]…$/);
    // 자리가 없어도 한 줄은 나온다.
    expect(fitNote(full, 320, 0, measureAt).lines).toHaveLength(1);
  });
});

describe('이 브라우저에 남는 장', () => {
  const box = (fail = false) => { const map = new Map<string, string>(); return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { if (fail) throw new Error('blocked'); map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } }; };
  it('적으면 저장되고, 지우면 남지 않는다', () => {
    const storage = box();
    clearNewYearPage(storage);
    expect(readNewYearPage(storage)).toEqual(BLANK_PAGE);
    updateNewYearPage(page => ({ ...page, pieces: cut([SEC, 60], [NVDA, 40]), reasons: { [SEC.symbol]: { text: '매일 쓰는 폰이라서', from: ['회사·제품'] } }, marks: ['2027-01-13'], stamped: '2026-12-28' }), storage);
    expect(isNewYearSaved()).toBe(true);
    const raw = storage.map.get(newYearKey())!;
    expect(parseNewYearPage(raw)).toEqual(readNewYearPage(storage));
    clearNewYearPage(storage);
    expect(storage.map.size).toBe(0);
    expect(readNewYearPage(storage)).toEqual(BLANK_PAGE);
  });
  it('저장이 막힌 브라우저에서도 보고 있는 동안에는 남고, 저장되지 않았다고 알린다', () => {
    const blocked = box(true);
    clearNewYearPage(blocked);
    updateNewYearPage(page => ({ ...page, marks: ['2027-01-13'] }), blocked);
    expect(readNewYearPage(blocked).marks).toEqual(['2027-01-13']);
    expect(isNewYearSaved()).toBe(false);
    updateNewYearPage(page => ({ ...page, marks: [] }), null);
    expect(isNewYearSaved()).toBe(false);
    clearNewYearPage(null);
  });
  it('저장소를 직접 고친 값과 깨진 값은 버린다', () => {
    const parse = (value: unknown) => parseNewYearPage(JSON.stringify(value));
    for (const raw of [null, '', '{', '[]', '3', 'null']) expect(parseNewYearPage(raw)).toEqual(BLANK_PAGE);
    expect(parse({ pieces: cut([SEC, 60], [NVDA, 30]) }).pieces).toEqual([]);
    expect(parse({ pieces: [...cut([SEC, 50]), ...cut([SEC, 50])] }).pieces).toEqual([]);
    expect(parse({ pieces: [{ ...SEC, pct: 100, rice: 99 }] }).pieces[0].rice).toBe(-1);
    expect(parse({ pieces: [{ symbol: '<b>', name: 'x', pct: 100, rice: 0 }] }).pieces).toEqual([]);
    expect(parse({ marks: ['2027-01-13', '2027-01-13', '2026-12-31', '2027-02-30', 'x', '2027-03-02', '2027-04-01', '2027-05-01'] }).marks).toEqual(['2027-01-13', '2027-03-02', '2027-04-01']);
    const reasons = parse({ reasons: { [SEC.symbol]: { text: '가'.repeat(500), from: ['뉴스', '없는 말'] }, NVDA: { text: '   ', from: [] }, 'bad key': { text: 'x', from: [] } } }).reasons;
    expect(Object.keys(reasons)).toEqual([SEC.symbol]);
    expect(reasons[SEC.symbol]).toEqual({ text: '가'.repeat(120), from: ['뉴스'] });
    expect(parse({ stamped: '2026-12-28' }).stamped).toBe('2026-12-28');
    expect(parse({ stamped: '어제' }).stamped).toBeNull();
  });
  it('종목 메모에 넣겠다고 고른 것은 답할 때까지 남는다', () => {
    const storage = box();
    vi.stubGlobal('localStorage', storage);
    clearNewYearPage();
    askToKeep();
    expect(JSON.parse(storage.map.get(newYearKey())!).keep).toBe(true);
    const before = readNewYearPage();
    askToKeep();
    expect(readNewYearPage()).toBe(before);
    answerKeep();
    expect(JSON.parse(storage.map.get(newYearKey())!).keep).toBe(false);
    clearNewYearPage();
    vi.unstubAllGlobals();
    // 저장소를 고쳐 다른 값을 넣어도 고른 것으로 보지 않는다.
    expect(parseNewYearPage('{"keep":"true"}').keep).toBe(false);
    expect(parseNewYearPage('{"keep":true}').keep).toBe(true);
  });
  it('화면보다 먼저 도는 한 줄은 적어 둔 장이 있을 때만 표시를 남기고, 깨진 값에도 멈추지 않는다', () => {
    const run = (saved: string | null | (() => never)) => {
      const dataset: Record<string, string> = {};
      new Function('localStorage', 'document', NEW_YEAR_HINT)({ getItem: (key: string) => { if (typeof saved === 'function') saved(); return key === newYearKey() ? saved : null; } }, { documentElement: { dataset } });
      return dataset.newYear;
    };
    expect(run(null)).toBeUndefined();
    expect(run('{')).toBeUndefined();
    expect(run(() => { throw new Error('blocked'); })).toBeUndefined();
    expect(run(JSON.stringify({ v: 1, ...BLANK_PAGE }))).toBe('saved');
    expect(run(JSON.stringify({ v: 1, ...BLANK_PAGE, stamped: '2026-12-28' }))).toBe('stamped');
    expect(NEW_YEAR_HINT).not.toContain('<');
  });
  it('홈에는 동그라미 친 날이면 한 해 내내, 아니면 1월까지 도장을 찍지 않은 사람에게만 카드가 나온다', () => {
    const at = (time: string) => Date.parse(`${time}+09:00`), marked: NewYearPage = { ...BLANK_PAGE, marks: ['2027-07-07'], stamped: '2027-01-01' };
    expect(homeCard(BLANK_PAGE, at('2026-12-28T09:00:00'))).toBe('start');
    expect(homeCard({ ...BLANK_PAGE, pieces: cut([SEC, 100]) }, at('2027-01-31T23:00:00'))).toBe('start');
    expect(homeCard(BLANK_PAGE, at('2027-02-01T00:00:00'))).toBeNull();
    expect(homeCard(marked, at('2027-01-05T09:00:00'))).toBeNull();
    expect(homeCard(marked, at('2027-07-07T00:10:00'))).toBe('day');
    expect(homeCard(marked, at('2027-07-06T23:50:00'))).toBeNull();
    expect(homeCard({ ...marked, stamped: null }, at('2027-07-07T12:00:00'))).toBe('day');
  });
  it('하다 만 사람에게 남은 일 가운데 첫 번째를 고른다', () => {
    const pieces = cut([SEC, 60], [NVDA, 40]), marks = ['2027-01-13'], why = (symbol: string, text: string, from: string[] = []) => ({ [symbol]: { text, from } });
    const step = (page: Partial<NewYearPage>) => nextStep({ ...BLANK_PAGE, ...page });
    expect(step({})).toBeNull();
    expect(step({ marks })).toBe('cake');
    expect(step({ pieces })).toBe('reason');
    expect(step({ pieces, marks })).toBe('reason');
    // 빈칸만 적었거나 떡에서 뺀 종목의 이유만 남았으면 아직 적지 않은 것이다.
    expect(step({ pieces, reasons: why('NVDA', '  ') })).toBe('reason');
    expect(step({ pieces, reasons: why('AAPL', '매일 쓰는 폰이라서') })).toBe('reason');
    // 한 종목만 적어도, 글 없이 고르기만 해도 다음으로 넘어간다.
    expect(step({ pieces, reasons: why('NVDA', 'AI 하면 다들 이 회사 얘기를 해서') })).toBe('day');
    expect(step({ pieces, reasons: why('NVDA', '', ['뉴스']) })).toBe('day');
    expect(step({ pieces, reasons: why('NVDA', '', ['뉴스']), marks })).toBe('stamp');
  });
  it('시작 카드의 말은 처음 온 사람, 종목을 담아 둔 사람, 하다 만 사람에게 모두 다르다', () => {
    const lines = [startLine(null, false), startLine(null, true), ...STEPS.map(step => startLine(step, false))];
    expect(new Set(lines).size).toBe(6);
    // 하다 만 사람에게는 계좌에 종목이 있든 없든 남은 일을 말한다. 누르기만 한 사람도 있으므로 적은 것이 있다고 하지 않는다.
    for (const step of STEPS) { expect(startLine(step, true)).toBe(startLine(step, false)); expect(startLine(step, true)).not.toMatch(/적던|적은|이어서/); }
  });
  it('홈의 새해 카드는 1월까지만 건다', () => {
    expect(isNewYearSeason(Date.parse('2026-12-28T09:00:00+09:00'))).toBe(true);
    expect(isNewYearSeason(Date.parse('2027-01-31T23:59:00+09:00'))).toBe(true);
    expect(isNewYearSeason(Date.parse('2027-02-01T00:00:00+09:00'))).toBe(false);
    expect(isNewYearSeason(Date.parse('2026-12-20T00:00:00+09:00'))).toBe(false);
  });
});

describe('새해 첫 장의 말', () => {
  const said = [
    ...Object.values(NEW_YEAR_PAGE).flatMap(value => typeof value === 'string' ? [value] : [value.title, ...value.lead]), ...NEW_YEAR_FAQS.flatMap(item => [item.question, item.answer]),
    ...DAY_KINDS.flatMap(kind => { const { name, note, today, past } = dayText({ kind }); return [name, note, today, past ?? '']; }), ...Object.values(PLAIN_DAY),
    ...EXAMPLE_PICKS.map(pick => forgotHint(pick.symbol)), startLine(null, false), startLine(null, true), ...STEPS.map(step => startLine(step, false)), comesBack([], '2027-01-01'), comesBack(['2027-01-13'], '2027-01-01'),
    ...([-1, 0, 1] as const).flatMap(move => [cut([SEC, 100]), cut([SEC, 45], [NVDA, 55]), cut([SEC, 50], [NVDA, 50])].map(pieces => say(pieces, move))),
  ].join('\n');
  it('사고팔라는 말, 앞날을 짐작하는 말, 잘잘못을 따지는 말이 없다', () => {
    for (const word of ['매수', '매도', '팔아', '팔면', '사세요', '사야', '추천', '목표가', '손절', '익절', '물타기', '저점', '반등', '기회', '비중', '위험', '안전', '분산', '전망', '예상', '확률', '버티', '견디', '축하', '괜찮아요', '때문에', '덕분에', '알려 드려', '알림']) expect(said, word).not.toContain(word);
  });
  it("'장'은 '첫 장'으로만 쓴다. 따로 떼어 쓰면 주식 시장의 장으로 읽힌다", () => {
    const alone = [...said.matchAll(/(\S+)\s장(?=[을이은에도과으의]|[\s.,]|$)/gm)];
    expect(alone.length).toBeGreaterThan(2);
    expect(alone.filter(([, before]) => before !== '첫').map(([text]) => text)).toEqual([]);
  });
});
