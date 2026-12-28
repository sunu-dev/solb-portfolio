import { after, NextRequest, NextResponse } from 'next/server';
import { logServerApi } from '@/lib/serverLogger';
import { failedSearches, NewsProviderUnavailable, newsSearchQuery, searchNews, type NewsAttempt } from '@/lib/newsSearch';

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
  try {
    const { items, attempts, incomplete, keptAt } = await searchNews({ query: rawQuery, symbol, topic, isEn, maxHours, fillPage: true });
    // 답을 보낸 뒤에 적는다. 그냥 두면 서버가 쉬러 가면서 기록이 사라질 수 있다.
    after(() => logServerApi('api_news', { query: query || topic, result_count: items.length, ...(incomplete ? { refused: true, kept: !!keptAt, why: failedSearches(attempts) } : {}) }));
    return NextResponse.json({ items, _meta: { count: items.length, source: topic ? 'topic' : 'search', status: incomplete ? 'partial' : items.length ? 'ok' : 'empty',
      maxHours, checkedAt: new Date().toISOString(), ...(keptAt ? { keptAt: new Date(keptAt).toISOString() } : {}), attempts } }, {
      // 거절된 검색이 섞인 답은 1분만 두고 다시 찾는다. 더 자주 물으면 구글이 더 막는다.
      headers: { 'Cache-Control': !items.length ? 'no-store' : incomplete ? 'public, s-maxage=60' : 'public, s-maxage=300, stale-while-revalidate=300', 'x-news-count': String(items.length) },
    });
  } catch (error) {
    const attempts: NewsAttempt[] = error instanceof NewsProviderUnavailable ? error.attempts : [];
    // 504는 구글의 답이 제때 오지 않은 것, 502는 거절된 것이다. 브라우저는 504일 때만 스스로 다시 묻는다(newsFeed.ts).
    const status = error instanceof NewsProviderUnavailable && !error.refused ? 504 : 502;
    if (attempts.length) after(() => logServerApi('api_news', { query: query || topic, result_count: 0, refused: true, kept: false, why: failedSearches(attempts) }));
    return NextResponse.json({items:[],error:'뉴스를 불러오지 못했어요. 잠시 후 다시 시도해주세요.', _meta: { status: 'unavailable', maxHours, checkedAt: new Date().toISOString(), attempts }},{status,headers:{'Cache-Control':'no-store'}});
  }
}
