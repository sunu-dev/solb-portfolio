import { configDefaults, defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    // Vercel은 시험도 운영 모드(NODE_ENV=production)로 돌린다. 시험 모드에서만 통과하는 시험이 배포에서야 실패해(2026-12-26), prebuild도 운영 모드로 돌려 로컬 npm run build에서 먼저 드러나게 한다.
    // 운영 빌드 서버에는 실제 투자 기록 열쇠가 있다. 시험은 그 값을 쓰지 않고, 있고 없음에 결과가 달라지지 않게 비워 둔다(2026-12-23 배포 실패).
    env: { PORTFOLIO_DATA_KEY_CURRENT: '', PORTFOLIO_DATA_KEY: '', PORTFOLIO_DATA_KEY_PREVIOUS: '' },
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
