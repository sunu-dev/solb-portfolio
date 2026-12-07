import { evaluateAiBudget, type AiBudgetStatus } from './aiBudgetGuard';
import { projectAiMonthlyCost, type AiCostProjection } from './aiCostProjection';

/**
 * Admin AI spending report (2026-12-07). Answers "how much have we spent and how close is the stop?"
 * The ledger holds server estimates; the Anthropic/Google bills are the final word.
 */
export interface AiLedgerRow { created_at: string; feature: string | null; provider: string | null; estimated_cost_usd: number | string | null; success: boolean | null }
export interface AiBudgetReport {
  budget: AiBudgetStatus;
  monthStart: string;
  month: { calls: number; failedCalls: number; usd: number; byFeature: { feature: string; calls: number; usd: number }[]; byProvider: { provider: string; calls: number; usd: number }[] };
  last7Days: { day: string; calls: number; usd: number }[];
  projection: AiCostProjection;
  notes: string[];
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;
// A row with an unreadable time still counts toward the month, just not toward a day.
const kstDay = (iso: string) => { const at = Date.parse(iso); return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 10) : ''; };

export function buildAiBudgetReport(rows: AiLedgerRow[], options: { budgetUsd: number; stopRatio: number; monthStart: string; now: Date }): AiBudgetReport {
  const cost = (row: AiLedgerRow) => Number(row.estimated_cost_usd) || 0;
  const usd = rows.reduce((sum, row) => sum + cost(row), 0);
  const group = (key: (row: AiLedgerRow) => string) => {
    const map = new Map<string, { calls: number; usd: number }>();
    for (const row of rows) {
      const item = map.get(key(row)) ?? { calls: 0, usd: 0 };
      item.calls++; item.usd += cost(row); map.set(key(row), item);
    }
    return [...map].map(([name, item]) => ({ name, calls: item.calls, usd: round(item.usd) })).sort((a, b) => b.usd - a.usd);
  };
  const days = new Map<string, { calls: number; usd: number }>();
  const today = kstDay(options.now.toISOString());
  for (let back = 6; back >= 0; back--) days.set(kstDay(new Date(Date.parse(`${today}T00:00:00+09:00`) - back * 86_400_000 + 3_600_000).toISOString()), { calls: 0, usd: 0 });
  for (const row of rows) {
    const item = days.get(kstDay(row.created_at));
    if (item) { item.calls++; item.usd += cost(row); }
  }
  const budget = evaluateAiBudget(options.budgetUsd, usd, options.stopRatio);
  return {
    budget,
    monthStart: options.monthStart,
    month: {
      calls: rows.length, failedCalls: rows.filter(row => row.success === false).length, usd: round(usd),
      byFeature: group(row => row.feature || 'unknown').map(({ name, ...rest }) => ({ feature: name, ...rest })),
      byProvider: group(row => row.provider || 'unknown').map(({ name, ...rest }) => ({ provider: name, ...rest })),
    },
    last7Days: [...days].map(([day, item]) => ({ day, calls: item.calls, usd: round(item.usd) })),
    projection: projectAiMonthlyCost({ monthSpentUsd: usd, monthCalls: rows.length, budgetStopAtUsd: budget.enabled ? budget.stopAtUsd : undefined, now: options.now }),
    notes: [
      budget.enabled
        ? `이번 달(한국 시간 기준) 추정 비용이 $${budget.stopAtUsd.toFixed(2)}에 이르면 질문·AI 촉·캡처·종목 요약을 멈춰요.`
        : 'AI_MONTHLY_BUDGET_USD가 설정되지 않아 월 예산 차단이 꺼져 있어요.',
      '비용은 서버가 토큰 수로 계산한 추정치예요. 실제 청구는 Anthropic·Google 콘솔이 기준이에요.',
      '기업 설명·시장 원인 배경 작업은 DB의 별도 한도(market_cause 예산)를 써요. 로컬 시험 호출은 이 기록에 들어가지 않아요.',
    ],
  };
}
