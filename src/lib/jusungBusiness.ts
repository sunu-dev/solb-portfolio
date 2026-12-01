import type { CompanyStory } from './companyStories';

export const JUSUNG_PRODUCT_URL = 'https://www.jusung.com/document/semiconductor';
export const JUSUNG_COMPANY_URL = 'https://www.jusung.com/document/introduce';
export const JUSUNG_REPORT_URL = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261113000376';

export const JUSUNG_STORY: CompanyStory = {
  listing: '036930.KQ',
  name: '주성엔지니어링',
  headline: '웨이퍼에 얇은 막을 입히는 장비',
  summary: '반도체 공장에 증착 장비를 공급해요. 반도체 외에도 디스플레이와 태양전지를 만드는 장비를 개발해요.',
  example: '굴곡이 많은 표면에 일정한 두께로 막을 입히는 모습을 떠올려 보세요. 움푹 팬 곳의 옆면과 바닥까지 고르게 덮는 일이 중요해요.',
  customers: '반도체 제조사는 칩을 만드는 바탕인 웨이퍼에 얇은 막을 여러 번 입혀요. 주성엔지니어링의 장비는 좁고 깊은 구조 안쪽까지 필요한 두께로 막을 만드는 데 쓰여요.',
  revenue: '반도체·디스플레이·태양전지 생산에 쓰이는 장비를 공급해 매출을 얻어요. 장비 주문이 들어온 시점과 매출이 실적에 잡히는 시점은 다를 수 있어요.',
  questions: [
    { id: 'deposition', question: '증착 장비는 칩을 만드는 어느 단계에 쓰이나요?', answer: '칩에는 전기가 통하는 층과 전기를 막는 층이 필요해요. 웨이퍼 위에 이런 물질을 얇게 입히는 작업이 증착이에요.' },
    { id: 'other-products', question: '반도체 외에 어떤 장비가 있나요?', answer: '디스플레이 패널을 만들거나 태양전지를 생산하는 공정에 쓰이는 장비도 개발해요. 어느 사업에서 매출이 났는지는 같은 기간의 분기보고서에서 살펴볼 수 있어요.' },
    { id: 'orders', question: '수주와 매출은 언제 확인할까요?', answer: '수주는 고객이 장비를 주문했다는 뜻이에요. 계약에서 약속한 납품·설치 조건과 보고서의 매출 인식 기준을 함께 보면 어느 기간의 실적인지 구분할 수 있어요.' },
  ],
  watch: '주비의 점검 관점이에요. 공급 계약의 기간과 해당 분기의 장비 매출을 나란히 보세요. 새 주문이 어느 시기에 실적에 반영됐는지 확인할 수 있어요.',
  sources: [
    { label: '주성엔지니어링 · 반도체 장비와 증착 기술', url: JUSUNG_PRODUCT_URL, reviewedAt: '2026-12-01' },
    { label: '주성엔지니어링 · 회사와 사업 분야', url: JUSUNG_COMPANY_URL, reviewedAt: '2026-12-01' },
    { label: '주성엔지니어링 · 2026년 3분기 분기보고서', url: JUSUNG_REPORT_URL, reviewedAt: '2026-12-01' },
  ],
};
