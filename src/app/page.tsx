import type { Metadata } from 'next';
import JsonLd from '@/components/public/JsonLd';
import HomeEntry from './HomeEntry';

const HOME = 'https://joobi.kr/';

// ?view=… · ?stock=…처럼 뒤가 붙은 주소도 검색 엔진에는 홈 하나로 알린다. 제목과 설명은 layout.tsx의 것을 쓴다.
export const metadata: Metadata = { alternates: { canonical: HOME } };

/** 검색 결과에 보일 사이트 이름과 그림. 한 사이트에 한 번, 홈에만 둔다. */
const SITE = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${HOME}#website`, name: '주비', alternateName: ['Joobi', '주비 주식비서', 'joobi.kr'], url: HOME, inLanguage: 'ko', publisher: { '@id': `${HOME}#organization` } },
    { '@type': 'Organization', '@id': `${HOME}#organization`, name: '주비', alternateName: 'Joobi', url: HOME, logo: `${HOME}icon-512.png` },
  ],
};

export default function Home() {
  return <><JsonLd data={SITE} /><HomeEntry /></>;
}
