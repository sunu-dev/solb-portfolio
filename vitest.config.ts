import { configDefaults, defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    // Independent Node test runner; never mix the quality service into app tests.
    exclude: [...configDefaults.exclude, 'quality-lab/**', 'artifacts/**', 'scripts/market-cause-health.test.cjs',
      // 설명 전수 점검은 CPU를 20~30초씩 써서 함께 돌면 다른 시험의 준비 단계가 시간 초과로 실패한다(2026-12-14).
      // prebuild는 npm test 다음에 test:explanations로 따로 돌린다.
      ...(process.env.EXPLANATION_AUDIT_RUN ? [] : ['src/__tests__/explanationGraphAudit.test.ts', 'src/__tests__/fundGraphAudit.test.ts'])],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
