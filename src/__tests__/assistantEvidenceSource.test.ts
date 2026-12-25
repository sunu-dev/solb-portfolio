import { afterEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ market: vi.fn(), companies: vi.fn(), policies: vi.fn() }));
vi.mock('@/lib/marketWatchStore', () => ({ readMarketWatch: state.market }));
vi.mock('@/lib/marketCause/companyPublication', () => ({ readCompanyExplanations: state.companies }));
vi.mock('@/lib/marketCause/officialPublication', () => ({ readOfficialPolicies: state.policies }));
import { collectAssistantEvidence } from '@/lib/assistantEvidenceSource';
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); });
it('collects same-period industry data, distinguishes market headlines, and keeps reporting collected more than three hours ago and shares public fetches', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-11-04T07:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [{ kind: 'market-news', market: 'us', sectors: [], lastObservedAt: '2026-11-03T23:00:00Z', sources: [
    { title: '미국 시장 마감 보도', label: '보도', at: '2026-11-03T22:00:00Z', url: 'https://example.com/same-day' },
    { title: '다음 날 새 사건', label: '보도', at: '2026-11-04T06:00:00Z', url: 'https://example.com/next-day' },
  ] }] });
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes('news.google')) return new Response('<rss><channel></channel></rss>');
    return Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-11-03T21:00:00Z') / 1000, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
      timestamp: ['2026-11-02', '2026-11-03'].map(d => Date.parse(d + 'T14:30:00Z') / 1000), indicators: { quote: [{ close: [100, 102] }] } }] } });
  }); vi.stubGlobal('fetch', fetcher);
  const first = collectAssistantEvidence('MU', '1d'); const second = collectAssistantEvidence('MU', '1d');
  expect(first).toBe(second); const packet = await first;
  expect(packet.comparisons.map(q => q.symbol)).toEqual(['^GSPC', 'SOXX']);
  expect(packet.evidence.find(e => e.id === 'M1')).toMatchObject({ kind: 'headline', scope: 'market', timing: 'after-price', title: '미국 시장 마감 보도' });
  expect(packet.evidence.some(e => e.url.includes('next-day'))).toBe(false);
  expect(state.market).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.some(([url]) => url.includes('/SOXX?'))).toBe(true);
});

