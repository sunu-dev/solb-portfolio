import { expect, it } from 'vitest';
import { FORBIDDEN_PHRASES, SAFE_REPLACEMENTS, sanitizeAiOutput } from '@/utils/alertCompliance';
import { GLOBAL_FORECAST_FORBIDDEN } from '../../scripts/macro-copy-policy.mjs';

// 2026-12-09 audit: '100% 보장' was rewritten to '높은 가능성' — a forecast the rules also ban.
it('never rewrites a banned phrase into another banned or forecasting phrase', () => {
  const banned = [...FORBIDDEN_PHRASES, ...GLOBAL_FORECAST_FORBIDDEN];
  for (const [phrase, safe] of Object.entries(SAFE_REPLACEMENTS)) {
    expect(banned.filter(word => safe.includes(word)), `${phrase} → ${safe}`).toEqual([]);
  }
});

it('drops promise and timing sentences instead of softening them', () => {
  const out = sanitizeAiOutput('반도체 수요가 늘었어요. 이 종목은 반드시 오릅니다. 지금이 매수 타이밍이에요. 실적 발표는 다음 달이에요.');
  expect(out.text).toBe('반도체 수요가 늘었어요. 실적 발표는 다음 달이에요.');
  expect(out.dropped).toEqual(expect.arrayContaining(['반드시 오릅니다', '매수 타이밍']));
});
