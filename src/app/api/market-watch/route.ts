import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { readMarketWatch } from '@/lib/marketWatchStore';
import { publicWatchEvent } from '@/lib/marketWatch';
import { readOfficialPolicies } from '@/lib/marketCause/officialPublication';
import { readCompanyExplanations } from '@/lib/marketCause/companyPublication';
import { attachCompanyExplanations } from '@/lib/marketCause/explanationEngine';
import { withDeadline } from '@/lib/withDeadline';

export const GET = defineRoute({ name: '/api/market-watch', auth: 'public', handler: async () => {
  try {
    // Every read is bounded: one hung read must not hold the request (p99 17s, one 67-minute hang on 2026-12-08).
    const [feed, officialPolicies, companies] = await withDeadline(Promise.all([readMarketWatch(), readOfficialPolicies(), readCompanyExplanations()]), 20_000);
    return NextResponse.json({ ...feed, events: feed.events.map(publicWatchEvent), briefs: attachCompanyExplanations(feed.briefs ?? [], companies.cards), officialPolicies }, { headers: { 'Cache-Control': feed.runs.length
      ? 'public, s-maxage=30, stale-while-revalidate=60' : 'no-store' } });
  } catch {
    return NextResponse.json({ error: '시장 브리핑을 불러오지 못했어요.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
} });