it('separates yesterday from latest in the cache and bounds all quotes and news to the same completed day', async () => {
  vi.useFakeTimers(); const now=Date.parse('2026-11-06T16:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({cards:[],warnings:[]});state.policies.mockResolvedValue({cards:[],warnings:[]});
  state.market.mockResolvedValue({servedAt:new Date(now).toISOString(),runs:[],events:[{kind:'market-news',market:'us',sectors:[],sources:[
    {title:'Nasdaq on prior session',label:'보도',at:'2026-11-05T20:00:00Z',url:'https://example.com/prior'},
    {title:'Nasdaq in new session',label:'보도',at:'2026-11-06T15:00:00Z',url:'https://example.com/new'},
  ]}]});
  const fetcher=vi.fn(async(url:string)=>url.includes('news.google')?new Response('<rss><channel></channel></rss>'):Response.json({chart:{result:[{
    meta:{regularMarketTime:now/1000,currency:'USD',exchangeTimezoneName:'America/New_York'},
    timestamp:['2026-11-04','2026-11-05','2026-11-06'].map(day=>Date.parse(day+'T14:30:00Z')/1000),indicators:{quote:[{close:[100,90,95]}]},
  }]}}));vi.stubGlobal('fetch',fetcher);
  const prior=await collectAssistantEvidence('MU','1d',false,'previous');
  const latest=await collectAssistantEvidence('MU','1d');
  expect(prior.session?.throughDay).toBe('2026-11-05');
  expect(prior.price).toMatchObject({day:'2026-11-05',baselineDay:'2026-11-04',price:90});
  expect(prior.comparisons.map(price=>price.day)).toEqual(['2026-11-05','2026-11-05']);
  expect(prior.evidence.some(source=>source.url==='https://example.com/new')).toBe(false);
  expect(prior.evidence.some(source=>source.url==='https://example.com/prior')).toBe(true);
  expect(latest.price).toMatchObject({day:'2026-11-06',price:95});
  expect(latest.evidence.some(source=>source.url==='https://example.com/new')).toBe(true);
});

it('does not silently retrieve current evidence when the requested market calendar is unknown', async () => {
  vi.useFakeTimers();vi.setSystemTime(Date.parse('2030-11-06T16:00:00Z'));
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  expect(await collectAssistantEvidence('MU','1d',false,'previous')).toMatchObject({sessionUnavailable:true,evidence:[],comparisons:[]});
  expect(fetcher).not.toHaveBeenCalled();
});

it('compares explicit US industries using ETFs while retaining the same dated market overview and distinct cache entries', async () => {
  vi.useFakeTimers(); const now=Date.parse('2026-11-06T16:00:00Z');vi.setSystemTime(now);
  state.companies.mockResolvedValue({cards:[],warnings:[]});state.policies.mockResolvedValue({cards:[],warnings:[]});state.market.mockResolvedValue({events:[],runs:[],servedAt:new Date(now).toISOString()});
  const fetcher=vi.fn(async(url:string)=>Response.json({chart:{result:[{meta:{regularMarketTime:now/1000,currency:'USD',exchangeTimezoneName:'America/New_York'},timestamp:['2026-11-04','2026-11-05','2026-11-06'].map(day=>Date.parse(day+'T14:30:00Z')/1000),indicators:{quote:[{close:[100,url.includes('SOXX') ? 90 : 102,95]}]}}]}}));vi.stubGlobal('fetch',fetcher);
  const market=await collectAssistantEvidence('^GSPC','1d',false,'previous');
  const chips=await collectAssistantEvidence('^GSPC','1d',false,'previous',['semiconductors']);
  const both=await collectAssistantEvidence('^GSPC','1d',false,'previous',['semiconductors','technology']);
  expect(market.comparisons).toEqual([]);
  expect(chips.price).toMatchObject({symbol:'SOXX',changePercent:-10,day:'2026-11-05'});
  expect(chips.industryFocus).toEqual(['semiconductors']);
  expect(chips.comparisons).toMatchObject([{symbol:'^GSPC',changePercent:2,day:'2026-11-05',baselineDay:'2026-11-04'}]);
  expect(both.comparisons.map(price=>price.symbol)).toEqual(['XLK','^GSPC']);
  expect(both.comparisons.every(price=>price.day===both.price?.day&&price.baselineDay===both.price?.baselineDay)).toBe(true);
  expect(await collectAssistantEvidence('^GSPC','1d',false,'previous',['technology','semiconductors'])).toBe(both);
  expect(fetcher.mock.calls.length).toBe(6);
  const tech = await collectAssistantEvidence('^GSPC','1d',false,'previous',['technology']);
  expect(tech.price?.symbol).toBe('XLK');
  expect(market.price?.symbol).toBe('^GSPC');
});

it('keeps yesterday separate while checking today for a two-date question',async()=>{
 vi.useFakeTimers();const now=Date.parse('2026-11-17T04:30:00Z');vi.setSystemTime(now);
 state.companies.mockResolvedValue({cards:[]});state.policies.mockResolvedValue({cards:[]});state.market.mockResolvedValue({events:[],runs:[]});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('news.google')?new Response('<rss><channel/></rss>'):Response.json({chart:{result:[{
 meta:{regularMarketTime:now/1000,currency:'KRW',exchangeTimezoneName:'Asia/Seoul'},timestamp:['2026-11-13','2026-11-16','2026-11-17'].map(d=>Date.parse(d+'T00:00:00Z')/1000),indicators:{quote:[{close:[100,126,120]}]},
 }]}})));
 const {collectAssistantQuestionEvidence}=await import('@/lib/assistantEvidenceSource');
 const p=await collectAssistantQuestionEvidence({text:'어제 시선ai는 왜오른거야?? 오늘은 떨어지네',symbol:'340810.KQ',period:'1d',sessionReference:'previous',unclearTerms:[]});
 expect(p.price).toMatchObject({day:'2026-11-16',price:126});
 expect(p.latestPrice).toMatchObject({day:'2026-11-17',price:120,sessionState:'intraday'});
 expect(p.comparisons.every(q=>q.day==='2026-11-16')).toBe(true);
 expect(p.evidence.find(e=>e.id==='P99')?.text).toContain('2026-11-17');
});
it('does not call a stale latest close today',async()=>{
 vi.useFakeTimers();const now=Date.parse('2026-11-18T04:30:00Z');vi.setSystemTime(now);
 state.companies.mockResolvedValue({cards:[]});state.policies.mockResolvedValue({cards:[]});state.market.mockResolvedValue({events:[],runs:[]});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('news.google')?new Response('<rss><channel/></rss>'):Response.json({chart:{result:[{
 meta:{regularMarketTime:Date.parse('2026-11-17T06:30:00Z')/1000,currency:'KRW',exchangeTimezoneName:'Asia/Seoul'},timestamp:['2026-11-16','2026-11-17'].map(d=>Date.parse(d+'T00:00:00Z')/1000),indicators:{quote:[{close:[100,120]}]},
 }]}})));
 const {collectAssistantQuestionEvidence}=await import('@/lib/assistantEvidenceSource');
 const p=await collectAssistantQuestionEvidence({text:'어제 올랐는데 오늘 떨어져?',symbol:'340810.KQ',sessionReference:'previous',unclearTerms:[]});
 expect(p.latestPrice).toBeUndefined();expect(p.gaps.join(' ')).toContain('오늘 날짜의 가격 자료를 추가 조회했지만');
});

