import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getStoredIndustry } from '@/lib/storedIndustry';
import StockCompanyOverview from '@/components/analysis/StockCompanyOverview';
import StockDetailIntroduction from '@/components/analysis/StockDetailIntroduction';
import { getStockReadingPage } from '@/lib/stockReadingGraph';
import { StockReadingContext } from '@/components/analysis/StockReadingContext';
import type { SectorProfile } from '@/lib/sectorExploration';
import { companyBusinessProfile } from '@/lib/companyBusinessProfile';
import { JUSUNG_PRODUCT_URL, JUSUNG_REPORT_URL } from '@/lib/jusungBusiness';
import ContextExploration from '@/components/explore/ContextExploration';

describe('company-first reading', () => {
  it.each(['search', 'profile'] as const)('keeps a newly listed ETP on product reading when identified by %s', source => {
    const symbol = '0241D0.KS';
    const profile = source === 'profile' ? { identityKind: 'etp' as const } : undefined;
    const isFund = source === 'search';
    const root = getStockReadingPage({ kind: 'stock', id: symbol }, { symbol, profile, isFund })!;
    expect(root.kindLabel).toBe('상장상품');
    expect(root.links.every(link => link.ref.kind === 'term')).toBe(true);
    const html = renderToStaticMarkup(<StockReadingContext.Provider value={{ root, href: ref => '/read/' + ref.id, open: () => {} }}>
      <ContextExploration symbol={symbol} topics={['earnings']} context="상품 이해" isFund={isFund} profile={profile} />
    </StockReadingContext.Provider>);
    expect(html).toContain('data-explanation-overview="fund"');
    expect(html).toContain('투자설명서에서 확인할 점');
    expect(html).toContain('href="/read/return"');
    expect(html).not.toMatch(/data-company-overview|설비 투자|공장 투자|장비 수주/);
  });
  it('takes a semiconductor equipment maker from its product to the process, the report and two distinct reading paths', () => {
    const symbol = '036930.KQ';
    const profile = { classification: getStoredIndustry(symbol), business: companyBusinessProfile(symbol) };
    const root = getStockReadingPage({ kind: 'stock', id: symbol }, { symbol, profile })!;
    const overview = renderToStaticMarkup(<StockReadingContext.Provider value={{ root, href: ref => '/read/' + ref.id, open: () => {} }}>
      <StockCompanyOverview symbol={symbol} name="주성엔지니어링" profile={profile} />
    </StockReadingContext.Provider>);
    const intro = renderToStaticMarkup(<StockDetailIntroduction symbol={symbol} profile={profile} isFund={false} onOpen={() => {}} />);
    expect(intro).toContain('웨이퍼에 얇은 막을 입히는 장비');
    expect(intro).toContain('장비가 하는 일');
    expect(overview).not.toContain('웨이퍼에 얇은 막을 입히는 장비');
    expect(overview).toContain('증착 단면도');
    expect(overview).toContain(JUSUNG_PRODUCT_URL);
    expect(overview).toContain(JUSUNG_REPORT_URL);
    const next = ['atomic-layer-deposition', 'equipment-orders'];
    expect(root.links.slice(0, 2).map(link => link.ref.id)).toEqual(next);
    for (const id of next) {
      expect(overview).toContain(`data-reader-place="company:${id}"`);
      const topic = getStockReadingPage({ kind: 'topic', id }, { symbol, profile })!;
      expect(topic.links.length).toBeGreaterThanOrEqual(2);
      expect(topic.sources[0].url).toMatch(/^https:/);
    }
    expect(overview.indexOf(JUSUNG_PRODUCT_URL)).toBeLessThan(overview.indexOf('data-reader-place'));
    expect(overview).not.toMatch(/블룸에너지|제너럴 일렉트릭|장비 사진/);
  });
  it('only shows reviewed equipment when the listing and publication agree', () => {
    expect(companyBusinessProfile('036930').level).toBe('detailed');
    expect(companyBusinessProfile('036930.KS').level).toBe('missing');
    expect(companyBusinessProfile('036930', {
      symbol: '036930.KS', name: '다른 상장', status: 'not-covered', checkedAt: '2026-12-01',
    }).level).toBe('missing');
    const profile: SectorProfile = { business: { symbol: '036930.KQ', origin: 'engine', level: 'missing', sources: [], availability: 'rechecking' } };
    expect(renderToStaticMarkup(<StockDetailIntroduction symbol="036930.KQ" profile={profile} isFund={false} onOpen={() => {}} />)).toBe('');
    const html = renderToStaticMarkup(<StockCompanyOverview symbol="036930.KQ" name="주성엔지니어링" profile={profile} />);
    expect(html).toContain('근거를 다시 확인');
    expect(html).not.toMatch(/원자층|증착 단면도|jusung\.com/);
  });
  it.each(['005930', '005930.KS'])('continues the quote into a sourced business comparison for %s', symbol => {
    const context = { symbol, name: '삼성전자' };
    const root = getStockReadingPage({ kind: 'stock', id: symbol }, context)!;
    const overview = renderToStaticMarkup(<StockReadingContext.Provider value={{ root, href: ref => '/read/' + ref.id, open: () => {} }}>
      <StockCompanyOverview {...context} />
    </StockReadingContext.Provider>);
    const intro = renderToStaticMarkup(<StockDetailIntroduction symbol={symbol} isFund={false} />).replace(/<[^>]+>/g, '');
    expect(intro).toContain('스마트폰과 가전제품을 만들고');
    expect(overview.replace(/<[^>]+>/g, '')).not.toContain(intro);
    expect(overview).toContain('메모리 칩과 스마트폰·가전을 만들어요');
    const primary = overview.match(/<a[^>]+data-company-primary-source[^>]*>[\s\S]*?<\/a>/)?.[0];
    expect(primary).toContain('samsung-electronics-announces-fourth-quarter-and-fy-2025-results');
    expect(primary).toContain('삼성전자 2025년 4분기·연간 실적 발표');
    expect(overview.match(/samsung-electronics-announces-fourth-quarter-and-fy-2025-results/g)).toHaveLength(1);
    const comparison = overview.match(/<dl[^>]+data-business-comparison[^>]*>[\s\S]*?<\/dl>/)?.[0];
    expect(comparison).toContain('출하');
    expect(comparison).toContain('고가 제품');
    const peer = overview.match(/<p[^>]+data-company-peer-comparison[^>]*>[\s\S]*?<\/p>/)?.[0];
    expect(peer).toContain('href="/read/SNDK"');
    expect(peer).toContain('data-reader-place="lead:stock:SNDK"');
    expect(peer?.replace(/<[^>]+>/g, '')).toContain('샌디스크도 데이터를 보관하는 SSD를 만들어요');
    expect(overview.indexOf('data-business-comparison')).toBeLessThan(overview.indexOf('data-company-primary-source'));
    expect(overview.indexOf('data-company-primary-source')).toBeLessThan(overview.indexOf('data-company-peer-comparison'));
    expect(overview.indexOf('data-company-peer-comparison')).toBeLessThan(overview.indexOf('data-explanation-entry'));
    expect(overview).toContain('data-company-exploration-anchor');
    expect(overview).toContain('샌디스크 · 공식');
    expect(overview.match(/샌디스크/g)).toHaveLength(2);
    expect(overview).not.toContain('어떤 회사인가요?');
  });
  it('keeps the only available exchange product description in the company section', () => {
    const profile: SectorProfile = { classification: {
      symbol: '123455.KQ', name: '테스트', products: '온도 센서', source: 'kr', status: 'classified', checkedAt: '2026-11-30',
    } };
    const intro = renderToStaticMarkup(<StockDetailIntroduction symbol="123455.KQ" profile={profile} isFund={false} />);
    const overview = renderToStaticMarkup(<StockCompanyOverview symbol="123455.KQ" profile={profile} name="테스트" />);
    expect(intro).toBe('');
    const card = renderToStaticMarkup(<StockDetailIntroduction symbol="123455.KQ" profile={profile} isFund={false} onOpen={() => {}} />);
    expect(card).toContain('거래소 등록 제품');
    expect(card).toContain('온도 센서');
    expect(card).toContain('등록 정보 보기');
    expect(overview).toContain('온도 센서');
    expect(overview).toContain('한국거래소');
  });
  it.each(['loading', 'unavailable', 'rechecking'] as const)('withholds the comparison when the publication is %s', availability => {
    const profile: SectorProfile = { business: { symbol: '005930.KS', level: 'missing', origin: 'engine', availability, sources: [] } };
    const overview = renderToStaticMarkup(<StockCompanyOverview symbol="005930.KS" name="삼성전자" profile={profile} onRetry={() => {}} />);
    expect(overview).not.toContain('data-business-comparison');
    expect(overview).not.toContain('삼성전자 2025년');
    expect(overview.includes('회사 설명 다시 불러오기')).toBe(availability === 'unavailable');
  });
  it('shows verified revenue without opening an industry or business disclosure', () => {
    const html = renderToStaticMarkup(<StockCompanyOverview symbol="MSFT" name="마이크로소프트" />);
    expect(html.indexOf('Azure 등 클라우드 사용료')).toBeLessThan(html.indexOf('<details'));
    expect(html).toContain('2025 연차보고서');
  });
  it('does not turn a summary-only company into a fabricated revenue breakdown', () => {
    const html = renderToStaticMarkup(<StockCompanyOverview symbol="TSLA" name="테슬라" />);
    expect(html).toContain('자세한 수익 구조는 아직 정리하지 못했어요');
    expect(html).not.toContain('어떻게 돈을 버나요?');
  });
  it('labels unknown businesses as information rather than a company explanation', () => {
    const html = renderToStaticMarkup(<StockCompanyOverview symbol="UNKNOWN" name="미확인" />);
    expect(html).toContain('종목·업종 정보');
    expect(html).toContain('이 회사의 사업 소개는 주비에 아직 준비되지 않았어요');
    expect(html).not.toContain('어떤 회사인가요?');
    expect(html).not.toContain('<figure');
    expect(html).not.toContain('data-company-reading-guide');
  });
  it.each(['NFLX', '009150.KS', 'MSFT', 'TSLA'])('keeps fictional earnings out of %s and its reading guide closed', symbol => {
    const html = renderToStaticMarkup(<StockCompanyOverview symbol={symbol} name={symbol} profile={{ classification: getStoredIndustry(symbol) }} />);
    expect(html).not.toMatch(/20%|10%|기대에는 못 미쳤|시장 예상.*실제 결과/);
    expect(html).toMatch(/<details[^>]*data-company-reading-guide/);
    expect(html).not.toMatch(/<details[^>]*open/);
    expect(html).toContain('이 종목의 실적 평가나 등락 이유를 뜻하지 않아요');
  });
  it('keeps sourced business facts visible for Netflix, without a fictional market verdict', () => {
    const html = renderToStaticMarkup(<StockCompanyOverview symbol="NFLX" name="넷플릭스" />);
    expect(html).toContain('회원 구독료가 주된 수입');
    expect(html).toContain('광고주도 고객');
    expect(html).toContain('2025 연차보고서');
    expect(html).toContain('aria-label="사업 설명의 근거"');
    expect(html).not.toContain('아직 준비되지');
  });
});
