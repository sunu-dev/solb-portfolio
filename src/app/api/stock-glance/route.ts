import { NextResponse } from 'next/server';
import { defineRoute, POLICIES } from '@/lib/apiRoute';
import { GLANCE_SYMBOL } from '@/lib/stockGlance';
import { loadStockGlance } from '@/lib/stockGlanceServer';

/**
 * 소개 화면 "내 종목 골라 보기"의 종목 한 장 — 시세·검수된 회사 설명 첫 문장·최근 3일 기사 3개(제목에 적힌 사전 용어)·
 * 실적 일정을 한 번에 돌려준다. 종목별로 CDN에 5분 두어, 같은 종목을 여러 사람이 골라도 공급원 호출은 늘지 않는다.
 * 시세가 없으면 남기지 않는다(feedback_empty_api_no_store).
 */
export const maxDuration = 15;
export const GET = defineRoute({ name: '/api/stock-glance', auth: 'public', rateLimit: POLICIES.general, deferLog: true, handler: async ({ req }) => {
  const symbol = (req.nextUrl.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!GLANCE_SYMBOL.test(symbol)) return NextResponse.json({ error: '종목을 확인해주세요.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const glance = await loadStockGlance(symbol);
  return NextResponse.json(glance, {
    headers: { 'Cache-Control': glance.quote ? 'public, s-maxage=300, stale-while-revalidate=600' : 'private, no-store' },
  });
} });
