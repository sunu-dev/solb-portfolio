import { describe, expect, it, vi } from 'vitest';
import { createNewsClient, getNewsTargets, mergeRelatedNews, NEWS_STALE_MS, NEWS_EMPTY_STALE_MS, type NewsResponse } from '@/lib/newsFeed';

const article = { title: '새로운 기업 소식', link: 'https://example.com/article', source: '출처', pubDate: '2026-10-04T00:00:00Z', description: '' };
const success = (): Response => Response.json({ items: [article] });

describe('news requests', () => {
  it('rechecks an empty search after one minute instead of hiding a recovered feed for thirty minutes', async () => {
    let now = 0;
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({items:[]})).mockResolvedValueOnce(success());
    const client = createNewsClient(request, () => now);
    const query = {symbol:'166480.KQ',maxHours:168};
    expect((await client.load(query)).result.status).toBe('empty');
    now = NEWS_EMPTY_STALE_MS - 1;
    expect((await client.load(query)).result.status).toBe('empty');
    expect(request).toHaveBeenCalledOnce();
    now += 2;
    expect((await client.load(query)).result.items).toEqual([article]);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('shares one pending request across concurrent callers and revisits, preserving the fetch time', async () => {
    let finish!: (response: Response) => void;
    const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    let now = 100;
    const client = createNewsClient(request, () => now);
    const query = { q: '삼성전자 주가', locale: 'ko', maxHours: 48 };
    const first = client.load(query);
    const second = client.load(query);
    expect(first).toBe(second);
    expect(request).toHaveBeenCalledOnce();
    finish(success());
    expect((await first).result.status).toBe('ok');
    now = 1000;
    expect((await client.load(query)).fetchedAt).toBe(100);
    expect(request).toHaveBeenCalledOnce();
  });

  it('deduplicates concurrent forced refreshes and fetches expired results again', async () => {
    let now = 0;
    const request = vi.fn(async () => success());
    const client = createNewsClient(request, () => now);
    const query = { q: '애플 주가' };
    await client.load(query);
    await Promise.all([client.load(query, true), client.load(query, true)]);
    expect(request).toHaveBeenCalledTimes(2);
    now += NEWS_STALE_MS + 1;
    await client.load(query);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('caches a valid empty response but retries server/network failures', async () => {
    const request = vi.fn<typeof fetch>();
    request.mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json({ items: [] }));
    const client = createNewsClient(request);
    const query = { q: '새 회사 주가' };
    expect((await client.load(query)).result).toMatchObject({ status: 'error', reason: 'server' });
    expect((await client.load(query)).result).toMatchObject({ status: 'error', reason: 'network' });
    expect((await client.load(query)).result.status).toBe('empty');
    expect((await client.load(query)).result.status).toBe('empty');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('never supplies executable or malformed article links to the UI', async () => {
    const request = vi.fn(async () => Response.json({ items: [article, { ...article, link: 'javascript:alert(1)' }, { link: 'https://example.com' }] }));
    const client = createNewsClient(request);
    expect((await client.load({ q: '기업' })).result.items).toEqual([article]);
  });

  it('keeps the last successful list and timestamp available after a failed refresh', async () => {
    let now = 100;
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(success()).mockResolvedValueOnce(new Response('', { status: 500 }));
    const client = createNewsClient(request, () => now);
    const query = { q: '기업' };
    await client.load(query);
    now = 200;
    expect((await client.load(query, true)).result.status).toBe('error');
    expect(client.peek(query)?.fetchedAt).toBe(100);
    expect(client.peek(query)?.result.items).toEqual([article]);
  });
});

describe('personal news coverage', () => {
  it('keeps all real holdings available, uses stored company names outside the static catalog, and deduplicates account holdings', () => {
    const targets = getNewsTargets([
      { symbol: 'AAPL', name: 'Apple Inc.' }, { symbol: 'AAPL', name: 'Apple Inc.' },
      { symbol: '005930.KS' }, { symbol: 'ZZTEST', name: '새로운 회사' },
      { symbol: 'QQTEST' }, { symbol: ' ' },
    ]);
    expect(targets).toHaveLength(4);
    expect(targets.map(target => target.name)).toEqual(['애플', '삼성전자', '새로운 회사', 'QQTEST']);
    expect(targets[2].query).toBe('새로운 회사 주가');
  });

  it('merges one article found for two selected companies without inventing a held-stock claim', () => {
    const targets = getNewsTargets([{ symbol: 'AAPL' }, { symbol: 'MSFT' }]);
    const response: NewsResponse = { result: { status: 'ok', items: [article] }, fetchedAt: 100 };
    const result = mergeRelatedNews(targets.map(target => ({ target, response })));
    expect(result).toHaveLength(1);
    expect(result[0].relatedNames).toEqual(['애플', '마이크로소프트']);
    expect(result[0]).not.toHaveProperty('tag');
  });

  it('puts stories about the chosen companies first, then other companies, then templated analysis, newest first in each', () => {
    const at = (title: string, hour: number, marks = {}) => ({ ...article, title, link: `https://example.com/${title}`, pubDate: new Date(Date.UTC(2026, 9, 4, hour)).toISOString(), ...marks });
    const ok = (items: NewsResponse['result']['items']): NewsResponse => ({ result: { status: 'ok', items }, fetchedAt: 100 });
    const [micron, nvidia] = getNewsTargets([{ symbol: 'MU' }, { symbol: 'NVDA' }]);
    const result = mergeRelatedNews([
      { target: micron, response: ok([at('마이크론 공장', 1), at('다른 회사', 8, { aboutOther: true }), at('마이크론 차트', 9, { templated: true })]) },
      { target: nvidia, response: ok([at('엔비디아 신제품', 3), at('엔비디아 차트', 10, { templated: true })]) },
    ]);
    expect(result.map(item => item.title)).toEqual(['엔비디아 신제품', '마이크론 공장', '다른 회사', '엔비디아 차트', '마이크론 차트']);
  });

  it('keeps a story first when it is about one of the chosen companies, whichever company found it first', () => {
    const ok = (items: NewsResponse['result']['items']): NewsResponse => ({ result: { status: 'ok', items }, fetchedAt: 100 });
    const [samsung, bh] = getNewsTargets([{ symbol: '005930.KS' }, { symbol: '090460.KS' }]);
    const story = { ...article, title: '비에이치 급등…삼성전자 고객사 확대 기대' }, later = { ...article, title: '남의 기사', link: 'https://example.com/later', pubDate: '2026-10-05T00:00:00Z', aboutOther: true as const };
    const lists = [{ target: samsung, response: ok([later, { ...story, aboutOther: true }]) }, { target: bh, response: ok([story]) }];
    for (const order of [lists, [...lists].reverse()]) {
      const [first] = mergeRelatedNews(order);
      expect(first).toMatchObject({ title: story.title, relatedNames: order.map(({ target }) => target.name) });
      expect(first.aboutOther).toBeUndefined();
    }
  });
});
