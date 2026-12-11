import { NextResponse } from 'next/server';
import { defineRoute, POLICIES } from '@/lib/apiRoute';
import { earningsSessionOf, getEarningsEvents } from '@/lib/earningsEvents';
import { withDeadline } from '@/lib/withDeadline';
import type { StockEarningsPayload } from '@/lib/stockEarningsSchedule';

/**
 * 종목 상세의 "다음 실적 발표" — 한 종목의 실적 일정만 돌려준다.
 * 경제 일정(/api/economic-events)과 같은 getEarningsEvents(15분 서버 캐시)를 쓰고, 화면 판단(다음/최근)은 클라이언트가 현재 시각으로 한다.
 * 국내 종목은 아직 공급원이 없어(OpenDART 연결 전) 빈 목록을 돌려준다.
 */
export const maxDuration = 15;
export const GET = defineRoute({ name: '/api/stock-earnings', auth: 'public', rateLimit: POLICIES.general, deferLog: true, handler: async ({ req }) => {
  const symbol = (req.nextUrl.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.-]{0,14}$/.test(symbol)) return NextResponse.json({ error: '종목을 확인해주세요.' }, { status: 400 });
  const checkedAt = new Date().toISOString();
  const empty = (status: number) => NextResponse.json({ symbol, events: [], checkedAt } satisfies StockEarningsPayload, { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (/\.K[SQ]$|^\d{6}$/.test(symbol) || !/^[A-Z]/.test(symbol)) return empty(200);
  const from = new Date(Date.now() - 130 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 130 * 86400000).toISOString().slice(0, 10);
  try {
    const events = await withDeadline(getEarningsEvents(symbol, from, to), 5500);
    const payload: StockEarningsPayload = {
      symbol,
      checkedAt,
      events: events.map(event => ({
        date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(event.at)),
        session: earningsSessionOf(event),
        at: event.at,
        reported: !!event.result,
      })),
    };
    // 빈 응답을 CDN에 남기지 않는다(feedback_empty_api_no_store).
    return NextResponse.json(payload, { headers: { 'Cache-Control': payload.events.length ? 'public, s-maxage=1800, stale-while-revalidate=1800' : 'private, no-store' } });
  } catch {
    return empty(502);
  }
} });
