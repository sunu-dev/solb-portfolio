import { expect, it } from 'vitest';
import { searchKnownStocks } from '@/config/stockSearchAliases';
import { getSearchTag } from '@/utils/searchAssetClass';
import { detectLeverageProfile } from '@/utils/leverageGuard';

// 2026-12-11 review: "삼전" found nothing, newer ETF brands had no tag, SOXL/TQQQ looked like plain ETFs.
it('finds companies by the short names Korean investors type', () => {
  expect(searchKnownStocks('삼전')[0]?.symbol).toBe('005930.KS');
  expect(searchKnownStocks('하닉')[0]?.symbol).toBe('000660.KS');
  expect(searchKnownStocks('현차')[0]?.symbol).toBe('005380.KS');
});

it('tags newer Korean ETF brands without tagging company names', () => {
  for (const name of ['KIWOOM 미국S&P500', '1Q 미국나스닥100', 'TIME 글로벌AI', 'WON 반도체밸류체인']) expect(getSearchTag('', name)?.label).toBe('ETF');
  expect(getSearchTag('', 'DS단석')).toBeNull();
  expect(getSearchTag('', '삼성전자')).toBeNull();
});

it('recognizes index leverage and inverse funds for the search warning chip', () => {
  expect(detectLeverageProfile('SOXL', 'Direxion Daily Semiconductor Bull 3X Shares')).toMatchObject({ isLeverage: true, isSingle: false });
  expect(detectLeverageProfile('TQQQ', 'ProShares UltraPro QQQ').isLeverage).toBe(true);
  expect(detectLeverageProfile('QQQ', 'Invesco QQQ Trust').isLeverage).toBe(false);
});

it('tags US ETFs from the master list even without an issuer brand in the name', () => {
  for (const [symbol, name] of [['SPY', 'SPDR S&P 500 트러스트'], ['VOO', '뱅가드 S&P 500'], ['QQQ', '인베스코 QQQ 트러스트'], ['SCHD', '슈왑 미국 배당주']]) {
    expect(getSearchTag(symbol, name, true)?.label).toBe('ETF');
    expect(getSearchTag(symbol, name)).toBeNull();
  }
  expect(getSearchTag('AAPL', '애플', false)).toBeNull();
  expect(getSearchTag('580020.KS', '삼성 레버리지 WTI원유 선물 ETN', true)?.label).toBe('ETN');
  expect(getSearchTag('069500.KS', 'KODEX 200', true)?.label).toBe('ETF');
});
