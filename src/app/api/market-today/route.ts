import { NextResponse } from 'next/server';
import { defineRoute, POLICIES } from '@/lib/apiRoute';
import { readMarketWatch } from '@/lib/marketWatchStore';
import { pickMarketToday } from '@/lib/marketToday';
import { withDeadline } from '@/lib/withDeadline';

/**
 * 소개 화면의 "오늘 시장" 카드 — 한국·미국 시장마다 가장 최근 거래일의 흐름 한 줄(제목·숫자 요약)만 돌려준다.
 * 시장 소식은 수집 주기(분 단위)로만 바뀌므로 CDN에 5분 두고, 비어 있으면 남기지 않는다(feedback_empty_api_no_store).
 */
export const maxDuration = 15;
export const GET = defineRoute({ name: '/api/market-today', auth: 'public', rateLimit: POLICIES.general, deferLog: true, handler: async () => {
  try {
    const feed = await withDeadline(readMarketWatch(), 8000);
    const items = pickMarketToday(feed.briefs ?? []);
    return NextResponse.json({ items, servedAt: feed.servedAt }, {
      headers: { 'Cache-Control': items.length ? 'public, s-maxage=300, stale-while-revalidate=600' : 'private, no-store' },
    });
  } catch {
    return NextResponse.json({ items: [], error: '오늘 시장 소식을 불러오지 못했어요.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
} });
