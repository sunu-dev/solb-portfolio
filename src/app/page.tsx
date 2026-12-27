import type { Metadata } from 'next';
import JsonLd from '@/components/public/JsonLd';
import { NEW_YEAR_HINT, isNewYearSeason } from '@/lib/newYear/store';
import HomeEntry from './HomeEntry';

const HOME = 'https://joobi.kr/';

// ?view=… · ?stock=…처럼 뒤가 붙은 주소도 검색 엔진에는 홈 하나로 알린다. 제목과 설명은 layout.tsx의 것을 쓴다.
export const metadata: Metadata = {
  alternates: { canonical: HOME },
  // 구글 서치 콘솔과 네이버 서치어드바이저에 이 사이트의 주인임을 알리는 값. 공개되는 값이고, 지우면 등록이 풀린다.
  verification: {
    google: 'U2JBYWxMBj5T_sN0204LA-iJMyKNoAryZH5w7uORt2s',
    other: { 'naver-site-verification': '1e9c9df797d043bf72d93438aed93197ca4e7616' },
  },
};

/** 검색 결과에 보일 사이트 이름과 그림. 한 사이트에 한 번, 홈에만 둔다. */
const SITE = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${HOME}#website`, name: '주비', alternateName: ['Joobi', '주비 주식비서', 'joobi.kr'], url: HOME, inLanguage: 'ko', publisher: { '@id': `${HOME}#organization` } },
    { '@type': 'Organization', '@id': `${HOME}#organization`, name: '주비', alternateName: 'Joobi', url: HOME, logo: `${HOME}icon-512.png` },
  ],
};

export default function Home() {
  // 새해 카드 자리는 화면을 만들 때(배포할 때) 정한다. 1월이 지난 뒤에는 브라우저가 날짜를 보고 카드를 내리고, 다음 배포부터는 자리도 없다.
  const newYear = isNewYearSeason();
  return <><JsonLd data={SITE} />{newYear && <script dangerouslySetInnerHTML={{ __html: NEW_YEAR_HINT }} />}<HomeEntry newYear={newYear} /></>;
}
