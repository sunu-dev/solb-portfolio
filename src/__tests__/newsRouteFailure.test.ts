import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
vi.mock('@/lib/serverLogger',()=>({logServerApi:vi.fn()}));
import {GET} from '@/app/api/news/route';
const feed=(body='')=>new Response(`<rss><channel>${body}</channel></rss>`);
const item=(title:string,date:string,source='Source')=>`<item><title>${title} - ${source}</title><link>https://example.com/${title}</link><pubDate>${date}</pubDate><source>${source}</source></item>`;
let request:ReturnType<typeof vi.fn>;
beforeEach(()=>{request=vi.fn();vi.stubGlobal('fetch',request)});
afterEach(()=>vi.unstubAllGlobals());
const load=(params='q=Microsoft&locale=en')=>GET(new NextRequest(`http://localhost/api/news?${params}`));
describe('news provider failures',()=>{
 it.each([new Response('blocked',{status:429}),new Response('<html>blocked</html>')])('does not turn a failed/blocked provider into an empty feed',async response=>{
  request.mockResolvedValue(response);const result=await load();expect(result.status).toBe(502);expect(result.headers.get('cache-control')).toBe('no-store');
 });
 it('does not cache a truncated RSS response as a valid empty result',async()=>{
  request.mockResolvedValue(new Response('<rss><channel><item><title>Partial'));
  const response=await load();
  expect(response.status).toBe(502);expect(response.headers.get('cache-control')).toBe('no-store');
 });
 it('distinguishes valid empty feeds from a network failure',async()=>{
  request.mockResolvedValueOnce(feed());expect((await load()).status).toBe(200);
  request.mockRejectedValueOnce(Error('offline'));expect((await load()).status).toBe(502);
 });
 it('uses the Korean regional fallback before reporting failure',async()=>{
  request.mockRejectedValueOnce(Error('blocked')).mockResolvedValueOnce(feed(item('기사',new Date().toUTCString())));
  const result=await load('q=삼성전자');expect(result.status).toBe(200);expect((await result.json()).items).toHaveLength(1);expect(request).toHaveBeenCalledTimes(2);
 });
 it('reports an error if both regions fail',async()=>{
  request.mockRejectedValue(Error('offline'));expect((await load('q=삼성전자')).status).toBe(502);
 });
 it('filters future or invalid dates and respects short time windows',async()=>{
  request.mockResolvedValue(feed(item('now',new Date().toUTCString())+item('old',new Date(Date.now()-2*3600000).toUTCString())+item('future',new Date(Date.now()+86400000).toUTCString())));
  const response=await load('q=Microsoft&locale=en&maxHours=1');expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['now']);
 });
 it.each(['NaN','-1','0','721'])('rejects invalid window %s without querying a provider',async hours=>{
  expect((await load(`q=Microsoft&maxHours=${hours}`)).status).toBe(400);expect(request).not.toHaveBeenCalled();
 });
});