it('replays a Korean sector decline against a rising KOSPI at the question time', async () => {
  const now = Date.parse('2026-11-26T04:20:08Z');
  vi.useFakeTimers();
  vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [] });
  state.policies.mockResolvedValue({ cards: [] });
  state.market.mockResolvedValue({ events: [], servedAt: new Date(now).toISOString() });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json({ chart: { result: [{
    meta: { regularMarketTime: now / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
    timestamp: [19, 20, 23, 24, 25, 26].map(day => Date.UTC(2026, 10, day) / 1000),
    indicators: { quote: [{ close: [100, 100, 100, 100, 100, url.includes('091160.KS') || url.includes('266370.KS') ? 95 : 101] }] },
  }] } })));
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { assistantContextIssue } = await import('@/lib/assistantQuestion');
  const { collectAssistantQuestionEvidence } = await import('@/lib/assistantEvidenceSource');
  for (const [text, sector, label] of [
    ['반도체는 왜이렇게 떨어지는거야?', '반도체', 'KODEX 반도체 ETF'],
    ['요즘 국내 반도체가 왜 빠지는 거야?', '반도체', 'KODEX 반도체 ETF'],
    ['국내 IT 업종은 왜 떨어져?', '기술주', 'KODEX IT ETF'],
    ['요즘 한국 기술주는 왜 빠져?', '기술주', 'KODEX IT ETF'],
  ]) {
    const { question } = resolveAssistantSubject({ text, market: 'kr', period: '1d', unclearTerms: [] });
    const packet = await collectAssistantQuestionEvidence(question);
    const { assessAssistantNews } = await import('@/lib/assistantNewsAssessment');
    const openingWrap = { id: 'A1', kind: 'article' as const, scope: 'market' as const, title: '코스피, 저가 매수세에 장 초반 반등',
      text: '장 초반 코스피가 반등했고 삼성전자와 SK하이닉스 등 반도체 대형주도 올랐다. '.repeat(4),
      publishedAt: '2026-11-26T00:15:00Z', checkedAt: packet.checkedAt, url: 'https://example.com/open', publisher: '검사 자료' };
    expect(assessAssistantNews({ ...packet, evidence: [openingWrap] }).state).toBe('context_only');
    if (question.period === '1d') expect(packet.evidence.find(item => item.id === 'P98')?.title).toContain('5거래일');
    expect(packet.price).toMatchObject({ label, changePercent: -5 });
    expect(packet.comparisons).toMatchObject([{ symbol: '^KS11', changePercent: 1 }]);
    expect(assistantContextIssue({ currentStatus: `오늘 장중에는 ${sector}가 내리고 있다는 근거가 없어요.` }, question)).toBe('sector_direction_overclaim');
    expect(assistantContextIssue({ currentStatus: `최근 5거래일간 ${label}는 5% 내렸어요. 장 초반 보도만으로 이번 하락 원인은 확인하기 어려워요.` }, question)).toBeUndefined();
  }
  const { question } = resolveAssistantSubject({ text: '반도체는 어떨거 같아?', market: 'kr', period: '1d', unclearTerms: [] });
  const outlook = await collectAssistantQuestionEvidence(question);
  expect(outlook.price).toMatchObject({ symbol: '091160.KS', day: '2026-11-26' });
  expect(outlook.sectorOutlook).toBe(true);
  expect(outlook.otherWindow).toBeUndefined();
});

