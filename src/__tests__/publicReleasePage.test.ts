import { describe, expect, it, vi } from 'vitest';
import snapshot from '@/data/economic-schedule.json';
import type { EconomicEvent } from '@/lib/economicEvents';
import { RELEASE_KIND, RELEASE_SLUGS, shiftMonth } from '@/lib/publicCalendar';

vi.mock('@/lib/economicFeed', () => ({ getEconomicFeed: vi.fn(), getMacroHistory: vi.fn(), getBokBaseRates: vi.fn(), getReleaseSchedule: vi.fn() }));
const { buildReleasePage, buildYearPage, jobsChange, rateChange } = await import('@/lib/publicCalendarData');

const events = snapshot.events as EconomicEvent[];
const NOW = Date.parse('2026-12-27T18:00:00+09:00');
const empty = { events, payrolls: new Map<string, number>(), series: new Map<string, number>(), rates: [] as [string, number][], warnings: [] as string[], now: NOW };
const withResult = (key: string, actual: string, previous?: string) =>
  events.map(event => event.key === key ? { ...event, result: { headline: '', actual, previous, sourceUrl: event.sourceUrl } } : event);
const indexSeries = (last: string, values: number[]) => new Map(values.map((value, i) => [`${shiftMonth(last, i - values.length + 1)}-01`, value]));

