import { expect, it } from 'vitest';
import { FUNDS, fundComparisonReason, fundDailyExplanation, fundProfile } from '@/lib/fundExploration';

// 2026-12-09 audit: particles after symbols were hard-coded ("3배 반대 방향를", "QQQ은").
it('attaches the right particle to fund symbols and inverse targets', () => {
  const plain = FUNDS.find(fund => !fund.multiple)!;
  const inverse = FUNDS.find(fund => (fund.multiple ?? 0) < 0)!;
  const reason = fundComparisonReason(plain, inverse);
  expect(reason).toContain('반대 방향을 목표로');
  expect(reason).not.toContain('방향를');
  const tqqq = fundProfile('TQQQ')!;
  expect(fundDailyExplanation(tqqq)!.example).toContain('TQQQ는');
  expect(fundDailyExplanation(tqqq)!.period).toContain('TQQQ가');
});
