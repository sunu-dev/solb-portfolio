import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { readMarketWatch } from '@/lib/marketWatchStore';
import { marketWatchCacheControl, publicWatchEvent } from '@/lib/marketWatch';
import { readOfficialPolicies } from '@/lib/marketCause/officialPublication';
import { readCompanyExplanations } from '@/lib/marketCause/companyPublication';
import { attachCompanyExplanations } from '@/lib/marketCause/explanationEngine';
import { failureReason } from '@/lib/secondTry';
import { withDeadline } from '@/lib/withDeadline';

export const GET = defineRoute({ name: '/api/market-watch', auth: 'public', deferLog: true, handler: async () => {
  try {
    // Every read is bounded: one hung read must not hold the request (p99 17s, one 67-minute hang on 2026-12-08).
    // 브라우저는 한 번에 12초를 기다린다(useMarketWatch.ts). 호출 수를 세는 1초까지 더해 그 안에 답한다.
    let partial = false;
    const extra = <T>(work: Promise<T>, none: T) => withDeadline(work, 4_000).catch(error => {
      partial = true;
      console.error('[market-watch] sent without an extra:', failureReason(error));
      return none;
    });
    const [feed, officialPolicies, companies] = await Promise.all([
      withDeadline(readMarketWatch(), 10_000),
      extra(readOfficialPolicies(), { cards: [], warnings: [] }),
      extra(readCompanyExplanations(), { cards: [], warnings: [] }),
    ]);
    return NextResponse.json({ ...feed, events: feed.events.map(publicWatchEvent), briefs: attachCompanyExplanations(feed.briefs ?? [], companies.cards), officialPolicies },
      { headers: { 'Cache-Control': marketWatchCacheControl(feed, partial) } });
  } catch (error) {
    console.error('[market-watch] no answer:', failureReason(error));
    return NextResponse.json({ error: '시장 브리핑을 불러오지 못했어요.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
} });