it('searches the day containing the cause question and reads each price series once for both sessions', async () => {
  const day = '2026-11-27';
  const now = Date.parse(day + 'T04:33:00Z');
  vi.useFakeTimers(); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] }); state.market.mockResolvedValue({ events: [] });
  const fetcher = vi.fn(async (url: string) => url.includes('news.google') ? new Response('<rss><channel></channel></rss>') :
    Response.json({ chart: { result: [{ meta: { regularMarketTime: now / 1000, exchangeTimezoneName: 'Asia/Seoul', currency: 'KRW' },
      timestamp: [25, 26, 27].map(d => Date.UTC(2026, 10, d) / 1000), indicators: { quote: [{ close: [100, 112, 106] }] } }] } }));
  vi.stubGlobal('fetch', fetcher);
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { collectAssistantQuestionEvidence } = await import('@/lib/assistantEvidenceSource');
  const { pricePreviewFromEvidence, parseJoobiPricePreview } = await import('@/lib/joobiProgress');
  const { assistantPricePremise } = await import('@/lib/assistantQuestion');
  const q = resolveAssistantSubject({ text: '시선AI 전날엔 올랐는데 지금은 왜 떨어져?', unclearTerms: [] }).question;
  expect(q.sessionReference).toBe('latest');
  expect(assistantPricePremise(q)).toBe('down');
  const packet = await collectAssistantQuestionEvidence(q);
  expect(packet.price).toMatchObject({ day, sessionState: 'intraday', changePercent: -5.36 });
  expect(packet.otherWindow?.price).toMatchObject({ day: '2026-11-26', sessionState: 'closed', changePercent: 12 });
  expect(fetcher.mock.calls.filter(([url]) => url.includes('/340810.KQ?'))).toHaveLength(1);
  const preview = pricePreviewFromEvidence(packet);
  expect(parseJoobiPricePreview(preview)).toEqual(preview);
  expect(parseJoobiPricePreview({ ...preview, otherWindow: { ...preview!.otherWindow, symbol: 'MU' } })?.otherWindow).toBeUndefined();
});

