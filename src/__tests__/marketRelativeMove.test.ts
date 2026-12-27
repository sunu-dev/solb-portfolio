import { describe, expect, it } from 'vitest';
import { latestSessionDate, marketBenchmarkFor, relativeMove, relativeMoveCopy } from '@/utils/marketRelativeMove';

const kst = (iso: string) => new Date(`${iso}+09:00`);

describe('같은 시장 지수 고르기', () => {
  it('코스피·코스닥·미국 종목을 구분하고 지수 자체는 비교하지 않는다', () => {
    expect(marketBenchmarkFor('005930.KS')?.key).toBe('코스피');
    expect(marketBenchmarkFor('005930')?.key).toBe('코스피');
    expect(marketBenchmarkFor('036930.KQ')?.key).toBe('코스닥');
    expect(marketBenchmarkFor('NVDA')?.key).toBe('S&P 500');
    expect(marketBenchmarkFor('BRK.B')?.key).toBe('S&P 500');
    expect(marketBenchmarkFor('^KS11')).toBeNull();
    expect(marketBenchmarkFor('')).toBeNull();
  });
});

describe('가장 최근 거래일', () => {
  it('개장 전이면 전 거래일, 개장 후면 오늘', () => {
    expect(latestSessionDate('KR', kst('2026-12-03T08:59:00'))).toBe('2026-12-02');
    expect(latestSessionDate('KR', kst('2026-12-03T09:00:00'))).toBe('2026-12-03');
    // 새해 첫 거래일은 10시에 연다.
    expect(latestSessionDate('KR', kst('2027-01-04T09:30:00'))).toBe('2026-12-30');
    expect(latestSessionDate('KR', kst('2027-01-04T10:00:00'))).toBe('2027-01-04');
  });
  it('주말과 휴장일을 건너뛴다', () => {
    expect(latestSessionDate('KR', kst('2026-12-06T14:00:00'))).toBe('2026-12-04'); // 일요일 → 금요일
    expect(latestSessionDate('KR', kst('2026-12-25T14:00:00'))).toBe('2026-12-24'); // 성탄 휴장
    expect(latestSessionDate('US', new Date('2026-11-26T18:00:00Z'))).toBe('2026-11-25'); // 추수감사절
    expect(latestSessionDate('US', new Date('2026-12-03T15:00:00Z'))).toBe('2026-12-03'); // 뉴욕 10:00
    expect(latestSessionDate('US', new Date('2026-12-03T13:00:00Z'))).toBe('2026-12-02'); // 뉴욕 08:00
  });
  it('휴장일을 확인하지 않은 해는 모른다고 한다', () => {
    expect(latestSessionDate('KR', kst('2029-03-05T14:00:00'))).toBeNull();
  });
});

describe('시장과 비교한 하루 등락', () => {
  const now = kst('2026-12-03T14:00:00');
  const today = kst('2026-12-03T13:59:00');
  it('가장 최근 거래일 시세일 때만 비교한다', () => {
    expect(relativeMove({ symbol: '005930.KS', stockPct: -0.62, stockAt: today, indexPct: 1.22, now })).not.toBeNull();
    expect(relativeMove({ symbol: '005930.KS', stockPct: -0.62, stockAt: kst('2026-12-02T15:30:00'), indexPct: 1.22, now })).toBeNull();
    expect(relativeMove({ symbol: '005930.KS', stockPct: undefined, stockAt: today, indexPct: 1.22, now })).toBeNull();
    expect(relativeMove({ symbol: '005930.KS', stockPct: -0.62, stockAt: today, indexPct: null, now })).toBeNull();
    expect(relativeMove({ symbol: '005930.KS', stockPct: -0.62, stockAt: null, indexPct: 1.22, now })).toBeNull();
  });

  it('반대 방향·차이 큼·비슷함·조용함을 나누고 원인은 말하지 않는다', () => {
    const read = (stockPct: number, indexPct: number) => relativeMove({ symbol: '005930.KS', stockPct, stockAt: today, indexPct, now })!;
    expect(read(-0.62, 1.22).reading).toBe('opposite');
    expect(read(-3.1, -0.7).reading).toBe('apart');
    expect(read(-1.4, -1.1).reading).toBe('together');
    expect(read(0.2, -0.3).reading).toBe('quiet');
    expect(read(0.1, -1.5).reading).toBe('apart'); // 종목이 거의 그대로면 '반대 방향'이라 하지 않는다

    const opposite = relativeMoveCopy(read(-0.62, 1.22), '삼성전자');
    expect(opposite.figures).toBe('삼성전자 −0.62% · 코스피 +1.22%');
    expect(opposite.reading).toBe('시장과 반대 방향으로 움직였어요. 이 회사만의 소식이 있었는지 아래 기사와 공시에서 확인해보세요.');
    expect(relativeMoveCopy(read(-3.1, -0.7), '삼성전자').reading).toBe('코스피보다 등락률이 2.4%포인트 낮았어요. 이 회사만의 소식이 있었는지 아래 기사와 공시에서 확인해보세요.');
    expect(relativeMoveCopy(read(-1.4, -1.1), '삼성전자').reading).toContain('시장 전체와 비슷하게 움직였어요.');
    expect(relativeMoveCopy(read(0.2, -0.3), '삼성전자').reading).toBe('삼성전자도 시장 전체도 크게 움직이지 않았어요.');
    for (const move of [read(-0.62, 1.22), read(-3.1, -0.7), read(-1.4, -1.1), read(0.2, -0.3)]) {
      expect(relativeMoveCopy(move, '삼성전자').reading).not.toMatch(/때문|원인은|사세요|파세요|오를 것|내릴 것/);
    }
  });
});
