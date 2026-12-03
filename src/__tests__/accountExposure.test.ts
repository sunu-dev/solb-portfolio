import { describe, expect, it } from 'vitest';
import { computeAccountExposure, exposureFacts, exposureHeadline, exposureTakeaway, looksLikeFund } from '@/utils/accountExposure';

// 원화 평가액 기준: 삼성전자 2,000,000 · SPY 4,100,000 · 애플 3,900,000 = 10,000,000
const mixed = [
  { symbol: '005930.KS', value: 2_000_000, shares: 10 },
  { symbol: 'SPY', value: 4_100_000, shares: 5 },
  { symbol: 'AAPL', value: 3_900_000, shares: 12 },
];

describe('내 계좌가 무엇에 크게 움직이는지', () => {
  it('가장 큰 종목 비중과 달러 자산 비중을 원화 평가액으로 계산한다', () => {
    const exposure = computeAccountExposure(mixed)!;
    expect(exposure.holdingCount).toBe(3);
    expect(exposure.totalKrw).toBe(10_000_000);
    expect(exposure.top).toMatchObject({ symbol: 'SPY', name: 'S&P500ETF', isFund: true });
    expect(exposure.top.weightPct).toBeCloseTo(41, 5);
    expect(exposure.usd.pct).toBeCloseTo(80, 5);
    expect(exposure.usd.valueKrw).toBe(8_000_000);
  });

  it('홈 한 줄은 숫자 뒤에 그래서 무슨 뜻인지를 산수로만 말한다', () => {
    const exposure = computeAccountExposure(mixed)!;
    expect(exposureHeadline(exposure)).toBe('S&P500ETF 41%');
    expect(exposureTakeaway(exposure)).toBe('가장 큰 종목이 10% 움직이면 계좌 전체는 약 4.1% 움직여요. 달러 자산이 80%라 환율에도 함께 움직여요.');
    // 방향·권유·용어 없음
    expect(exposureTakeaway(exposure)).not.toMatch(/HHI|분산 필요|위험|줄이|늘리|사세요|파세요|오를|내릴/);
  });

  it('상세에서는 환율 1%가 원화로 얼마인지와 ETF는 한 회사와 다르다는 점을 알려준다', () => {
    const [top, dollar] = exposureFacts(computeAccountExposure(mixed)!);
    expect(top).toMatchObject({ title: '가장 큰 종목', value: 'S&P500ETF 41%' });
    expect(top.description).toContain('이 종목이 10% 움직이면 계좌 전체는 약 4.1% 움직여요.');
    expect(top.description).toContain('여러 종목을 담은 ETF라 한 회사에 41%를 둔 것과는 달라요.');
    expect(dollar).toMatchObject({ title: '달러 자산', value: '80%' });
    expect(dollar.description).toContain('환율이 1% 오르면 원화 평가액이 약 8만원 늘고, 1% 내리면 그만큼 줄어요.');
    expect(dollar.description).toContain('주가는 그대로라고 보고 계산했어요.');
  });

  it("'약'을 붙인 환율 금액은 원 단위까지 늘어놓지 않는다", () => {
    const exposure = computeAccountExposure([{ symbol: 'SPY', value: 5_259_400 }, { symbol: '005930.KS', value: 1_000_000 }])!;
    expect(exposureFacts(exposure)[1].description).toContain('약 5만 2,600원 늘고');
  });

  it('여러 계좌에 나눠 가진 같은 종목은 합쳐서 본다', () => {
    const exposure = computeAccountExposure([
      { symbol: '005930', value: 3_000_000 }, { symbol: '005930.KS', value: 3_000_000 }, { symbol: '000660.KS', value: 4_000_000 },
    ])!;
    expect(exposure.holdingCount).toBe(2);
    expect(exposure.top.name).toBe('삼성전자');
    expect(exposure.top.weightPct).toBeCloseTo(60, 5);
    expect(exposure.top.isFund).toBe(false);
  });

  it('한 종목뿐이거나 달러 자산이 없으면 그 사실대로 말한다', () => {
    const single = computeAccountExposure([{ symbol: '005930.KS', value: 1_000_000 }])!;
    expect(exposureTakeaway(single)).toBe('한 종목만 담고 있어서 이 종목의 움직임이 곧 계좌의 움직임이에요.');
    const [top, dollar] = exposureFacts(single);
    expect(top.value).toBe('삼성전자 100%');
    expect(top.description).not.toContain('10% 움직이면');
    expect(dollar).toMatchObject({ value: '없어요' });
    expect(dollar.description).toContain('모두 원화로 거래되는 자산이에요.');
  });

  it('달러 자산이 적으면 홈 한 줄에서는 환율 이야기를 꺼내지 않는다', () => {
    const exposure = computeAccountExposure([{ symbol: '005930.KS', value: 9_000_000 }, { symbol: 'AAPL', value: 1_000_000 }])!;
    expect(exposureTakeaway(exposure)).toBe('가장 큰 종목이 10% 움직이면 계좌 전체는 약 9% 움직여요.');
  });

  it('금액을 모르는 보유가 하나라도 있으면 비중을 만들지 않는다', () => {
    expect(computeAccountExposure([])).toBeNull();
    expect(computeAccountExposure([{ symbol: 'AAPL', value: 0, shares: 3 }, { symbol: '005930.KS', value: 1_000_000, shares: 1 }])).toBeNull();
    expect(computeAccountExposure([{ symbol: 'AAPL', value: Number.NaN }])).toBeNull();
    // 수량 0(관심만 둔 행)은 무시한다
    expect(computeAccountExposure([{ symbol: 'AAPL', value: 0, shares: 0 }, { symbol: '005930.KS', value: 1_000_000, shares: 1 }])?.holdingCount).toBe(1);
  });

  it('ETF는 이름으로 알아보고 일반 주식은 ETF로 보지 않는다', () => {
    expect(looksLikeFund('SPY')).toBe(true);
    expect(looksLikeFund('069500.KS', 'KODEX 200')).toBe(true);
    expect(looksLikeFund('005930.KS', '삼성전자')).toBe(false);
    expect(looksLikeFund('AAPL')).toBe(false);
    expect(looksLikeFund('SOLV', 'Solventum')).toBe(false);
  });
});