it('fetches the outlook follow-up ETF for the selected country and period', async () => {
  const now = Date.parse('2026-11-30T22:00:00Z');
  vi.useFakeTimers(); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [] }); state.policies.mockResolvedValue({ cards: [] }); state.market.mockResolvedValue({ events: [] });
  const fetcher = vi.fn(async (url: string) => {
    const kr = url.includes('091160.KS') || url.includes('KS11');
    const days = kr ? [23, 24, 25, 26, 27, 30] : [20, 23, 24, 25, 27, 30];
    return Response.json({ chart: { result: [{
      meta: { regularMarketTime: Date.UTC(2026, 10, 30, kr ? 6 : 21, kr ? 30 : 0) / 1000, currency: kr ? 'KRW' : 'USD', exchangeTimezoneName: kr ? 'Asia/Seoul' : 'America/New_York' },
      timestamp: days.map(day => Date.UTC(2026, 10, day, kr ? 0 : 14, 30) / 1000), indicators: { quote: [{ close: [100, 102, 104, 106, 110, 115] }] },
    }] } });
  });
  vi.stubGlobal('fetch', fetcher);
  const { resolveAssistantSubject } = await import('@/lib/assistantSubject');
  const { collectAssistantQuestionEvidence } = await import('@/lib/assistantEvidenceSource');
  const history = [{ question: '한국 반도체 전망은 어때?', answer: '이전 답변', market: 'kr' as const, period: '1d' as const, industryFocus: ['semiconductors' as const], symbol: 'GENERAL' }];
  for (const [text, symbol, market, period, baselineDay] of [
    ['그럼 최근 거래일에 반도체 주가는 어떻게 움직였어?', '091160.KS', '^KS11', '1d', '2026-11-27'],
    ['그럼 미국 반도체 최근 5거래일 주가는?', 'SOXX', '^GSPC', '5d', '2026-11-20'],
  ]) {
    const { question } = resolveAssistantSubject({ text, unclearTerms: [], history });
    const packet = await collectAssistantQuestionEvidence(question);
    expect(packet.price).toMatchObject({ symbol, baselineDay, day: '2026-11-30' });
    expect(packet).toMatchObject({ symbol: market, period, industryFocus: ['semiconductors'] });
    expect(packet.comparisons).toMatchObject([{ symbol: market, baselineDay, day: '2026-11-30' }]);
    expect(packet.otherWindow).toBeUndefined();
    expect(packet.sectorOutlook).toBeUndefined();
    expect(fetcher.mock.calls.some(([url]) => url.includes('/' + symbol + '?'))).toBe(true);
  }
});

it('searches a Korean company by its press name, calls it that, and keeps its own stories ahead of another company\'s', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T07:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const row = (title: string, id: number) => `<item><title>${title} - 매체</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 7200000).toUTCString()}</pubDate><source>매체</source></item>`;
  const fetcher = vi.fn(async (url: string) => url.includes('news.google')
    ? new Response(`<rss><channel>${['LG유플러스 급등…KT 고객 이동 기대', 'KT&amp;G, 출소자 사회 복귀 돕는다', '좌완 박성웅 KT 위즈행', 'KT, 요금제 개편'].map(row).join('')}</channel></rss>`)
    : Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T06:30:00Z') / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T00:00:00Z') / 1000), indicators: { quote: [{ close: [50000, 51000] }] } }] } }));
  vi.stubGlobal('fetch', fetcher);
  const packet = await collectAssistantEvidence('030200.KS', '1d');
  expect(packet.subjectName).toBe('KT');
  const search = fetcher.mock.calls.map(([url]) => url).find(url => url.includes('news.google'))!;
  expect(new URL(search).searchParams.get('q')).toContain('KT 주가');
  expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title)).toEqual(['KT, 요금제 개편', 'LG유플러스 급등…KT 고객 이동 기대']);
});

