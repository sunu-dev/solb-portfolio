import { afterEach, expect, it, vi } from 'vitest';
import { memoryDataCache } from './helpers/memoryDataCache';
vi.mock('@/lib/companyBusiness/store', () => ({ readPublishedBusiness: vi.fn(async () => ({ status: 'missing' })) }));
import { loadStockGlance } from '@/lib/stockGlanceServer';

afterEach(() => vi.unstubAllGlobals());
const answerWith = (titles: string[]) => {
  const at = new Date(Date.now() - 3600000).toUTCString();
  const fetcher = vi.fn(async (url: string) => url.includes('news.google')
    ? new Response(`<rss><channel>${titles.map((title, id) => `<item><title>${title} - 매체</title><link>https://example.com/${id}</link><pubDate>${at}</pubDate><source>매체</source></item>`).join('')}</channel></rss>`)
    : new Response('', { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

it('종목 카드는 이 회사 기사를 먼저 보이고, 이름만 나온 다른 회사 기사는 뒤에 둔다', async () => {
  answerWith(['비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대', '삼성전자서비스 채용', '삼성전자 주가 1.06% 상승', '삼성전자, 평택 공장 착공']);
  const glance = await loadStockGlance('005930.KS');
  expect(glance.news.map(item => [item.title, item.event])).toEqual([
    ['삼성전자, 평택 공장 착공', true], ['삼성전자 주가 1.06% 상승', false], ['비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대', false],
  ]);
});

it('틀에 맞춘 분석 글은 있었던 일로 세지 않고, 가격만 말하는 기사보다도 뒤에 둔다', async () => {
  answerWith(['마이크론 주식 움직였습니다: 변동을 뒷받침하는 사실', '마이크론 주가 1.2% 상승', '마이크론, 새 HBM 출하 시작']);
  const glance = await loadStockGlance('MU');
  expect(glance.news.map(item => [item.title, item.event])).toEqual([['마이크론, 새 HBM 출하 시작', true], ['마이크론 주가 1.2% 상승', false], ['마이크론 주식 움직였습니다: 변동을 뒷받침하는 사실', false]]);
});

it('카드는 기사 한 건을 보이므로 우리말 기사가 하나라도 있으면 영어로 더 찾지 않는다', async () => {
  const fetcher = answerWith(['마이크론, 새 HBM 출하 시작']);
  expect((await loadStockGlance('MU')).news.map(item => item.title)).toEqual(['마이크론, 새 HBM 출하 시작']);
  expect(fetcher.mock.calls.filter(([url]) => url.includes('news.google'))).toHaveLength(1);
});

it('카드의 첫 기사는 여러 곳이 다룬 일이 아니라 있었던 일을 전하는 가장 새 기사다', async () => {
  const rows: [string, number][] = [['삼성전자 주가 1.06% 상승', 1], ['삼성전자, 사내 봉사단 발족', 2], ['삼성전자, 겨울 안전 점검', 3], ['삼성전자 대표 전격 교체, 후임에 재무 책임자', 50], ['대표 교체한 삼성전자, 후임은 재무 책임자', 51]];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('news.google')
    ? new Response(`<rss><channel>${rows.map(([title, hours]) => `<item><title>${title} - 매체 ${hours}</title><link>https://example.com/${hours}</link><pubDate>${new Date(Date.now() - hours * 3600000).toUTCString()}</pubDate><source>매체 ${hours}</source></item>`).join('')}</channel></rss>`)
    : new Response('', { status: 503 })));
  expect((await loadStockGlance('005930.KS')).news.map(item => item.title).slice(0, 2)).toEqual([rows[1][0], rows[2][0]]);
});

it('등록 이름이 케이티인 회사는 KT로 찾고 KT로 부른다', async () => {
  const fetcher = answerWith(['KT&amp;G, 출소자 사회 복귀 돕는다', 'KT, 요금제 개편']);
  const glance = await loadStockGlance('030200.KS');
  expect(glance.name).toBe('KT');
  expect(glance.news.map(item => item.title)).toEqual(['KT, 요금제 개편']);
  expect(new URL(fetcher.mock.calls.map(([url]) => url).find(url => url.includes('news.google'))!).searchParams.get('q')).toBe('KT 주가 when:3d');
});

it('개인 사생활 기사는 남은 것이 그것뿐이어도 카드에 쓰지 않는다', async () => {
  answerWith(['SOOP 방송인 실물 얼굴 관심']);
  expect(await loadStockGlance('067160.KQ')).toMatchObject({ news: [], newsStatus: 'empty' });
});

it('이름만으로 한 번 더 찾는 검색이 실패하면 기사가 없다고 하지 않는다', async () => {
  const fetcher = answerWith(['SOOP 방송인 실물 얼굴 관심']);
  const answer = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async url => url.includes('news.google') && url.includes(encodeURIComponent('"SOOP"')) ? new Response('', { status: 503 }) : answer(url));
  expect(await loadStockGlance('067160.KQ')).toMatchObject({ news: [], newsStatus: 'unavailable' });
});

it('카드도 구글이 거절하면 찾아 둔 기사를 보인다', async () => {
  answerWith(['삼성전자, 평택 공장 착공']);
  memoryDataCache();
  const live = await loadStockGlance('005930.KS');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
  expect(await loadStockGlance('005930.KS')).toMatchObject({ news: live.news, newsStatus: 'ok' });
  expect(await loadStockGlance('000660.KS')).toMatchObject({ news: [], newsStatus: 'unavailable' });
});
