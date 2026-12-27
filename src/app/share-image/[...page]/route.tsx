import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import ShareCard, { SHARE_CARD } from '@/components/public/ShareCard';
import { CALCULATOR_PATHS, CALENDAR_PATHS, NEW_YEAR_PATHS, WORD_PATHS } from '@/lib/publicPaths';
import { shareImage } from '@/lib/shareImage';

// 빌드할 때 모두 만들어 둔다. 해가 바뀌거나 공식 일정이 옮겨지면 일정 그림도 바뀌어야 해서 다시 본다.
// 용어 그림은 하루에 한 번, 일정 그림은 공식 일정을 보관하는 시간(economicFeed.ts, 한 시간)을 따른다.
export const revalidate = 86400;
export const dynamicParams = false;
export const generateStaticParams = () => [...CALENDAR_PATHS, ...WORD_PATHS, ...CALCULATOR_PATHS, ...NEW_YEAR_PATHS].map(path => ({ page: path.slice(1).split('/') }));

const [share, title] = await Promise.all([
  readFile(join(process.cwd(), 'src/fonts/share/joobi-share-bold.woff')),
  readFile(join(process.cwd(), 'public/fonts/brand/joobi-title-sunflower-bold.woff')),
]);

export async function GET(_: Request, { params }: { params: Promise<{ page: string[] }> }) {
  const image = await shareImage(`/${(await params).page.join('/')}`);
  if (!image) return new Response(null, { status: 404 });
  return new ImageResponse(<ShareCard image={image} />, {
    ...SHARE_CARD,
    fonts: [
      { name: 'Joobi Share Sans', data: share, weight: 700, style: 'normal' },
      { name: 'Joobi Title', data: title, weight: 700, style: 'normal' },
    ],
  });
}