it('searches a US company by its everyday Korean name and hands the names on to the article check', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T22:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const row = (title: string, id: number) => `<item><title>${title} - 매체</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 7200000).toUTCString()}</pubDate><source>매체</source></item>`;
  const fetcher = vi.fn(async (url: string) => url.includes('news.google')
    ? new Response(`<rss><channel>${['펩시코 급등…코카콜라 추격', '코카콜라, 산타 앞세워 겨울 공략', '콜라 없이 한 달 살기'].map(row).join('')}</channel></rss>`)
    : Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T21:00:00Z') / 1000, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T14:30:00Z') / 1000), indicators: { quote: [{ close: [70, 71] }] } }] } }));
  vi.stubGlobal('fetch', fetcher);
  const packet = await collectAssistantEvidence('KO', '1d');
  const search = fetcher.mock.calls.map(([url]) => url).find(url => url.includes('news.google'))!;
  expect(new URL(search).searchParams.get('q')).toContain('코카콜라 주가');
  expect(packet.companyNames).toContain('코카콜라');
  expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title)).toEqual(['코카콜라, 산타 앞세워 겨울 공략', '펩시코 급등…코카콜라 추격']);
});

it('never uses a story about a person\'s private life or a personal post as evidence and searches by name instead', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T07:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const row = (title: string, id: number) => { const source = title.includes('분석') ? '브런치' : '매체'; return `<item><title>${title} - ${source}</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 7200000).toUTCString()}</pubDate><source>${source}</source></item>`; };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('news.google')) return Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T06:30:00Z') / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T00:00:00Z') / 1000), indicators: { quote: [{ close: [50000, 51000] }] } }] } });
    const byName = new URL(url).searchParams.get('q')!.startsWith('"SOOP"');
    return new Response(`<rss><channel>${['SOOP 방송인 실물 얼굴 관심', 'SOOP 기업 분석', ...(byName ? ['SOOP, 스트리머 대상 개최'] : [])].map(row).join('')}</channel></rss>`);
  }));
  const packet = await collectAssistantEvidence('067160.KQ', '1d');
  expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title)).toEqual(['SOOP, 스트리머 대상 개최']);
});

it('searches by name as well when the first search only finds templated analysis, and cites that analysis last', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T07:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const chart = 'SOOP 주가, 지지선 부근 횡보', second = 'SOOP 주가, 저항선 앞두고 숨 고르기', other = '네이버 급등…SOOP 이용자 이동 기대', report = 'SOOP, 스트리머 대상 개최';
  const row = (title: string, id: number) => { const source = title === chart || title === second ? 'Traders Union' : '매체'; return `<item><title>${title} - ${source}</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 7200000 * (id + 1)).toUTCString()}</pubDate><source>${source}</source></item>`; };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('news.google')) return Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T06:30:00Z') / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T00:00:00Z') / 1000), indicators: { quote: [{ close: [50000, 51000] }] } }] } });
    const byName = new URL(url).searchParams.get('q')!.startsWith('"SOOP"');
    return new Response(`<rss><channel>${(byName ? [second, report] : [chart, other]).map((title, id) => row(title, id + (byName ? 0 : 2))).join('')}</channel></rss>`);
  }));
  const packet = await collectAssistantEvidence('067160.KQ', '5d');
  expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title)).toEqual([report, other, second, chart]);
});

it('searches by name as well when the first search only finds another company\'s story, and keeps that story last', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T07:00:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const row = (title: string, id: number) => `<item><title>${title} - 매체</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 7200000).toUTCString()}</pubDate><source>매체</source></item>`;
  const other = "[리포트 브리핑]에스피지, '선택하여 집중하고 있습니다.' Not Rated - 부국증권", own = '부국증권, 물류센터 투자 65% 평가손실';
  let byNameFails = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('news.google')) return Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T06:30:00Z') / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T00:00:00Z') / 1000), indicators: { quote: [{ close: [50000, 51000] }] } }] } });
    const byName = new URL(url).searchParams.get('q')!.startsWith('"부국증권"');
    if (byName && byNameFails) return new Response('', { status: 503 });
    return new Response(`<rss><channel>${(byName ? [own] : [other]).map(row).join('')}</channel></rss>`);
  }));
  const titles = async (period: '1d' | '5d') => (await collectAssistantEvidence('001270.KS', period)).evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title);
  expect(await titles('1d')).toEqual([own, other]);
  // 두 번째 검색이 실패해도 먼저 찾은 기사는 남는다.
  byNameFails = true;
  expect(await titles('5d')).toEqual([other]);
});

