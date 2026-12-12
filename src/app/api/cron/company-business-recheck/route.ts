import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { runDailyBusinessRecheck } from '@/lib/companyBusiness/recheckCron';
import { createBusinessRecheckPort } from '@/lib/companyBusiness/store';
import { checkDartAnnualFiling, checkSecAnnualFiling } from '@/lib/companyBusiness/sources';

/**
 * 공개된 기업 설명의 원문 재확인 — 매일 UTC 15:40 (KST 00:40), vercel.json crons.
 * 미국: 확인이 가장 오래된 100곳의 SEC 제출 목록(JSON)을 1.1초 간격으로 한 번씩 받는다.
 * 국내: 확인이 가장 오래된 100곳의 OpenDART 공시 목록(list.json, 사업보고서 최종본)을 1.1초 간격으로 한 번씩 받는다.
 * 두 출처는 서로 다른 서버라 동시에 돌리고, 각각 180초 안에서 멈춘다. 모델 호출·본문 다운로드 없음.
 * 최신 연차보고서(사업보고서)가 그대로면 확인 시각만 갱신하고, 더 새 보고서가 있으면 공개를 내리고 대기열로 되돌린다.
 * OpenDART 키가 없으면 국내는 건너뛰고 로그를 남긴다(확인 시각을 갱신하지 않으므로 마지막 확인 14일 뒤 자동 보류).
 * 국내 목록 함수는 migration 20261212000100_company_business_dart_recheck.sql 이 필요하다.
 */
export const maxDuration = 240;
export const GET = defineRoute({ name: '/api/cron/company-business-recheck', auth: 'cron', rateLimit: false,
  handler: async () => {
    const { status, body } = await runDailyBusinessRecheck({ port: createBusinessRecheckPort,
      sec: (symbol, issuerId) => checkSecAnnualFiling(symbol, issuerId),
      dart: (symbol, issuerId, key) => checkDartAnnualFiling(symbol, issuerId, key) });
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  },
});
