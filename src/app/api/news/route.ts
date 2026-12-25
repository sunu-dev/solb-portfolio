import { NextRequest, NextResponse } from 'next/server';
import { logServerApi } from '@/lib/serverLogger';
import { NewsProviderUnavailable, newsSearchQuery, searchNews, type NewsAttempt } from '@/lib/newsSearch';

export async function GET(req: NextRequest) {
  const rawQuery = req.nextUrl.searchParams.get('q')?.trim();
  const symbol = req.nextUrl.searchParams.get('symbol')?.trim().toUpperCase();
  if (symbol && !/^[A-Z0-9^.=-]{1,32}$/.test(symbol)) return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
  const query = newsSearchQuery({ query: rawQuery, symbol }).query;
  const topic = req.nextUrl.searchParams.get('topic')?.trim();
  const isEn = req.nextUrl.searchParams.get('locale') === 'en';
  const maxHours = Number(req.nextUrl.searchParams.get('maxHours') || '24');
  if ((!query && !topic) || !Number.isFinite(maxHours) || maxHours <= 0 || maxHours > 720) {
    return NextResponse.json({ error: '뉴스 검색 조건을 확인해주세요.' }, { status:400 });
  }
  let attempts: NewsAttempt[] = [];
  try {
    const result = await searchNews({ query: rawQuery, symbol, topic, isEn, maxHours, fillPage: true });
    attempts = result.attempts;
    const recent = result.items;
    logServerApi('api_news', { query:query || topic, result_count:recent.length });
    return NextResponse.json({ items:recent, _meta:{count:recent.length,source:topic?'topic':'search', status: recent.length ? 'ok' : 'empty', maxHours, checkedAt: new Date().toISOString(), attempts} },{
      headers:{'Cache-Control':recent.length?'public, s-maxage=300, stale-while-revalidate=300':'no-store','x-news-count':String(recent.length)},
    });
  } catch (error) {
    if (error instanceof NewsProviderUnavailable) attempts = error.attempts;
    return NextResponse.json({items:[],error:'뉴스를 불러오지 못했어요. 잠시 후 다시 시도해주세요.', _meta: { status: 'unavailable', maxHours, checkedAt: new Date().toISOString(), attempts }},{status:502,headers:{'Cache-Control':'no-store'}});
  }
}
