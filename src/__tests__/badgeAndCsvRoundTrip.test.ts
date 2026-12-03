import { describe, expect, it } from 'vitest';
import type { PortfolioStocks, StockItem } from '@/config/constants';
import { badgeHoldingProgress } from '@/utils/badgeProgress';
import { buildPortfolioCsv } from '@/utils/portfolioExport';
import { applyPortfolioCsvImport, parsePortfolioImportCsv, reconcilePortfolioCsvImport } from '@/utils/portfolioCsvImport';

const EMPTY: PortfolioStocks = { investing: [], watching: [], sold: [] };
const fxQuotes = (extra: Record<string, unknown>) => ({ 'USD/KRW': { value: 1450, change: 0, changePercent: 0 }, ...extra });

describe('성취 배지의 종목·수익 조건', () => {
  it('샘플(demo) 보유로는 배지가 열리지 않는다', () => {
    const stocks: PortfolioStocks = {
      investing: [{ symbol: 'AAPL', avgCost: 100, shares: 2, targetReturn: 10, demo: true }],
      watching: [{ symbol: 'NVDA', avgCost: 0, shares: 0, targetReturn: 0, demo: true }], sold: [],
    };
    expect(badgeHoldingProgress(stocks, fxQuotes({ AAPL: { c: 200 } }))).toEqual({ totalStocks: 0, profitCount: 0, allProfit: false, targetHit: false });
  });
  it('원화로 기록한 미국 종목은 오늘 환율로 계산한다 (현재가 달러와 평단 원을 바로 비교하지 않는다)', () => {
    // 평단 280,000원, 현재 $200 × 1,450원 = 290,000원 → 이익. 예전 방식(200 > 280,000)은 손실로 판정했다.
    const stocks: PortfolioStocks = { investing: [{ symbol: 'AAPL', avgCost: 280_000, shares: 1, targetReturn: 3, currency: 'KRW', broker: 'toss' }], watching: [], sold: [] };
    expect(badgeHoldingProgress(stocks, fxQuotes({ AAPL: { c: 200 } }))).toEqual({ totalStocks: 1, profitCount: 1, allProfit: true, targetHit: true });
    // 환율을 모르면 이익으로 세지 않는다.
    expect(badgeHoldingProgress(stocks, { AAPL: { c: 200 } })).toMatchObject({ profitCount: 0, allProfit: false });
  });
  it('시세가 없으면 계산하지 않고, 한 종목이라도 모르면 전 종목 이익이 아니다', () => {
    const stocks: PortfolioStocks = { investing: [
      { symbol: '005930.KS', avgCost: 70_000, shares: 1, targetReturn: 0 },
      { symbol: '000660.KS', avgCost: 100_000, shares: 1, targetReturn: 0 },
    ], watching: [], sold: [] };
    expect(badgeHoldingProgress(stocks, { '005930.KS': { c: 80_000 } })).toEqual({ totalStocks: 2, profitCount: 1, allProfit: false, targetHit: false });
  });
});

describe('CSV 내보내기 → 가져오기 왕복', () => {
  const original: StockItem[] = [
    {
      symbol: 'AAPL', name: '애플', currency: 'USD', avgCost: 190.5, shares: 2, targetReturn: 15, purchaseRate: 1200,
      purchaseDate: '2026-03-04', targetSell: 260, stopLoss: 150, stopLossPct: 12, targetProfitKRW: 300_000, buyZones: [170, 160],
      broker: 'toss', notes: [{ date: '2026-03-04_ab12', emoji: '🌱', text: 'HBM 공급이 늘어날 것 같아서 | 처음 샀어요' }],
    },
    { symbol: 'NVDA', name: '엔비디아', currency: 'KRW', avgCost: 250_000, shares: 3, targetReturn: 0, purchaseRate: 0, broker: 'toss' },
  ];

  const roundTrip = (stocks: PortfolioStocks) => {
    const parsed = parsePortfolioImportCsv(buildPortfolioCsv(stocks));
    const rows = reconcilePortfolioCsvImport(parsed.rows, EMPTY, '');
    return { parsed, result: applyPortfolioCsvImport(EMPTY, rows, new Set(rows.map(row => row.inputIndex))) };
  };

  it('매수 환율·목표 수익률·메모·목표가·손절·매수일·통화를 그대로 되살린다', () => {
    const { result } = roundTrip({ investing: original, watching: [], sold: [] });
    expect(result.summary.added).toBe(2);
    const [apple, nvidia] = result.stocks.investing;
    expect(apple).toMatchObject({
      symbol: 'AAPL', currency: 'USD', avgCost: 190.5, shares: 2, targetReturn: 15, purchaseRate: 1200,
      purchaseDate: '2026-03-04', targetSell: 260, stopLoss: 150, stopLossPct: 12, targetProfitKRW: 300_000, buyZones: [170, 160], broker: 'toss',
    });
    expect(apple.notes).toEqual(original[0].notes);
    // 원화로 기록한 미국 종목은 원화 평단 그대로(예전에는 달러로 읽혔다).
    expect(nvidia).toMatchObject({ symbol: 'NVDA', currency: 'KRW', avgCost: 250_000, targetReturn: 0 });
  });

  it('예전 CSV(추가 열 없음)도 읽고, 메모 내용은 읽는 열에서 되살린다', () => {
    const legacy = [
      '구분,종목코드,종목명,증권사,수량,평균단가,매수시환율,사용자설정목표수익률,메모',
      '보유,AAPL,애플,토스증권,2,190.5,1200,15,2026-03-04_ab12 🌱 처음 샀어요 | 2026-05-01 📉 조금 더 지켜봐요',
    ].join('\n');
    const parsed = parsePortfolioImportCsv(legacy);
    const rows = reconcilePortfolioCsvImport(parsed.rows, EMPTY, '');
    const stock = applyPortfolioCsvImport(EMPTY, rows, new Set([0])).stocks.investing[0];
    expect(stock).toMatchObject({ purchaseRate: 1200, targetReturn: 15 });
    expect(stock.notes?.map(note => note.text)).toEqual(['처음 샀어요', '조금 더 지켜봐요']);
    expect(parsed.notCarried.join(' ')).toContain('목표가·손절가·관심 매수가는 이 파일에 없어');
  });

  it('필수 열만 있는 파일은 무엇이 옮겨지지 않는지 먼저 알려준다', () => {
    const parsed = parsePortfolioImportCsv('종목코드,수량,평균단가,증권사\nAAPL,2,190.5,토스증권');
    expect(parsed.notCarried[0]).toContain('매수 시 환율 열이 없어요');
    expect(parsed.notCarried.join(' ')).toContain('정리(매도 완료) 종목');
  });

  it('손상된 주비데이터 열은 그 열만 빼고 가져온다', () => {
    const csv = buildPortfolioCsv({ investing: [original[0]], watching: [], sold: [] }).replace('"{""purchaseDate', '"{broken');
    const parsed = parsePortfolioImportCsv(csv);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues.some(issue => issue.message.includes('주비데이터'))).toBe(true);
  });
});
