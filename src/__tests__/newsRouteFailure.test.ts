import {afterAll,afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {memoryDataCache} from './helpers/memoryDataCache';
import {NextRequest} from 'next/server';
vi.mock('next/server', async importOriginal => ({ ...await importOriginal<typeof import('next/server')>(), after: (task: () => unknown) => { void task(); } }));
vi.mock('@/lib/serverLogger',()=>({logServerApi:vi.fn()}));
import {GET} from '@/app/api/news/route';
import {logServerApi} from '@/lib/serverLogger';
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
  request.mockRejectedValueOnce(Error('offline'));expect((await load()).status).toBe(504);
 });
 it('uses the Korean regional fallback before reporting failure',async()=>{
  request.mockRejectedValueOnce(Error('blocked')).mockResolvedValueOnce(feed(item('기사',new Date().toUTCString())));
  const result=await load('q=삼성전자');expect(result.status).toBe(200);expect((await result.json()).items).toHaveLength(1);expect(request).toHaveBeenCalledTimes(2);
 });
 it('reports an error if both regions fail',async()=>{
  request.mockRejectedValue(Error('offline'));expect((await load('q=삼성전자')).status).toBe(504);
 });
 it('filters future or invalid dates and respects short time windows',async()=>{
  request.mockResolvedValue(feed(item('now',new Date().toUTCString())+item('old',new Date(Date.now()-2*3600000).toUTCString())+item('future',new Date(Date.now()+86400000).toUTCString())));
  const response=await load('q=Microsoft&locale=en&maxHours=1');expect((await response.json()).items.map((row:{title:string})=>row.title)).toEqual(['now']);
 });
 describe('실패한 까닭을 남긴다',()=>{
  const timeout=()=>new DOMException('The operation was aborted due to timeout','TimeoutError');
  const why=['ko-KR News provider answered 429','en-US The operation was aborted due to timeout'];
  const spy={error:vi.spyOn(console,'error'),warn:vi.spyOn(console,'warn')};
  beforeEach(()=>{for(const log of Object.values(spy))log.mockReset();vi.mocked(logServerApi).mockReset();});
  afterAll(()=>{for(const log of Object.values(spy))log.mockRestore();});
  it('보일 기사가 하나도 없으면 답·DB 기록·서버 로그 모두에 구글의 답 번호와 시간 초과를 구분해 적는다',async()=>{
   request.mockResolvedValueOnce(new Response('',{status:429})).mockRejectedValueOnce(timeout());
   const response=await load('symbol=MU&maxHours=168');expect(response.status).toBe(502);
   expect((await response.json())._meta.attempts).toEqual([{locale:'ko-KR',status:'unavailable',count:0,reason:'News provider answered 429'},{locale:'en-US',status:'unavailable',count:0,reason:'The operation was aborted due to timeout'}]);
   expect(logServerApi).toHaveBeenCalledExactlyOnceWith('api_news',expect.objectContaining({refused:true,kept:false,why}));
   expect(spy.error).toHaveBeenCalledExactlyOnceWith('[news] MU failed:',why.join(' / '));expect(spy.warn).not.toHaveBeenCalled();
  });
  it('한쪽 검색만 실패하면 기사를 보이고 경고로만 적는다. 사람이 적은 검색어는 서버 로그에 남기지 않는다',async()=>{
   request.mockResolvedValueOnce(new Response('',{status:429})).mockResolvedValueOnce(feed(item('기사',new Date().toUTCString())));
   expect((await load('q=비밀 검색어')).status).toBe(200);
   expect(logServerApi).toHaveBeenCalledExactlyOnceWith('api_news',expect.objectContaining({refused:true,why:[why[0]]}));
   expect(spy.warn).toHaveBeenCalledExactlyOnceWith('[news] search partly failed:',why[0]);expect(spy.error).not.toHaveBeenCalled();
  });
  it('거절된 검색이 하나라도 있으면 502, 모두 답이 오지 않은 것이면 504로 알려 브라우저가 다시 물을지 정하게 한다',async()=>{
   const refusal=()=>new Response('',{status:429}),page=()=>new Response('<html>unusual traffic</html>'),offline=()=>new TypeError('fetch failed');
   for(const [first,second,status] of [[refusal(),refusal(),502],[page(),timeout(),502],[timeout(),refusal(),502],[timeout(),timeout(),504],[offline(),feed(),504]] as const){
    request.mockReset();for(const answer of [first,second])if(answer instanceof Response)request.mockResolvedValueOnce(answer);else request.mockRejectedValueOnce(answer);
    const response=await load('symbol=MU&maxHours=168');expect([response.status,response.headers.get('cache-control'),request.mock.calls.length]).toEqual([status,'no-store',2]);
   }
  });
  it('실패가 없으면 아무것도 적지 않는다',async()=>{
   request.mockImplementation(async()=>feed(item('기사',new Date().toUTCString())));
   const response=await load();expect((await response.json())._meta.attempts[0]).toEqual({locale:'en-US',status:'ok',count:1});
   expect(vi.mocked(logServerApi).mock.calls[0][1]).not.toHaveProperty('why');expect(spy.error).not.toHaveBeenCalled();expect(spy.warn).not.toHaveBeenCalled();
  });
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
  expect(response.status).toBe(504);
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

describe('구글이 거절할 때 찾아 둔 기사로 채우기',()=>{
 const start=Date.parse('2026-12-26T01:10:00+09:00'),refused=()=>new Response('',{status:429});
 const story=(title:string,hoursAgo=1,source='Source')=>item(title,new Date(Date.now()-hoursAgo*3600000).toUTCString(),source);
 const later=(hours:number)=>vi.setSystemTime(start+hours*3600000);
 /** 검색마다 줄 답을 정한다. 우리말(ko-KR), 다른 지역 우리말(ko-US), 영어(en-US) 가운데 적지 않은 검색은 거절된다. */
 const google=(answers:Partial<Record<'ko-KR'|'ko-US'|'en-US',string>>)=>{request.mockReset();request.mockImplementation(async(url:string)=>{
  const params=new URL(url).searchParams,body=answers[`${params.get('hl')}-${params.get('gl')}` as 'ko-KR'];return body===undefined?refused():feed(body);});};
 const open=async(params:string)=>{const response=await load(params),body=await response.json();
  return {status:response.status,cache:response.headers.get('cache-control'),meta:body._meta,titles:body.items.map((row:{title:string})=>row.title)};};
 beforeEach(()=>{memoryDataCache();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(start);});
 afterEach(()=>vi.useRealTimers());
 const samsung='symbol=005930.KS&maxHours=168',micron='symbol=MU&maxHours=168';

 it('두 검색이 모두 거절되면 오류 대신 찾아 둔 기사를 보이고, 언제 찾았는지 알리고, 1분만 둔다',async()=>{
  google({'ko-KR':story('삼성전자, 평택 공장 착공')+story('삼성전자, 배당 확대',20)});
  const first=await open(samsung);
  expect(first).toMatchObject({status:200,cache:'public, s-maxage=300, stale-while-revalidate=300',meta:{status:'ok'}});
  expect(first.meta.keptAt).toBeUndefined();
  later(26);google({});
  expect(await open(samsung)).toMatchObject({status:200,cache:'public, s-maxage=60',titles:first.titles,
   meta:{status:'partial',keptAt:new Date(start).toISOString(),checkedAt:new Date(start+26*3600000).toISOString(),attempts:[{status:'kept',count:2},{status:'unavailable'}]}});
 });
 it('찾아 둔 기사를 다시 보였다고 해서 새로 찾은 것으로 치지 않는다',async()=>{
  google({'ko-KR':story('삼성전자, 평택 공장 착공')});await open(samsung);
  google({});later(30);expect((await open(samsung)).status).toBe(200);
  later(49);expect(await open(samsung)).toMatchObject({status:502,cache:'no-store'});
 });
 it('그사이 빈 답이 왔어도 그것을 남기지 않고 그전에 찾은 기사를 보인다',async()=>{
  google({'ko-KR':story('삼성전자, 평택 공장 착공')});await open(samsung);
  later(3);google({'ko-KR':'','ko-US':''});expect(await open(samsung)).toMatchObject({status:200,cache:'no-store',titles:[],meta:{status:'empty'}});
  later(4);google({});expect((await open(samsung)).titles).toEqual(['삼성전자, 평택 공장 착공']);
 });
 it('그사이 검색 기간을 벗어난 기사는 빼고, 남는 기사가 없으면 오류로 알린다',async()=>{
  google({'ko-KR':story('삼성전자, 평택 공장 착공',2)+story('삼성전자, 배당 확대',20)});await open('symbol=005930.KS&maxHours=24');
  google({});later(6);expect((await open('symbol=005930.KS&maxHours=24')).titles).toEqual(['삼성전자, 평택 공장 착공']);
  later(23);expect((await open('symbol=005930.KS&maxHours=24')).status).toBe(502);
 });
 it('미국 회사는 우리말 검색만 거절돼도 찾아 둔 우리말 기사를 앞에 두고 모자란 자리만 지금 찾은 영어로 채운다',async()=>{
  const korean=['새 공장 가동','배당 유지','공급 계약 체결'].map(title=>`마이크론, ${title}`),english=story('Micron raises capex plan')+story('Micron signs supply deal',5)+story('Micron opens a design center',9);
  google({'ko-KR':korean.map((title,i)=>story(title,i+1)).join(''),'en-US':english});await open(micron);
  later(3);google({'en-US':english});
  const answer=await open(micron);
  expect(answer.titles).toEqual([...korean,'Micron raises capex plan','Micron signs supply deal']);
  expect(answer.meta).toMatchObject({status:'partial',keptAt:new Date(start).toISOString()});
 });
 it('찾아 둔 우리말 기사가 다섯 건이면 영어로 더 묻지 않는다',async()=>{
  const korean=['새 공장 가동','배당 유지','공급 계약 체결','새 CFO 선임','투자 확대'].map((title,i)=>story(`마이크론, ${title}`,i+1)).join('');
  google({'ko-KR':korean});await open(micron);
  later(3);google({'en-US':story('Micron raises capex plan')});
  expect((await open(micron)).titles).toHaveLength(5);
  expect(request).toHaveBeenCalledOnce();
 });
 it('영어 검색만 거절되면 찾아 둔 영어 기사로 모자란 자리를 채우고 그때를 알린다',async()=>{
  const korean=story('마이크론, 새 공장 가동');
  google({'ko-KR':korean,'en-US':story('Micron raises capex plan')});await open(micron);
  later(3);google({'ko-KR':story('마이크론, 배당 유지')});
  expect(await open(micron)).toMatchObject({titles:['마이크론, 배당 유지','Micron raises capex plan'],meta:{status:'partial',keptAt:new Date(start).toISOString()}});
 });
 it('두 목록을 함께 쓰면 더 오래된 때를 알린다',async()=>{
  google({'ko-KR':story('마이크론, 새 공장 가동')});await open(micron);
  later(3);google({'en-US':story('Micron raises capex plan')});await open(micron);
  later(5);google({});
  expect(await open(micron)).toMatchObject({titles:['마이크론, 새 공장 가동','Micron raises capex plan'],meta:{keptAt:new Date(start).toISOString()}});
 });
 it('찾아 둔 우리말 기사가 없으면 영어 기사로 다섯 자리가 차도 다 확인하지 못했다고 알리고 1분만 둔다',async()=>{
  google({'en-US':['raises capex plan','signs supply deal','opens a design center','names new CFO','wins patent case'].map((title,i)=>story(`Micron ${title}`,i+1)).join('')});
  const answer=await open(micron);
  expect(answer).toMatchObject({status:200,cache:'public, s-maxage=60',meta:{status:'partial'}});
  expect(answer.titles).toHaveLength(5);
  expect(answer.meta.keptAt).toBeUndefined();
 });
 it('국내 회사는 다른 지역에서 지금 찾은 기사를 앞에 두고 모자란 자리만 찾아 둔 기사로 채운다',async()=>{
  google({'ko-KR':story('삼성전자, 평택 공장 착공')});await open(samsung);
  later(3);google({'ko-US':story('삼성전자, 배당 확대')});
  expect(await open(samsung)).toMatchObject({titles:['삼성전자, 배당 확대','삼성전자, 평택 공장 착공'],meta:{status:'partial',keptAt:new Date(start).toISOString()}});
 });
 it('다른 지역에서 찾은 기사가 다섯 건이 안 되고 찾아 둔 기사도 없으면 다 확인하지 못했다고 알린다',async()=>{
  google({'ko-US':story('삼성전자, 배당 확대')});
  const answer=await open(samsung);
  expect(answer).toMatchObject({status:200,cache:'public, s-maxage=60',titles:['삼성전자, 배당 확대'],meta:{status:'partial'}});
  expect(answer.meta.keptAt).toBeUndefined();
 });
 it('다른 지역에서 지금 찾은 기사로 다섯 자리가 차면 거절이 없던 때와 똑같이 답한다',async()=>{
  const live=['배당 확대','신입 채용','특허 등록','새 CFO 선임','투자 확대'].map((title,i)=>story(`삼성전자, ${title}`,i+1)).join('');
  google({'ko-KR':story('삼성전자, 평택 공장 착공')});await open(samsung);
  later(3);google({'ko-US':live});
  const answer=await open(samsung);
  expect(answer).toMatchObject({cache:'public, s-maxage=300, stale-while-revalidate=300',meta:{status:'ok'}});
  expect(answer.titles).toHaveLength(5);expect(answer.meta.keptAt).toBeUndefined();
 });
 it('검색 주소가 같아도 다른 규칙으로 고른 목록은 쓰지 않는다',async()=>{
  google({'ko-KR':story('비에이치 주가 급등…삼성전자 고객사 확대 기대')});
  expect((await open(`q=${encodeURIComponent('삼성전자 주가 when:7d')}&maxHours=168`)).titles).toHaveLength(1);
  const asked=request.mock.calls.map(([url])=>url);
  google({});expect((await open(samsung)).status).toBe(502);
  expect(asked).toContain(request.mock.calls[0][0]);
 });
 it('시장 소식과 주요 경제도 찾아 둔 목록을 보인다',async()=>{
  for(const params of ['q=코스피&maxHours=24','topic=BUSINESS']){
   vi.setSystemTime(start);google({'ko-KR':story('코스피 사상 최고',30)+story('코스닥 새 지수 도입',2)});
   const {titles}=await open(params);expect(titles.length).toBeGreaterThan(0);
   later(5);google({});expect(await open(params)).toMatchObject({status:200,titles,meta:{status:'partial'}});
  }
 });
});