describe('company feed window and identity', () => {
 it('bounds upstream company search so old relevance-ranked stories do not conceal recent coverage',async()=>{
  request.mockImplementation(async(url:string)=>{
   const q=new URL(url).searchParams.get('q')??'';
   return feed(q.includes('when:7d')
    ? item('코아스템켐온, 제조소 변경허가 신청',new Date(Date.now()-4*86400000).toUTCString())
      +item('다른 회사의 공급 계약',new Date().toUTCString())
      +item('코아스템켐온 예전 기사',new Date(Date.now()-20*86400000).toUTCString())
    :item('코아스템켐온 예전 기사',new Date(Date.now()-20*86400000).toUTCString()));
  });
  const response=await load('symbol=166480.KQ&maxHours=168');
  expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['코아스템켐온, 제조소 변경허가 신청']);
 });
 it('never reports no news when an empty search is followed by an unavailable fallback', async () => {
  request.mockResolvedValueOnce(feed()).mockRejectedValueOnce(Error('timeout'));
  const response = await load('symbol=166480.KQ&maxHours=168');
  expect(response.status).toBe(502);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect((await response.json())._meta).toMatchObject({status:'unavailable',attempts:[{status:'empty'},{status:'unavailable'}]});
 });
 it('searches again by name when the first search only finds a personal post',async()=>{
  const now=new Date().toUTCString();
  request.mockResolvedValueOnce(feed(item('셀바스AI 심층 기업 분석',now,'브런치'))).mockResolvedValueOnce(feed(item('셀바스AI, 음성인식 공급 계약',now)));
  const response=await load('symbol=108860.KQ&maxHours=168');
  expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['셀바스AI, 음성인식 공급 계약']);
 });
 it('searches again by name when the first search only finds templated analysis, and keeps that analysis last',async()=>{
  const now=new Date().toUTCString(),earlier=new Date(Date.now()-3*86400000).toUTCString();
  request.mockResolvedValueOnce(feed(item('마이크론 주가, 저항선 부근 횡보',now,'Traders Union')+item('삼성전자 급등…마이크론 고객 이동 기대',earlier)))
   .mockResolvedValueOnce(feed(item('Is Micron Stock a Buy Right Now?',now,'The Motley Fool')+item('Micron opens new Idaho plant',earlier)));
  const body=await (await load('symbol=MU&maxHours=168')).json();
  expect(request.mock.calls[1][0]).toContain('ceid=US:en');
  expect(body.items.map((row:{title:string;aboutOther?:true;templated?:true})=>[row.title,!!row.aboutOther,!!row.templated])).toEqual([
   ['Micron opens new Idaho plant',false,false],['삼성전자 급등…마이크론 고객 이동 기대',true,false],['Is Micron Stock a Buy Right Now?',false,true],['마이크론 주가, 저항선 부근 횡보',false,true]]);
 });
 it('does not search again for a Korean company when one story of its own sits behind newer templated analysis',async()=>{
  const now=new Date().toUTCString(),earlier=new Date(Date.now()-3*86400000).toUTCString();
  request.mockResolvedValueOnce(feed(item('삼성전자 주가, 저항선 부근 횡보',now,'Traders Union')+item('삼성전자, 평택 공장 착공',earlier)));
  const body=await (await load('symbol=005930.KS&maxHours=168')).json();
  expect(request).toHaveBeenCalledOnce();
  expect(body.items.map((row:{title:string})=>row.title)).toEqual(['삼성전자, 평택 공장 착공','삼성전자 주가, 저항선 부근 횡보']);
 });
 it('leads a company page with the newest story and what several outlets covered, and leaves topics and free searches in date order',async()=>{
  const ago=(hours:number)=>new Date(Date.now()-hours*3600000).toUTCString();
  const rows=[['삼성전자, 사내 봉사단 발족',1],['삼성전자, 장비 안전 점검',2],['삼성전자, 신입 사원 공개 채용',3],['삼성전자, 대학에 장비 기증',4],['삼성전자, 청년 창업 지원',5],['삼성전자 대표 전격 교체, 후임에 재무 책임자',100],['대표 교체한 삼성전자, 후임은 재무 책임자',101]] as const;
  request.mockImplementation(async()=>feed(rows.map(([title,hours])=>item(title,ago(hours),`매체 ${hours}`)).join('')));
  const titles=async(params:string)=>(await (await load(params)).json()).items.map((row:{title:string})=>row.title),byDate=rows.map(([title])=>title);
  expect(await titles('symbol=005930.KS&maxHours=168')).toEqual([byDate[0],byDate[5],byDate[1],byDate[2],byDate[3],byDate[4],byDate[6]]);
  expect(await titles('q=삼성전자&maxHours=168')).toEqual(byDate.slice(0,5));
  expect(await titles('topic=BUSINESS&maxHours=168')).toEqual(byDate);
 });
 it('keeps every Korean story about a US company and fills the rest of the five places with English ones chosen the same way',async()=>{
  const ago=(hours:number)=>new Date(Date.now()-hours*3600000).toUTCString();
  request.mockResolvedValueOnce(feed(item('마이크론 주가, 저항선 부근 횡보',ago(1),'Traders Union')+item('마이크론, 아이다호 새 공장 가동',ago(140))+item('마이크론, 배당 유지',ago(150))))
   .mockResolvedValueOnce(feed(item('Micron opens a design center',ago(90))+item('Micron raises capex plan',ago(2))+item('Is Micron Stock a Buy Right Now?',ago(1),'The Motley Fool')
    +item('Micron raises capex plan',ago(3),'Another outlet')+item('Micron signs supply deal',ago(30))+item('Micron names finance chief from Intel',ago(50))+item('Intel finance chief joins Micron',ago(51),'Another outlet')));
  const body=await (await load('symbol=MU&maxHours=168')).json();
  expect(request.mock.calls[1][0]).toContain('ceid=US:en');
  expect(body.items.map((row:{title:string})=>row.title)).toEqual(['마이크론, 아이다호 새 공장 가동','마이크론, 배당 유지','Micron raises capex plan','Micron names finance chief from Intel','Micron signs supply deal','마이크론 주가, 저항선 부근 횡보']);
 });
 it('leaves a place empty rather than filling it with templated English analysis',async()=>{
  const now=new Date().toUTCString();
  request.mockResolvedValueOnce(feed(item('마이크론, 아이다호 새 공장 가동',now)))
   .mockResolvedValueOnce(feed(item('Is Micron Stock a Buy Right Now?',now,'The Motley Fool')+item('Micron signs supply deal',now)));
  expect((await (await load('symbol=MU&maxHours=168')).json()).items.map((row:{title:string})=>row.title)).toEqual(['마이크론, 아이다호 새 공장 가동','Micron signs supply deal']);
 });
 it('does not search in English when Korean stories already fill the five places',async()=>{
  const now=new Date().toUTCString();
  request.mockResolvedValueOnce(feed(['새 공장 가동','배당 유지','공급 계약 체결','새 CFO 선임','투자 확대'].map(title=>item(`마이크론, ${title}`,now)).join('')));
  expect((await (await load('symbol=MU&maxHours=168')).json()).items).toHaveLength(5);
  expect(request).toHaveBeenCalledOnce();
 });
 it('keeps the Korean stories when the English search that would fill the page fails',async()=>{
  request.mockResolvedValueOnce(feed(item('마이크론, 아이다호 새 공장 가동',new Date().toUTCString()))).mockRejectedValueOnce(Error('timeout'));
  const response=await load('symbol=MU&maxHours=168');
  expect(response.status).toBe(200);
  expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['마이크론, 아이다호 새 공장 가동']);
 });
 it('checks English company coverage when Korean US-company news is empty',async()=>{
  request.mockResolvedValueOnce(feed()).mockResolvedValueOnce(feed(item('CarGurus reports new product',new Date().toUTCString())));
  const response=await load('symbol=CARG&maxHours=168');
  expect((await response.json()).items).toHaveLength(1);
  expect(request.mock.calls[1][0]).toContain('ceid=US:en');
  expect(new URL(request.mock.calls[1][0]).searchParams.get('q')).toContain('when:7d');
 });
 it('uses the same issuer search and seven-day filter regardless of a numeric display-name hint',async()=>{
  const date=new Date(Date.now()-4*86400000).toUTCString();
  request.mockImplementation(async()=>feed(item('코아스템켐온, 공급 재개',date)));
  const plain=await (await load('symbol=166480.KQ&maxHours=168')).json();
  const hinted=await (await load('q=166480.KQ%20주가&symbol=166480.KQ&locale=ko&maxHours=168')).json();
  expect(plain.items).toHaveLength(1);expect(hinted.items).toEqual(plain.items);
  expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
 });
 it('decodes XML entities before company matching and preserves encoded link parameters',async()=>{
  const date=new Date().toUTCString();
  request.mockResolvedValue(feed(`<item data-provider="news"><title>AT&amp;T announces results - Source</title><link>https://example.com/article?a=1&amp;b=2</link><pubDate>${date}</pubDate><source>Source</source></item>`));
  const response=await load('symbol=T&q=AT%26T&locale=en&maxHours=168');
  expect((await response.json()).items).toMatchObject([{title:'AT&T announces results',link:'https://example.com/article?a=1&b=2'}]);
 });
 it('keeps five-day-old company articles while rejecting another affiliate',async()=>{
  request.mockResolvedValue(feed(item('삼성SDI 실적',new Date().toUTCString())+item('삼성전자 실적',new Date(Date.now()-5*86400000).toUTCString())));
  const response=await load('symbol=005930.KS&q=삼성전자&maxHours=168');
  expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['삼성전자 실적']);
 });
 it('searches by the name the press uses and moves stories about another company to the end',async()=>{
  const now=new Date().toUTCString();
  request.mockResolvedValue(feed(['KT&amp;G, 출소자 사회 복귀 돕는다','LG유플러스 급등…KT 고객 이동 기대','좌완 박성웅 KT 위즈행','KT, AI 경쟁자도 고객으로 동맹 전환'].map(title=>item(title,now)).join('')));
  const response=await load('symbol=030200.KS&q=케이티&maxHours=168');
  expect(new URL(request.mock.calls[0][0]).searchParams.get('q')).toBe('KT 주가 when:7d');
  expect((await response.json()).items.map((row:{title:string;aboutOther?:true})=>[row.title,!!row.aboutOther])).toEqual([['KT, AI 경쟁자도 고객으로 동맹 전환',false],['LG유플러스 급등…KT 고객 이동 기대',true]]);
 });
 it('searches by name once more when the first results are only about a person, and keeps them last',async()=>{
  const now=new Date().toUTCString(),gossip=item('SOOP 방송인 실물 얼굴 관심',now);
  request.mockResolvedValueOnce(feed(gossip)).mockResolvedValueOnce(feed(gossip+item('SOOP, 스트리머 대상 개최',now)));
  const body=await (await load('symbol=067160.KQ&maxHours=168')).json();
  expect(request.mock.calls.map(([url])=>new URL(url).searchParams.get('q'))).toEqual(['SOOP 주가 when:7d','"SOOP" when:7d']);
  expect(body.items.map((row:{title:string;aboutOther?:true})=>[row.title,!!row.aboutOther])).toEqual([['SOOP, 스트리머 대상 개최',false],['SOOP 방송인 실물 얼굴 관심',true]]);
 });
 it('keeps the first results when that second search fails',async()=>{
  request.mockResolvedValueOnce(feed(item('LG유플러스 급등…KT 고객 이동 기대',new Date().toUTCString()))).mockRejectedValueOnce(Error('timeout'));
  const response=await load('symbol=030200.KS&maxHours=168');
  expect(response.status).toBe(200);
  expect((await response.json()).items).toMatchObject([{title:'LG유플러스 급등…KT 고객 이동 기대',aboutOther:true}]);
 });
 it('tries an exact alias after an empty primary query, without accepting a different company',async()=>{
  request.mockResolvedValueOnce(feed()).mockResolvedValueOnce(feed(item('Samsung Electronics expands chip production',new Date().toUTCString())+item('Samsung SDI battery contract',new Date().toUTCString())));
  const response=await load('symbol=005930.KS&q=삼성전자&maxHours=168');
  expect((await response.json()).items).toHaveLength(1);
  expect(decodeURIComponent(request.mock.calls[1][0])).toContain('"Samsung Electronics"');
 });
});
