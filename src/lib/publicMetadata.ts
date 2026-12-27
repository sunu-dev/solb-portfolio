import type { Metadata } from 'next';

const ORIGIN = 'https://joobi.kr';
/** 주비 전체를 대표하는 그림. 화면마다 만든 그림이 없는 안내 화면(도움말·공지·약관)이 쓴다. */
export const SITE_IMAGE = `${ORIGIN}/opengraph-image`;

/** 공개 화면의 검색·공유 정보. 화면마다 제목·설명·주소·그림을 따로 갖는다. 그림은 app/share-image가 만든다. */
export function publicMetadata({ title, description, path, image = `${ORIGIN}/share-image${path}` }: { title: string; description: string; path: string; image?: string }): Metadata {
  const url = `${ORIGIN}${path}`, images = [{ url: image, width: 1200, height: 630, alt: title }];
  return {
    title: `${title} | 주비`, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', locale: 'ko_KR', siteName: '주비', images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}
