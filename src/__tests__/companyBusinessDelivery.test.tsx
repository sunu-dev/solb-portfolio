import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
const reader=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/companyBusiness/store',()=>({readPublishedBusiness:reader}));
import { GET } from '@/app/api/company-profile/route';
import StockCompanyOverview from '@/components/analysis/StockCompanyOverview';
import { companyBusinessProfile, isDetailEtp, readDetailCompanyProfile } from '@/lib/companyBusinessProfile';
import { getStockReadingPage } from '@/lib/stockReadingGraph';
import type { CompanyBusinessProfile } from '@/lib/companyBusinessProfile';
const source={label:'공식 사업보고서',url:'https://www.sec.gov/Archives/edgar/data/123/000000012326000001/report.htm',reviewedAt:'2026-11-01'};
const business:CompanyBusinessProfile={symbol:'JOOBITEST',level:'detailed',origin:'engine',version:'v1',validUntil:'2099-01-01T00:00:00Z',summary:'기업의 업무 데이터를 정리하는 소프트웨어와 지원 서비스를 제공하는 회사예요.',customers:'업무 정보를 관리해야 하는 기업이 고객이에요. 조직의 여러 담당자가 함께 정보를 이용해요.',revenue:'기업이 소프트웨어를 사용하는 구독료와 관련 지원 서비스 비용에서 매출을 얻어요.',watch:'구독료 매출과 서비스를 제공하는 비용을 함께 확인해요. 매출 증가만으로 이익을 판단하지 않아요.',sources:[source]};
beforeEach(()=>reader.mockReset());
describe('business engine delivery',()=>{
 it('retains the matching exchange name from a real 503 response but does not publish its business profile', async () => {
   reader.mockResolvedValue({ status: 'unavailable' });
   const failed = await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=340810'));
   expect(failed.status).toBe(503);
   const { data } = await failed.json();
   expect(data.classification.symbol).toBe('340810.KQ');
   expect(data.classification.name).toBe('시선AI');
   const profile = readDetailCompanyProfile('340810', failed.status, data);
   expect(profile.identityName).toBe('시선AI');
   expect(profile.business).toMatchObject({ symbol: '340810', level: 'missing', availability: 'unavailable' });
   expect(profile.business?.summary).toBeUndefined();
   for (const status of [200, 503]) {
     expect(readDetailCompanyProfile('005930.KS', status, data).business?.availability).toBe('unavailable');
     expect(readDetailCompanyProfile('005930.KS', status, data).identityName).toBeUndefined();
     expect(readDetailCompanyProfile('340810', status, { ...data, resolvedSymbol: '340810.KS' }).classification).toBeUndefined();
     expect(readDetailCompanyProfile('340810', status, { ...data, resolvedSymbol: '340810.KS' }).identityName).toBeUndefined();
   }
 });
 it.each([['030200.KS', 'KT'], ['030200', 'KT'], ['005930.KS', '삼성전자']])('names %s the way the search list and the press do', async (symbol, name) => {
   reader.mockResolvedValue({ status: 'unavailable' });
   const { data } = await (await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=' + symbol))).json();
   expect(data.classification.name).toBe(name);
 });
 it('retains only a verified ETP identity on 503, including bare Korean listing codes', async () => {
   reader.mockResolvedValue({ status: 'unavailable' });
   const response = await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=069500'));
   const { data } = await response.json();
   expect(response.status).toBe(503);
   const profile = readDetailCompanyProfile('069500', 503, data);
   expect(isDetailEtp(profile)).toBe(true);
   expect(profile.identityName).toBe('KODEX 200');
   expect(profile.classification).toBeUndefined();
   expect(profile.business?.availability).toBe('unavailable');
   const page = getStockReadingPage({ kind: 'stock', id: '069500.KS' }, { symbol: '069500.KS', profile });
   expect(page?.kindLabel).toBe('상장상품');
   expect(page?.sections).toEqual([]);
   expect(page?.sources).toEqual([]);
   for (const mismatch of ['069500.KQ', '005930.KS']) {
     const rejected = readDetailCompanyProfile(mismatch, 503, data);
     expect(isDetailEtp(rejected)).toBe(false);
     expect(rejected.identityName).toBeUndefined();
   }
 });
 it('keeps an ETF restricted even if a stale company projection is returned',async()=>{reader.mockResolvedValue({status:'published',profile:{...business,symbol:'SOXL'}});const {data}=await(await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=SOXL'))).json();expect(data.business.level).toBe('restricted');expect(data.business.summary).toBeUndefined();});
 it('serves only the public projection and does no generation on a read',async()=>{reader.mockResolvedValue({status:'published',profile:business});const response=await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=JOOBITEST'));const {data}=await response.json();expect(data.business.customers).toBe(business.customers);expect(data.business.origin).toBe('engine');expect(data.business).not.toHaveProperty('evidence');expect(data.business).not.toHaveProperty('review');expect(response.headers.get('cache-control')).toBe('public, s-maxage=60');expect(reader).toHaveBeenCalledExactlyOnceWith('JOOBITEST');});
 it('does not resurrect the old static company story after evidence is withdrawn',async()=>{reader.mockResolvedValue({status:'withheld'});const {data}=await(await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=NFLX'))).json();expect(data.business.level).toBe('missing');expect(data.business.origin).toBe('engine');expect(data.business.availability).toBe('rechecking');expect(data.business.summary).toBeUndefined();});
 it('does not cache a store failure as a successful company response',async()=>{reader.mockResolvedValue({status:'unavailable'});const response=await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=UNKNOWN'));const {data}=await response.json();expect(data.business.availability).toBe('unavailable');expect(response.status).toBe(503);expect(response.headers.get('cache-control')).toBe('no-store');expect(response.headers.get('retry-after')).toBe('2');});
 it('can return a prepared response on retry after a transient store failure',async()=>{reader.mockResolvedValueOnce({status:'unavailable'}).mockResolvedValueOnce({status:'published',profile:business});const request=()=>new NextRequest('https://joobi.kr/api/company-profile?symbol=JOOBITEST');const failed=await GET(request());expect(failed.status).toBe(503);expect(failed.headers.get('cache-control')).toBe('no-store');const recovered=await GET(request());expect(recovered.status).toBe(200);expect((await recovered.json()).data.business.customers).toBe(business.customers);expect(recovered.headers.get('cache-control')).toBe('public, s-maxage=60');});
 it('does not revive a potentially withdrawn static story during a store outage',async()=>{reader.mockResolvedValue({status:'unavailable'});const {data}=await(await GET(new NextRequest('https://joobi.kr/api/company-profile?symbol=NFLX'))).json();expect(data.business.level).toBe('missing');expect(data.business.availability).toBe('unavailable');expect(data.business.summary).toBeUndefined();});
 it('renders engine business sections, sources and the editorial nature of checkpoints',()=>{const html=renderToStaticMarkup(<StockCompanyOverview symbol="JOOBITEST" name="테스트" profile={{business}}/>);const text=html.replace(/<[^>]*>/g,'');expect(text).toContain(business.customers);expect(text).toContain(business.revenue);expect(text).toContain('주비의 점검 관점');expect(html).toContain(source.url);expect(text).not.toContain('아직 준비되지');});
 it('rejects stale or cross-company delivery before rendering',()=>{expect(companyBusinessProfile('OTHER',undefined,business).level).toBe('missing');expect(companyBusinessProfile('JOOBITEST',undefined,{...business,validUntil:'2020-01-01'}).availability).toBe('rechecking');const html=renderToStaticMarkup(<StockCompanyOverview symbol="NFLX" name="넷플릭스" profile={{business:{symbol:'NFLX',origin:'engine',level:'missing',sources:[],availability:'rechecking'}}}/>);expect(html).toContain('사업 소개의 근거를 다시 확인하고 있어요');expect(html).not.toContain('회원 구독료');});
});

describe('published source labels', () => {
  it.each([
    ['AMERICAN TOWER CORP /MA/ · 10-K 사업보고서', 'AMERICAN TOWER CORP · 10-K 사업보고서'],
    ['TOYOTA MOTOR CORP/ · 20-F 사업보고서', 'TOYOTA MOTOR CORP · 20-F 사업보고서'],
    ['VERTEX PHARMACEUTICALS INC / MA · 10-K 사업보고서', 'VERTEX PHARMACEUTICALS INC · 10-K 사업보고서'],
    ['LENNAR CORP /NEW/ · 10-K 사업보고서', 'LENNAR CORP · 10-K 사업보고서'],
    ['Apple Inc. · 10-K 사업보고서', 'Apple Inc. · 10-K 사업보고서'],
  ])('drops the SEC filing suffix from "%s" (2026-12-10 audit)', async (label, shown) => {
    const { secSourceLabel } = await import('@/lib/companyBusiness/delivery');
    expect(secSourceLabel(label)).toBe(shown);
  });
});
