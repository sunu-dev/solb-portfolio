import { loadNewYearDays } from '@/lib/newYear/daysFeed';
import { newYearIcs, readMarkedDays } from '@/lib/newYear/ics';

/** 새해 첫 장에서 동그라미 친 날을 달력 파일로 준다. 아이폰은 이 주소를 열면 바로 '캘린더에 추가'가 나온다. */
export async function GET(request: Request) {
  const marks = readMarkedDays(new URL(request.url).searchParams.get('d'));
  if (!marks) return new Response('날짜를 읽지 못했어요.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  return new Response(newYearIcs(marks, await loadNewYearDays(), Date.now()), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="joobi-2027.ics"', 'Cache-Control': 'public, max-age=0, s-maxage=3600', 'X-Robots-Tag': 'noindex' },
  });
}
