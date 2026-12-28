import { DISCOVERY_SIGNALS } from '@/config/stockQuestions';
import { MARKET_GUIDES, type MarketGuideId } from '@/config/marketGuides';
import { getCompanyEvidence } from '@/lib/guideCompanyEvidence';
import { getStockIdentityKey } from '@/utils/stockCurrency';
import { JUSUNG_PRODUCT_URL } from './jusungBusiness';
import type { EconomicKind } from '@/lib/economicEvents';
import { INDUSTRY_SECTORS, SECTORS, classifiedSectors, sectorById, sectorCompany, sectorOverview, type SectorId, type SectorProfile, type SectorTopicId } from '@/lib/sectorExploration';

export type ExplorationId = MarketGuideId | 'ai' | 'semiconductors' | 'leaders' | 'compare' | 'hbm' | 'hbm-production' | 'memory-cycle' | 'gpu' | 'atomic-layer-deposition' | 'equipment-orders' | SectorTopicId;
export interface ExplorationTopic {
  id: ExplorationId; title: string; shortTitle?: string; summary: string;
  steps: { title: string; body: string }[];
  watch: string; condition: string;
  related: ExplorationId[]; companies: string[];
  sources: { label: string; url: string }[];
}
const connections: Record<MarketGuideId, ExplorationId[]> = {
  rates: ['inflation', 'currency', 'ai'], inflation: ['rates', 'earnings', 'currency'],
  currency: ['earnings', 'rates', 'compare'], earnings: ['compare', 'leaders', 'ai'],
};
const micronSource = { label: '마이크론 · HBM4와 데이터센터 메모리 사업 (2026.3)', url: 'https://investors.micron.com/news/press-release/2026/Micron-in-High-Volume-Production-of-HBM4-Designed-for-NVIDIA-Vera-Rubin-PCIe-Gen6-SSD-and-SOCAMM2-03-16-2026/default.aspx' };
const hynixSource = { label: 'SK하이닉스 · 2026년 2분기 사업·HBM 설명 (2026.7.29)', url: 'https://news.skhynix.com/en/q2-2026-business-results/' };
const companySymbols = ['MU', 'NVDA', '005930.KS', 'MSFT', 'AAPL', 'TSLA'];
export function explorationCompany(symbol: string) {
  const reviewed = sectorCompany(symbol);
  if (reviewed) return reviewed;
  const identity = getStockIdentityKey(symbol);
  if (identity === 'KR:000660') return { name: 'SK하이닉스', business: 'HBM과 서버용 DRAM, 데이터를 저장하는 NAND 메모리를 공급해요. 2026년 2분기 발표에서 HBM4 출하와 AI 서버용 메모리 사업을 설명했어요.', source: hynixSource };
  if (identity === 'MU') return { name: '마이크론', business: '정보를 빠르게 주고받는 HBM과 데이터를 저장하는 메모리를 공급해요. AI 서버용 메모리를 이해할 때 함께 살펴볼 회사예요.', source: micronSource };
  return getCompanyEvidence(symbol);
}
/** Editorial business map, not a live market-cap or market-share ranking. */
export const SEMICONDUCTOR_COMPANIES = [
  { symbol: 'NVDA', role: 'AI 연산', detail: 'GPU로 계산을 맡는 회사', related: ['gpu', 'hbm', 'ai'] as ExplorationId[] },
  { symbol: '000660.KS', role: 'HBM · 메모리', detail: 'AI 서버용 메모리를 공급하는 회사', related: ['hbm', 'memory-cycle', 'compare'] as ExplorationId[] },
  { symbol: '005930.KS', role: '메모리 · 기기', detail: '반도체와 스마트폰을 함께 만드는 회사', related: ['memory-cycle', 'hbm', 'compare'] as ExplorationId[] },
  { symbol: 'MU', role: 'HBM · 메모리', detail: '미국의 메모리 반도체 회사', related: ['hbm', 'memory-cycle', 'compare'] as ExplorationId[] },
];
export function explorationRole(symbol: string) {
  return sectorCompany(symbol) ?? SEMICONDUCTOR_COMPANIES.find(item => getStockIdentityKey(item.symbol) === getStockIdentityKey(symbol));
}
export function companyExploration(symbol: string): ExplorationId[] {
  return SEMICONDUCTOR_COMPANIES.find(item => getStockIdentityKey(item.symbol) === getStockIdentityKey(symbol))?.related ?? stockExploration(symbol);
}
export function sectorQuestions(id: SectorId): ExplorationId[] {
  return id === 'semiconductors' ? ['leaders', 'hbm', 'memory-cycle'] : [sectorOverview(id), `sector:${id}:driver`, `sector:${id}:check`];
}
export function sectorForTopic(id: ExplorationId) {
  if (['semiconductors', 'hbm', 'hbm-production', 'gpu', 'memory-cycle'].includes(id)) return sectorById('semiconductors');
  if (id.startsWith('sector:')) return SECTORS.find(item => item.id === id.split(':')[1]);
  return undefined;
}
const businessSources = ['NVDA', '005930.KS', 'MSFT'].map(symbol => explorationCompany(symbol)!.source);
export const EXPLORATION_TOPICS: ExplorationTopic[] = [
  ...MARKET_GUIDES.map(guide => ({ id: guide.id, title: guide.title, shortTitle: guide.category, summary: guide.summary,
    steps: guide.steps, watch: guide.watchPoints[0], condition: guide.condition,
    related: connections[guide.id], companies: companySymbols.filter(symbol => !!getCompanyEvidence(symbol)?.paths[guide.id]), sources: guide.sources })),
  { id: 'ai', shortTitle: 'AI 매출과 반도체 수요', title: 'AI 회사의 매출이 왜 반도체까지 영향을 줄까요?',
    summary: 'AI 서비스가 돈을 얼마나 버는지는 앞으로 서버에 얼마나 투자할 수 있을지와 연결돼요.',
    steps: [
      { title: '먼저 숫자의 뜻을 맞춰봐요', body: '한 달 매출을 12배 한 연간 환산 매출과 실제 1년간 번 매출은 달라요. 숫자가 다르게 보이면 기간과 계산법부터 확인해요.' },
      { title: '돈을 벌어야 투자를 이어갈 수 있어요', body: '투자자는 AI 서비스의 매출과 비용을 보고 데이터센터 투자를 감당할 수 있을지 생각해요. 자금 조달과 전력 확보도 영향을 줘요.' },
      { title: '서버에는 연산 장치와 메모리가 함께 필요해요', body: 'GPU는 많은 계산을 처리하는 칩이고, HBM은 그 옆에서 데이터를 빠르게 공급하는 메모리예요. 서버 투자 계획이 바뀌면 두 제품의 수요 전망도 다시 살펴보게 돼요.' },
    ], watch: '고객사의 실제 투자 계획과 공급사의 주문·매출 설명이 함께 바뀌었는지 확인해요.',
    condition: '매출에 관한 소문만으로 반도체 주문 감소가 확정되지는 않아요. 이 설명은 일반적인 연결 경로이며 오늘 주가 변동의 원인을 확인한 것은 아니에요.',
    related: ['semiconductors', 'earnings', 'rates'], companies: ['MSFT', 'NVDA', 'MU'], sources: [micronSource, ...businessSources] },
  { id: 'semiconductors', shortTitle: '반도체 회사별 역할', title: '같은 반도체 회사인데 무엇이 다를까요?',
    summary: '반도체는 큰 업종 이름이에요. 계산하는 칩, 정보를 담는 메모리처럼 하는 일을 나누면 비교가 쉬워져요.',
    steps: [
      { title: '계산을 맡는 제품', body: '엔비디아는 AI 데이터센터용 연산 제품을 공급해요. 고객이 서버를 지을 돈과 전력·공간을 확보했는지도 수요를 이해하는 단서예요.' },
      { title: '데이터를 주고받고 저장하는 제품', body: '마이크론과 삼성전자는 메모리 사업을 해요. HBM 같은 제품의 수요뿐 아니라 다른 메모리의 가격과 판매 구성도 봐야 해요.' },
      { title: '회사 전체와 사업 한 부분은 달라요', body: '삼성전자는 스마트폰·가전도 판매해요. 메모리 업황이 같아도 회사 전체 실적은 다르게 움직일 수 있어요.' },
    ], watch: '같은 기간의 메모리 수요·가격 설명과 데이터센터 매출을 나눠 살펴봐요.',
    condition: '아래 기업은 확인한 사업 역할을 보여주는 예시예요. 업종 전체 목록이나 투자 순위가 아니에요.',
    related: ['hbm', 'gpu', 'memory-cycle', 'leaders', 'compare', 'atomic-layer-deposition'], companies: ['NVDA', '000660.KS', '005930.KS', 'MU'], sources: [micronSource, hynixSource, ...businessSources.slice(0, 2)] },
  { id: 'atomic-layer-deposition', shortTitle: '원자층 증착의 원리', title: '원자층 증착(ALD)은 어떻게 작동할까요?',
    summary: '칩의 바탕인 웨이퍼에 막을 아주 얇게 입히는 기술이에요. 재료를 번갈아 공급하고 표면에서 반응시켜 막을 조금씩 키워요.',
    steps: [
      { title: '한 번에 얇게, 원하는 두께까지', body: '한 재료가 표면에 붙으면 남은 재료를 걷어낸 뒤 다음 재료를 넣어요. 이 순서를 몇 번 반복하는지에 따라 막의 두께를 조절할 수 있어요.' },
      { title: '홈의 바닥과 옆면도 덮어야 해요', body: '칩 안에는 좁고 깊은 홈이 있어요. 표면을 따라 반응이 일어나면 평평한 곳과 굴곡진 곳에 고르게 막을 입히는 데 도움이 돼요.' },
    ],
    watch: '장비 소개를 읽을 때 어떤 칩에 쓰는지, 어떤 표면에 어떤 막을 만드는지 찾아보세요.',
    condition: '공정 설명만으로는 장비의 판매량을 알기 어려워요. 실제 납품과 매출은 계약과 실적 자료에서 확인할 수 있어요.',
    related: ['equipment-orders', 'sector:equipment', 'semiconductors'], companies: [],
    sources: [{ label: '주성엔지니어링 · 반도체 장비', url: JUSUNG_PRODUCT_URL }, { label: 'ASM · 원자층 증착 공정', url: 'https://www.asm.com/our-technology-products/ald' }] },
  { id: 'equipment-orders', shortTitle: '장비 수주와 매출의 차이', title: '장비 수주는 언제 매출이 될까요?',
    summary: '수주는 고객이 장비를 주문했다는 뜻이에요. 매출은 계약에서 약속한 장비나 서비스를 고객에게 넘긴 만큼 실적에 반영해요.',
    steps: [
      { title: '계약에서는 납품 기간을 읽어요', body: '가령 연말에 장비를 주문하고 이듬해 인도받기로 했다면 계약일과 납품일은 서로 다른 분기에 속해요. 공급 계약 공시의 금액과 기간을 함께 살펴보세요.' },
      { title: '실적에서는 매출을 잡는 기준을 읽어요', body: '분기보고서 재무제표의 주석에는 회사가 매출을 어느 시점에, 또는 어느 기간에 걸쳐 기록하는지 나와요. 계약에서 맡은 납품과 설치 의무에 따라 달라질 수 있어요.' },
    ],
    watch: '공급 계약의 시작·종료일을 적어두고 해당 분기의 장비 매출과 비교해 보세요.',
    condition: '회사가 고객별 매출을 공개하지 않으면, 특정 계약에서 이번 분기에 얼마를 벌었는지 구분하기 어려워요.',
    related: ['earnings', 'sector:equipment:driver', 'atomic-layer-deposition'], companies: [],
    sources: [{ label: 'IFRS 재단 · 고객과의 계약에서 생기는 수익', url: 'https://www.ifrs.org/issued-standards/list-of-standards/ifrs-15-revenue-from-contracts-with-customers/' }] },
  { id: 'leaders', shortTitle: '대장주를 판단하는 기준', title: '대장주는 어떤 기준으로 판단하나요?',
    summary: '대장주는 공식 순위가 아니에요. 회사 크기·제품 점유율·주가 흐름 중 어떤 기준인지 먼저 정하고, 그 산업에서 회사가 맡는 역할을 살펴봐요.',
    steps: [
      { title: '회사 크기를 비교한다면', body: '시가총액은 주가에 주식 수를 곱한 회사의 시장 가치예요. 같은 시점·통화로 비교해야 해요. 여기서는 최신 전체 업종 순위를 확인하지 않아 1위를 지정하지 않아요.' },
      { title: '사업 경쟁력을 비교한다면', body: '서로 다른 제품의 점유율을 그대로 비교할 수는 없어요. 제품 범위·조사 기간·지역이 같은 자료로 비교해야 해요.' },
      { title: '주비의 대표 기업은 출발점이에요', body: '주비의 대표 기업은 공식 자료에서 제품과 고객을 확인한 기업이에요. 사업을 이해하는 출발점이며, 최신 시가총액이나 수익률의 1위라는 뜻은 아니에요.' },
    ], watch: '어떤 제품에서 강한지, 그 사업이 회사 매출에서 얼마나 중요한지 함께 확인해요.',
    condition: '회사가 크거나 점유율이 높아도 앞으로의 수익률을 보장하지 않아요.',
    related: ['compare', 'earnings', 'rates'], companies: [], sources: MARKET_GUIDES.find(guide => guide.id === 'earnings')!.sources },
  { id: 'hbm', shortTitle: 'AI 반도체에서 HBM이 하는 일', title: 'HBM이 뭐길래 이 회사들을 함께 볼까요?',
    summary: 'HBM은 AI 계산에 필요한 데이터를 빠르게 공급하는 메모리예요. 여러 메모리 칩을 쌓아 GPU 가까이에 배치해요.',
    steps: [
      { title: 'GPU가 계산해도 데이터가 늦으면 기다려야 해요', body: '이해를 돕는 예시로, 요리사가 GPU라면 HBM은 재료를 빠르게 건네는 보조 작업대예요. 계산 능력과 데이터 공급 속도를 함께 갖춰야 해요.' },
      { title: '연산 회사와 메모리 회사가 연결돼요', body: '엔비디아의 AI 시스템을 이해할 때 HBM을 공급하는 SK하이닉스·마이크론과 메모리 사업을 하는 삼성전자도 함께 살펴보는 이유예요.' },
      { title: '만드는 것과 매출로 이어지는 것은 달라요', body: '제품 개발 뒤에는 고객의 요구를 충족하는지 확인하고, 양산과 출하로 이어져야 해요. 회사마다 제품 세대와 진행 단계가 다를 수 있어요.' },
    ], watch: '고객 평가, 양산·출하 단계, HBM 판매가 회사 이익에 기여하는지 확인해요.',
    condition: 'HBM 수요가 늘어도 모든 회사가 같은 주문을 받는 것은 아니에요. 아래 기업 목록은 공급 점유율 순위가 아니에요.',
    related: ['hbm-production', 'memory-cycle', 'gpu', 'ai', 'leaders'], companies: ['000660.KS', 'MU', '005930.KS'], sources: [hynixSource, micronSource, businessSources[1]] },
  { id: 'hbm-production', shortTitle: 'HBM이 매출이 되기까지', title: 'HBM을 만들면 바로 매출과 이익이 생기나요?',
    summary: '개발한 제품이 고객의 요구에 맞는지 확인한 뒤, 많이 만들어 실제로 판매하는 단계까지 이어져야 해요. 판매가 늘어도 비용에 따라 남는 이익은 달라져요.',
    steps: [
      { title: '개발·고객 평가와 양산은 다른 단계예요', body: '새 제품을 개발했다는 발표와 고객 평가, 양산·출하 발표는 서로 다른 단계예요. 양산은 제품을 대량으로 만드는 것이며, 발표한 제품 세대와 대상 고객 범위를 확인해요.' },
      { title: '출하량과 판매 가격을 함께 봐요', body: '많이 만들어도 실제 판매로 이어지는 시점은 다를 수 있어요. 판매한 수량과 가격, 어떤 제품을 팔았는지가 매출에 영향을 줘요. 생산 능력 증가를 같은 금액의 매출 증가로 읽지 않아요.' },
      { title: '매출에서 비용을 빼야 이익이 남아요', body: '제품을 만드는 비용과 설비 투자에 따른 비용 등이 이익에 영향을 줘요. HBM 매출 확대와 회사 전체 이익 증가를 구분하고, 실적 발표에서 제품 구성과 비용 설명을 함께 읽어요.' },
    ], watch: '같은 제품 세대의 고객 평가·양산·출하 설명을 확인한 뒤, 다음 실적의 판매와 이익 설명으로 이어가요.',
    condition: '일반적인 확인 순서예요. 모든 회사의 현재 공급 단계나 계약 규모를 확인한 자료는 아니에요.',
    related: ['memory-cycle', 'compare', 'earnings', 'hbm'], companies: ['000660.KS', 'MU', '005930.KS'], sources: [hynixSource, micronSource, businessSources[1]] },
  { id: 'gpu', shortTitle: 'GPU와 메모리의 역할', title: '엔비디아와 메모리 회사는 경쟁 상대인가요?',
    summary: 'AI 서버에서 GPU와 메모리는 서로 다른 일을 해요. 서로 필요한 제품을 공급하면서도 회사별 경쟁은 각자의 제품 시장에서 봐야 해요.',
    steps: [
      { title: 'GPU는 많은 계산을 처리해요', body: '엔비디아의 데이터센터 제품은 AI 계산을 맡아요. 제품뿐 아니라 시스템과 소프트웨어도 함께 살펴봐야 해요.' },
      { title: '메모리는 계산에 쓸 데이터를 공급해요', body: 'SK하이닉스·마이크론·삼성전자의 메모리 사업은 계산하는 칩과 역할이 달라요. 같은 서버 투자와 연결돼도 제품 가격과 경쟁 구도는 다를 수 있어요.' },
      { title: '같은 뉴스라도 회사마다 확인할 것이 달라요', body: 'AI 서버 투자 계획이 발표되면 연산 제품의 주문과 메모리의 수요·가격을 각각 확인해요. 공급 계약과 실제 출하 시점도 봐야 해요.' },
    ], watch: '엔비디아의 데이터센터 매출과 메모리 회사의 제품별 수요 설명을 함께 봐요.',
    condition: '사업 관계를 설명하는 것이며 특정 회사 간 현재 계약 규모를 확인한 자료는 아니에요.',
    related: ['hbm', 'ai', 'compare'], companies: ['NVDA', '000660.KS', 'MU'], sources: [businessSources[0], hynixSource, micronSource] },
  { id: 'memory-cycle', shortTitle: '메모리 가격과 반도체 이익', title: '메모리 가격이 오르면 회사 이익도 늘까요?',
    summary: '메모리는 수요와 공급에 따라 가격이 바뀌어요. 가격이 올라도 얼마나 팔았는지, 어떤 제품을 팔았는지, 비용은 얼마인지 함께 봐야 해요.',
    steps: [
      { title: '공급보다 수요가 많아지면', body: '서버·스마트폰 등에 필요한 메모리가 부족하면 가격을 올릴 여지가 생겨요. 반대로 생산이 늘고 수요가 줄면 가격 부담이 생길 수 있어요.' },
      { title: 'HBM과 일반 메모리는 따로 움직여요', body: 'AI 서버용 고성능 메모리와 다른 제품의 흐름이 같지는 않아요. HBM 뉴스 하나로 모든 메모리 가격을 설명하지 않아요.' },
      { title: '가격에서 이익까지 한 번 더 확인해요', body: '판매 가격과 수량이 매출을 만들고, 여기서 생산 비용 등을 빼면 이익이 남아요. 공장 투자와 제품 구성도 결과를 바꿀 수 있어요.' },
    ], watch: '다음 실적에서 판매 가격·출하량·제품 구성과 이익률 설명을 이어서 확인해요.',
    condition: '현재 가격 상승·하락을 알리는 내용이 아니라 메모리 업황을 읽는 방법이에요.',
    related: ['earnings', 'hbm-production', 'hbm', 'compare'], companies: ['MU', '000660.KS', '005930.KS'], sources: [hynixSource, businessSources[1], micronSource] },
  { id: 'compare', shortTitle: '같은 업종의 기업 비교', title: '같은 업종 회사들의 실적은 어떻게 나란히 볼까요?',
    summary: '이름이 같은 업종에 있어도 고객과 제품, 비용이 다르면 실적도 달라져요.',
    steps: [
      { title: '누구에게 무엇을 파는지', body: '개인 소비자와 기업 고객은 구매 이유가 달라요. 회사가 밝힌 사업별 매출에서 주요 고객을 알 수 있어요.' },
      { title: '같은 매출에서 얼마가 남는지', body: '회사마다 원가와 인건비 구조가 달라 매출이 비슷해도 남는 이익이 달라요. 영업이익률(매출 가운데 영업이익의 비율)을 같은 기간끼리 나란히 놓아요.' },
      { title: '사업 구성이 비슷한지', body: '한 가지 사업만 하는 회사와 여러 사업을 함께 하는 회사는 숫자가 움직이는 이유가 달라요. 사업별 매출 비중이 비슷한 회사끼리 비교해야 차이를 읽을 수 있어요.' },
    ], watch: '같은 회계 기간의 매출 성장과 영업이익률을 회사별로 나란히 봐요.',
    condition: '회계 기준이나 기간이 다르면 숫자만으로 우열을 정하기 어려워요.',
    related: ['earnings', 'currency', 'semiconductors', ...INDUSTRY_SECTORS.map(sector => sectorOverview(sector.id))], companies: [], sources: MARKET_GUIDES.find(guide => guide.id === 'earnings')!.sources },
  ...INDUSTRY_SECTORS.flatMap((sector): ExplorationTopic[] => {
    const sources = sector.companies.map(symbol => explorationCompany(symbol)!.source);
    const overview = sectorOverview(sector.id);
    const driver: ExplorationId = `sector:${sector.id}:driver`;
    const check: ExplorationId = `sector:${sector.id}:check`;
    const condition = '산업을 이해하기 위한 일반적인 연결 설명이에요. 실제 영향은 계약·제품·시점에 따라 달라지며, 오늘 주가 변동의 원인을 확인한 내용은 아니에요.';
    return [
      { id: overview, shortTitle: `${sector.name} 관련 기업`, title: `${sector.name} 분야에는 어떤 회사들이 있나요?`,
        summary: sector.intro,
        steps: sector.companies.map(symbol => { const company = explorationCompany(symbol)!; return { title: company.name, body: company.business }; }),
        watch: '', condition: '공식 사업 자료에서 제품과 역할을 확인해 선정했어요. 최신 시가총액·점유율 순위나 투자 추천이 아니에요.',
        related: [driver, check, 'leaders'], companies: sector.companies, sources },
      // 요약·확인할 것을 세 화면에 똑같이 붙이면 이어 읽을 때 같은 문장이 반복된다(2026-12-13 운영 걷기 검토).
      { id: driver, title: sector.driver, summary: '', steps: sector.steps, watch: sector.watch, condition,
        related: [check, ...sector.connections.map(sectorOverview), 'earnings'], companies: sector.companies, sources },
      { id: check, title: sector.check, summary: '', steps: sector.checks, watch: '', condition,
        related: [driver, 'compare', ...sector.connections.map(sectorOverview)], companies: sector.companies, sources },
    ];
  }),
];
export const explorationTopic = (id: ExplorationId) => EXPLORATION_TOPICS.find(topic => topic.id === id)!;
/** Explain the unresolved point that connects this answer to its next question. */
export function explorationFollowupReason(current:ExplorationId|undefined, next:ExplorationId) {
  // '…을 알았다면'은 바로 앞 화면이 그 내용일 때만 붙인다. 다른 화면에서 넘어오면 앞 화면을 잘못 단정하게 된다(2026-12-14 전수 점검).
  const after = (fits: boolean, lead: string, rest: string) => fits ? `${lead}, ${rest}` : rest;
  const companyList = !current || /^sector:[^:]+$/.test(current);
  if(next==='hbm-production') return after(current==='hbm', 'HBM의 쓰임을 알았다면', '만드는 일이 판매와 이익으로 이어지는 단계를 봐요.');
  if(next==='memory-cycle') return '판매로 이어져도 가격·수량·비용에 따라 남는 이익은 달라져요.';
  if(next==='hbm') return '서버에 필요한 메모리가 어떤 일을 하는지 이어서 알아봐요.';
  if(next==='gpu') return '메모리와 함께 언급된 연산 장치가 어떤 일을 하는지 이어서 봐요.';
  if(next==='earnings') return '실적 숫자와 시장의 기대가 주가에 함께 어떻게 반영되는지 봐요.';
  // 산업별 확인 질문('…기업을 비교할 때 무엇이 다른가요?')은 역할을, 이 질문은 숫자를 비교한다. 같은 질문으로 읽히지 않게 숫자를 앞세운다.
  if(next==='compare') return '회사별 매출과 이익률을 같은 기준으로 나란히 놓는 법을 봐요.';
  if(next==='leaders') return after(companyList || current==='semiconductors', '대표 기업을 알았다면', '크기·점유율·주가 흐름의 기준을 구분해요.');
  // 확인 질문은 산업마다 성격이 달라(비교·연결·개념) 한 문장으로 묶으면 질문과 어긋난다. 제목만 보여 준다.
  if(next.endsWith(':check')) return '';
  // 산업 회사 목록으로 넘어가는 이유를 그 산업 소개 첫 문장으로 쓰면 '왜 넘어가는지'가 드러나지 않는다(2026-12-14 AI 전수 읽기).
  if(/^sector:[^:]+$/.test(next)) { const target = sectorById(next.slice('sector:'.length) as SectorId); if (target) return `${target.name} 분야의 대표 기업이 각각 무엇을 하는지 봐요.`; }
  // 산업 첫 화면은 회사 목록이라 '제품과 고객을 알았다면'도 앞 화면을 단정한다(2026-12-14 AI 전수 읽기). 앞머리 없이 쓴다.
  if(next.endsWith(':driver')) return '매출과 이익이 무엇에 따라 달라지는지 봐요.';
  return explorationTopic(next).summary.split(/(?<=요\.)\s/)[0];
}
export function stockExploration(symbol: string, profile?: SectorProfile): ExplorationId[] {
  const identity = getStockIdentityKey(symbol);
  if (['MU', 'NVDA', 'KR:005930', 'KR:000660'].includes(identity)) return ['semiconductors', 'ai', 'leaders'];
  const industry = classifiedSectors(symbol, profile).sectors[0];
  if (industry) return sectorQuestions(industry.id);
  return ['earnings', 'compare', 'currency'];
}
export function eventExploration(kind: EconomicKind): ExplorationId[] {
  if (kind === 'cpi' || kind === 'pce') return ['inflation', 'rates'];
  if (kind === 'fomc' || kind === 'bok' || kind === 'jobs') return ['rates', 'currency'];
  return kind === 'earnings' ? ['earnings', 'compare'] : [];
}
/** Headline matching selects background reading, never an article summary or causal conclusion. */
export function newsExploration(title: string): ExplorationId[] {
  const topics: ExplorationId[] = [];
  const matches: [RegExp, SectorId][] = [
    [/양자내성|양자 보안|양자보안|아르킷|실스큐|\b(?:PQC|ARQQ|LAES)\b/i, 'post-quantum-security'],
    [/양자|아이온큐|리게티|디웨이브|\b(?:quantum|IONQ|RGTI|QBTS)\b/i, 'quantum'],
    [/낸드|SSD|\bNAND\b/i, 'nand-storage'],
    [/하드디스크|\bHDD\b/i, 'hdd-storage'],
    [/사이버보안|사이버 보안|\bcybersecurity\b/i, 'cybersecurity'],
    [/소형모듈원전|소형 모듈 원전|뉴스케일|오클로|\bSMR\b/i, 'advanced-nuclear'],
    [/우라늄|핵연료|\buranium\b/i, 'nuclear-fuel'],
    [/위성통신|위성 통신/i, 'satellite-communications'],
    [/광소재|광통신|코히런트|루멘텀|\b(?:photonics|coherent|lumentum)\b/i, 'photonics'],
    [/소부장|노광|반도체 장비|\bASML\b/i, 'equipment'],
    [/신약|임상|의약|바이오|제약|\b(?:pharma|biotech)\b/i, 'pharma'],
    [/방산|국방|방위|\b(?:defense|defence)\b/i, 'defense'],
    [/항공기|우주|위성|보잉|\b(?:aerospace|boeing|satellite)\b/i, 'aerospace'],
    [/조선|선박|운반선|군함|\bshipbuilding\b/i, 'shipbuilding'],
    [/배터리|이차전지|2차전지|\bbatter(?:y|ies)\b/i, 'batteries'],
    [/자동차|완성차|\bautomotive\b/i, 'automotive'],
    [/전력망|발전소|전력 수요|\butilities\b/i, 'utilities'],
    [/원유|유가|천연가스|\bcrude oil\b/i, 'energy'],
    [/은행|결제망|\bbanking\b/i, 'financials'],
    [/리츠|임대료|\bREITs?\b/i, 'real-estate'],
  ];
  for (const [pattern, sector] of matches) if (pattern.test(title)) topics.push(sectorOverview(sector));
  if (/반도체|메모리|마이크론|엔비디아|\b(?:semiconductor|micron|nvidia|HBM|GPU)\b/i.test(title)) topics.push('semiconductors');
  if (/인공지능|오픈\s?AI|데이터센터|\b(?:AI|OpenAI)\b/i.test(title)) topics.push('ai');
  if (/물가|인플레이션|\b(?:CPI|PCE|inflation)\b/i.test(title)) topics.push('inflation');
  if (/금리|연준|\b(?:FOMC|Fed)\b/i.test(title)) topics.push('rates');
  if (DISCOVERY_SIGNALS.fx.test(title)) topics.push('currency');
  if (/실적|매출|영업이익|\b(?:earnings|revenue)\b/i.test(title)) topics.push('earnings');
  return topics.slice(0, 3);
}
