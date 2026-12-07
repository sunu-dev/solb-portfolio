import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';
import { readMonthAiCosts } from '@/lib/aiBudgetGuard';
import { buildAiBudgetReport, type AiLedgerRow } from '@/lib/aiBudgetReport';
import { monthStartKstIso } from '@/lib/aiCostProjection';

/**
 * 관리자 — 이번 달 AI 비용과 월 예산 차단 상태 (2026-12-07).
 * 충전 금액을 늘릴 수 없는 상황이라, 얼마를 썼고 언제 멈추는지 한 번에 확인한다. 읽기만 한다.
 */
const headers = { 'Cache-Control': 'private, no-store' };
const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const GET = defineRoute({
  name: '/api/admin/ai-budget',
  auth: 'admin',
  handler: async () => {
    const db = getServiceClient();
    if (!db) return NextResponse.json({ error: 'AI 비용 기록을 읽지 못했어요.' }, { status: 503, headers });
    const monthStart = monthStartKstIso();
    const rows = await readMonthAiCosts<AiLedgerRow>(db, monthStart, 'created_at, feature, provider, estimated_cost_usd, success');
    if (!rows) return NextResponse.json({ error: 'AI 비용 기록을 읽지 못했어요. 예산이 켜져 있으면 AI 요청은 안전하게 멈춰 있어요.' }, { status: 503, headers });
    return NextResponse.json(buildAiBudgetReport(rows, {
      budgetUsd: positive(process.env.AI_MONTHLY_BUDGET_USD, 0),
      stopRatio: positive(process.env.AI_MONTHLY_BUDGET_STOP_RATIO, 0.95),
      monthStart, now: new Date(),
    }), { headers });
  },
});