it('fills five places of evidence with English stories when a US company has only a few Korean ones, but not for a Korean company', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T21:30:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const row = (title: string, id: number) => `<item><title>${title} - 매체</title><link>https://example.com/${id}</link><pubDate>${new Date(now - 3600000 * (id + 2)).toUTCString()}</pubDate><source>매체</source></item>`;
  const asked: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.includes('news.google')) return Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T21:00:00Z') / 1000, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T14:30:00Z') / 1000), indicators: { quote: [{ close: [100, 102] }] } }] } });
    asked.push(new URL(url).searchParams.get('q')!.replace(/ when:.*$/, ''));
    const titles = url.includes('ceid=US:en') ? ['Micron raises capex plan', 'Micron signs supply deal', 'Micron names new CFO', 'Micron opens a design center', 'Micron expands in Idaho'] : ['마이크론, 아이다호 새 공장 가동', '삼성전자, 평택 공장 착공'];
    return new Response(`<rss><channel>${titles.map(row).join('')}</channel></rss>`);
  }));
  const titles = async (symbol: string) => (await collectAssistantEvidence(symbol, '5d')).evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => item.title);
  expect(await titles('MU')).toEqual(['마이크론, 아이다호 새 공장 가동', 'Micron raises capex plan', 'Micron signs supply deal', 'Micron names new CFO', 'Micron opens a design center']);
  expect(asked).toEqual(['마이크론 주가', '"Micron"']);
  asked.length = 0;
  expect(await titles('005930.KS')).toEqual(['삼성전자, 평택 공장 착공']);
  expect(asked).toEqual(['삼성전자 주가']);
});

it('cites the newest story and what several outlets covered before smaller stories, inside the compared period only', async () => {
  vi.useFakeTimers(); const now = Date.parse('2026-12-24T07:30:00Z'); vi.setSystemTime(now);
  state.companies.mockResolvedValue({ cards: [], warnings: [] }); state.policies.mockResolvedValue({ cards: [], warnings: [] });
  state.market.mockResolvedValue({ servedAt: new Date(now).toISOString(), runs: [], events: [] });
  const rows: [string, number][] = [['삼성전자, 사내 봉사단 발족', 1], ['삼성전자, 장비 안전 점검', 2], ['삼성전자, 신입 사원 공개 채용', 3], ['삼성전자, 대학에 장비 기증', 4], ['삼성전자, 청년 창업 지원', 5],
    ['삼성전자 대표 전격 교체, 후임에 재무 책임자', 30], ['대표 교체한 삼성전자, 후임은 재무 책임자', 31], ['삼성전자 미국 공장 화재로 가동 중단', 150], ['미국 공장 화재로 멈춘 삼성전자, 가동 중단', 151], ['삼성전자 미국 공장 가동 중단, 화재 원인 조사', 152]];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google')
    ? new Response(`<rss><channel>${rows.map(([title, hours]) => `<item><title>${title} - 매체 ${hours}</title><link>https://example.com/${hours}</link><pubDate>${new Date(now - hours * 3600000).toUTCString()}</pubDate><source>매체 ${hours}</source></item>`).join('')}</channel></rss>`)
    : Response.json({ chart: { result: [{ meta: { regularMarketTime: Date.parse('2026-12-24T06:30:00Z') / 1000, currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' },
      timestamp: ['2026-12-23', '2026-12-24'].map(d => Date.parse(d + 'T00:30:00Z') / 1000), indicators: { quote: [{ close: [100, 102] }] } }] } })));
  const packet = await collectAssistantEvidence('005930.KS', '1d');
  expect(packet.evidence.filter(item => item.url.startsWith('https://example.com/')).map(item => [item.id, item.title])).toEqual([
    ['N1', rows[0][0]], ['N2', rows[5][0]], ['N3', rows[1][0]], ['N4', rows[2][0]], ['N5', rows[3][0]]]);
});
