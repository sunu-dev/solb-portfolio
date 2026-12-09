import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { runBusinessRecheck } from '@/lib/companyBusiness/recheck';
import { createBusinessRecheckPort } from '@/lib/companyBusiness/store';
import { checkSecAnnualFiling } from '@/lib/companyBusiness/sources';

/**
 * 공개된 기업 설명의 원문 재확인 — 매일 UTC 15:40 (KST 00:40), vercel.json crons.
 * 확인이 가장 오래된 미국 기업 100곳의 SEC 제출 목록(JSON)만 1.1초 간격으로 한 번씩 받는다. 모델 호출·본문 다운로드 없음.
 * 최신 연차보고서가 그대로면 확인 시각만 갱신하고, 더 새 연차보고서가 있으면 공개를 내리고 대기열로 되돌린다.
 * 국내(DART)는 아직 재확인하지 않는다(14일 뒤 자동 보류).
 */
export const maxDuration = 240;
export const GET = defineRoute({ name: '/api/cron/company-business-recheck', auth: 'cron', rateLimit: false,
  handler: async () => {
    const result = await runBusinessRecheck({ port: createBusinessRecheckPort(), limit: 100, deadlineMs: 180_000,
      latestAnnual: (symbol, issuerId) => checkSecAnnualFiling(symbol, issuerId) });
    const nothingDone = result.failed > 0 && result.confirmed + result.withdrawn === 0;
    return NextResponse.json(result, { status: nothingDone ? 503 : 200, headers: { 'Cache-Control': 'no-store' } });
  },
});