describe('발표 일정 화면의 자료', () => {
  it('다섯 주제 모두 2027년 한 해 일정이 저장된 목록만으로 채워진다', () => {
    for (const slug of RELEASE_SLUGS) {
      const page = buildReleasePage(slug, empty);
      expect(page.year, slug).toBe(2027);
      expect(page.rows.filter(row => row.at.startsWith('2027') || row.at.startsWith('2026-12-31')).length, slug).toBe(RELEASE_KIND[slug] === 'fomc' || RELEASE_KIND[slug] === 'bok' ? 8 : 12);
      expect(page.rows.map(row => Date.parse(row.at)), slug).toEqual(page.rows.map(row => Date.parse(row.at)).toSorted((a, b) => a - b));
      expect(page.next, slug).toBe(0);
      expect(page.latest, slug).toBeNull();
      expect(page.trend, slug).toBeNull();
    }
  });

  it('FOMC는 미국 회의 날짜와 점도표가 나오는 회의를 함께 보인다', () => {
    const { rows } = buildReleasePage('fomc', empty);
    expect(rows[0]).toMatchObject({ day: '1월 28일 (목)', time: '새벽 4시', subject: '1월 26~27일' });
    expect(rows.filter(row => row.mark === '점도표').map(row => row.subject)).toEqual(['3월 16~17일', '6월 8~9일', '9월 14~15일', '11월 16~17일']);
  });

  it('시각이 지났는데 결과를 못 읽었으면 결과를 지어내지 않고 원문을 연다', () => {
    const now = Date.parse('2027-01-28T05:00:00+09:00');
    const [first, second] = buildReleasePage('fomc', { ...empty, now }).rows;
    expect(first.result).toBeUndefined();
    expect(first).toMatchObject({ come: true, sourceUrl: expect.stringMatching(/^https:\/\//) });
    expect(second).toMatchObject({ come: false });
  });

  it('공식 일정을 못 읽은 때에는 저장한 목록을 확인한 날을 적는다', () => {
    const later = Date.parse('2027-02-10T12:00:00+09:00');
    expect(buildReleasePage('fomc', { ...empty, now: later }).checkedOn).toBe('2027년 2월 10일');
    expect(buildReleasePage('fomc', { ...empty, now: later, warnings: ['연준 일정을 새로 확인하지 못했어요.'] }).checkedOn).toBe('2026년 12월 27일');
  });

  it('모아 보기 화면은 날이 지나도 목록을 실제로 확인한 날을 적는다', () => {
    expect(buildYearPage(events, Date.parse('2027-02-10T12:00:00+09:00')).checkedOn).toBe('2026년 12월 27일');
  });
});

describe('가장 최근 결과의 뜻', () => {
  const cpi = events.filter(event => event.kind === 'cpi' && Date.parse(event.at) < NOW).at(-1)!;

  it('물가는 비교할 수 있는 바로 앞 달과 견주고, 느려진 것을 내려간 것으로 말하지 않는다', () => {
    // 25개월: 앞 12개월은 100, 뒤로 갈수록 1년 전보다 오른 비율이 정해진 값이 되게 한다. 한 달은 비운다.
    const series = indexSeries(cpi.period!, [...Array<number>(12).fill(100), ...Array<number>(10).fill(103), 104, 999, 103.5]);
    series.delete(`${shiftMonth(cpi.period!, -1)}-01`);
    const page = buildReleasePage('us-cpi', { ...empty, events: withResult(cpi.key, '3.5%'), series });
    expect(page.latest?.value).toBe('3.5%');
    expect(page.latest?.meaning).toMatch(/\(4\.0%\)보다 오르는 속도가 느려졌어요\. 물가가 내려갔다는 뜻은 아니에요\.$/);
    expect(page.missing).toHaveLength(1);
  });

  it('금리는 지난 결정과 견준다', () => {
    const fomc = events.filter(event => event.kind === 'fomc' && Date.parse(event.at) < NOW).at(-1)!;
    const read = (actual: string, previous: string) => buildReleasePage('fomc', { ...empty, events: withResult(fomc.key, actual, previous) }).latest?.meaning;
    expect(read('4.00~4.25%', '3.75~4.00%')).toBe('지난 결정보다 0.25%포인트 올렸어요.');
    expect(read('3.50~3.75%', '3.75~4.00%')).toBe('지난 결정보다 0.25%포인트 내렸어요.');
    expect(read('3.75~4.00%', '3.75~4.00%')).toBe('지난 결정과 같아요.');
  });

  it('금통위는 바뀐 기록이 아직 없을 수 있는 사흘 동안 그대로라고 말하지 않는다', () => {
    const day = '2027-01-14', rates: [string, number][] = [['2026-08-27', 3.0], ['2026-11-26', 3.25]];
    const at = (now: string, changes = rates) => buildReleasePage('bok', { ...empty, rates: changes, now: Date.parse(now) }).rows.find(row => row.at.startsWith(day))!;
    expect(at(`${day}T12:00:00+09:00`).result).toBeUndefined();
    expect(at('2027-01-18T12:00:00+09:00').result).toEqual({ main: '3.25%', sub: '그대로' });
    expect(at(`${day}T12:00:00+09:00`, [...rates, [day, 3.5]]).result).toEqual({ main: '3.50%', sub: '0.25%포인트 올림' });
  });

  it('일자리 수와 금리 차이를 읽기 쉬운 말로 적는다', () => {
    expect([jobsChange(119), jobsChange(-6), jobsChange(50), jobsChange(0.2)]).toEqual(['일자리 11.9만 개 증가', '일자리 6천 개 감소', '일자리 5만 개 증가', '일자리 수는 거의 그대로']);
    expect([rateChange(3.25, 3), rateChange(3, 3.25), rateChange(3, 3), rateChange(3, null)]).toEqual(['0.25%포인트 올림', '0.25%포인트 내림', '그대로', undefined]);
  });
});

describe('한 해 모아 보기', () => {
  const page = buildYearPage(events, NOW);

  it('올해 남은 일정 뒤에 다음 해 일정이 날짜순으로 이어진다', () => {
    expect(page.year).toBe(2027);
    expect(page.entries[0].date >= '2026-12-27').toBe(true);
    const times = page.entries.map(entry => Date.parse(entry.at));
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(new Set(page.entries.map(entry => entry.key)).size).toBe(page.entries.length);
  });

  it('새해 늦은 개장과 양쪽 휴장일이 들어 있다', () => {
    const labels = page.entries.filter(entry => entry.date === '2027-01-01' || entry.date === '2027-01-04').map(entry => entry.label);
    expect(labels).toEqual(expect.arrayContaining(['한국 휴장 · 신정', '미국 휴장 · 신정']));
    expect(labels.some(label => label.startsWith('한국 늦은 개장'))).toBe(true);
    for (const slug of RELEASE_SLUGS) expect(page.topics[slug].length, slug).toBeGreaterThanOrEqual(8);
  });
});
