import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAgainAt, createNewsClient, fetchCompanyNewsPatiently, getNewsTargets, mergeRelatedNews, NEWS_LATE_PAUSE_MS, NEWS_STALE_MS, NEWS_EMPTY_STALE_MS, type NewsResponse } from '@/lib/newsFeed';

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
  describe('구글이 검색을 거절한 답', () => {
    const query = { symbol: '005930.KS', maxHours: 168 }, start = Date.parse('2026-12-26T01:10:00Z'), minute = 60_000;
    const kept = { ...article, title: '찾아 둔 소식', link: 'https://example.com/kept' };
    const partial = (items: object[], keptAt?: number) => Response.json({ items, _meta: { status: 'partial', ...(keptAt ? { keptAt: new Date(keptAt).toISOString() } : {}) } });
    const client = (...answers: Response[]) => {
      const request = vi.fn<typeof fetch>();
      for (const answer of answers) request.mockResolvedValueOnce(answer);
      const time = { now: start };
      return { ...createNewsClient(request, () => time.now), request, time };
    };

    it('찾아 둔 기사로 채웠으면 받은 때가 아니라 그 기사를 찾은 때를 알리고, 1분 뒤에 열면 다시 찾는다', async () => {
      const { load, request, time } = client(partial([kept], start - 90 * minute), success());
      expect(await load(query)).toEqual({ result: { status: 'ok', items: [kept], gap: { keptAt: start - 90 * minute } }, fetchedAt: start - 90 * minute, askedAt: start });
      time.now += NEWS_EMPTY_STALE_MS - 1; await load(query);
      expect(request).toHaveBeenCalledOnce();
      time.now += 1;
      expect((await load(query)).result).toEqual({ status: 'ok', items: [article] });
    });
    it('열어 둔 화면은 거절이 섞인 목록을 1분이 아니라 5분마다 다시 묻고, 다 찾으면 30분으로 돌아간다', async () => {
      const { load, time } = client(partial([kept], start - 90 * minute), partial([article]), success());
      expect(askAgainAt(await load(query))).toBe(start + 5 * minute);
      time.now += 5 * minute;
      expect(askAgainAt(await load(query, true))).toBe(start + 10 * minute);
      time.now += 5 * minute;
      expect(askAgainAt(await load(query, true))).toBe(start + 40 * minute);
    });
    it('채울 기사가 없어 일부만 찾은 목록은 30분이 아니라 1분만 둔다', async () => {
      const { load, request, time } = client(partial([article]), success());
      expect(await load(query)).toEqual({ result: { status: 'ok', items: [article], gap: {} }, fetchedAt: start, askedAt: start });
      time.now += NEWS_EMPTY_STALE_MS - 1; await load(query);
      expect(request).toHaveBeenCalledOnce();
      time.now += 2;
      expect((await load(query)).result.gap).toBeUndefined();
    });
    it('이 브라우저가 더 나중에 찾은 목록이 있으면 서버의 옛 목록으로 되돌리지 않는다', async () => {
      const { load, time } = client(success(), partial([kept], start - 90 * minute), partial([kept]), partial([kept], start + 60 * minute));
      await load(query);
      for (time.now += 40 * minute; time.now < start + 90 * minute; time.now += 40 * minute) {
        expect(await load(query, true)).toEqual({ result: { status: 'ok', items: [article], gap: { keptAt: start } }, fetchedAt: start, askedAt: time.now });
      }
      expect((await load(query, true)).result).toEqual({ status: 'ok', items: [kept], gap: { keptAt: start + 60 * minute } });
    });
    it('일부만 찾은 목록이나 빈 목록이 브라우저에 있으면 서버가 찾아 둔 목록으로 바꾼다', async () => {
      for (const first of [partial([article]), Response.json({ items: [] })]) {
        const { load } = client(first, partial([kept], start - 90 * minute));
        await load(query);
        expect((await load(query, true)).result.items).toEqual([kept]);
      }
    });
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

describe('종목 화면이 뉴스를 받지 못했을 때', () => {
  const late = () => new Response('', { status: 504 }), refused = () => new Response('', { status: 502 });
  /** 화면을 열고 pause만큼 지난 뒤, 그때까지 물은 횟수와 화면에 전한 답. 숫자로 적은 답은 그만큼 늦게 오는 504다. */
  const open = async (symbol: string, answers: (Response | Error | number)[], pause = NEWS_LATE_PAUSE_MS, stillOpen = () => true) => {
    const request = vi.fn<typeof fetch>(), told = vi.fn();
    for (const answer of answers) request.mockImplementationOnce(async () => {
      if (answer instanceof Error) throw answer;
      if (typeof answer !== 'number') return answer;
      await new Promise(resolve => setTimeout(resolve, answer));
      return late();
    });
    vi.stubGlobal('fetch', request);
    void fetchCompanyNewsPatiently(symbol, false, stillOpen).then(result => told(result.status, result.items.length));
    await vi.advanceTimersByTimeAsync(pause);
    vi.clearAllTimers(); // 아직 기다리던 요청이 다음 경우에 섞이지 않게 한다
    return { asked: request.mock.calls.length, told: told.mock.calls };
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('답이 늦거나 연결이 끊겼으면 실패를 알리기 전에 잠시 뒤 한 번 더 묻고, 되면 기사만 보인다', async () => {
    expect(await open('ZZONE', [late(), success()], NEWS_LATE_PAUSE_MS - 1)).toEqual({ asked: 1, told: [] });
    expect(await open('ZZTWO', [late(), success()])).toEqual({ asked: 2, told: [['ok', 1]] });
    expect(await open('ZZOFF', [new TypeError('Failed to fetch'), success()])).toEqual({ asked: 2, told: [['ok', 1]] });
  });
  it('답이 늦어 이미 오래 기다렸으면 더 쉬지 않고 바로 다시 묻는다', async () => {
    expect(await open('ZZWAIT', [8_500, success()], 8_400)).toEqual({ asked: 1, told: [] });
    expect(await open('ZZSLOW', [8_500, success()], 8_600)).toEqual({ asked: 2, told: [['ok', 1]] });
  });
  it('두 번째도 실패하면 알리고 거기서 그친다', async () => {
    expect(await open('ZZTHREE', [late(), late(), success()], 60_000)).toEqual({ asked: 2, told: [['error', 0]] });
  });
  it('구글이 거절했으면 다시 물을수록 더 막히므로 바로 알린다', async () => {
    expect(await open('ZZNO', [refused(), success()], 0)).toEqual({ asked: 1, told: [['error', 0]] });
    expect(await open('ZZNEVER', [refused(), success()], 60_000)).toEqual({ asked: 1, told: [['error', 0]] });
  });
  it('기사를 받았거나 화면을 떠났으면 다시 묻지 않는다', async () => {
    expect(await open('ZZFOUR', [success(), success()], 60_000)).toEqual({ asked: 1, told: [['ok', 1]] });
    expect(await open('ZZFIVE', [late(), success()], 60_000, () => false)).toEqual({ asked: 1, told: [['error', 0]] });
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
    const response: NewsResponse = { result: { status: 'ok', items: [article] }, fetchedAt: 100, askedAt: 100 };
    const result = mergeRelatedNews(targets.map(target => ({ target, response })));
    expect(result).toHaveLength(1);
    expect(result[0].relatedNames).toEqual(['애플', '마이크로소프트']);
    expect(result[0]).not.toHaveProperty('tag');
  });

  it('puts stories about the chosen companies first, then other companies, then templated analysis, newest first in each', () => {
    const at = (title: string, hour: number, marks = {}) => ({ ...article, title, link: `https://example.com/${title}`, pubDate: new Date(Date.UTC(2026, 9, 4, hour)).toISOString(), ...marks });
    const ok = (items: NewsResponse['result']['items']): NewsResponse => ({ result: { status: 'ok', items }, fetchedAt: 100, askedAt: 100 });
    const [micron, nvidia] = getNewsTargets([{ symbol: 'MU' }, { symbol: 'NVDA' }]);
    const result = mergeRelatedNews([
      { target: micron, response: ok([at('마이크론 공장', 1), at('다른 회사', 8, { aboutOther: true }), at('마이크론 차트', 9, { templated: true })]) },
      { target: nvidia, response: ok([at('엔비디아 신제품', 3), at('엔비디아 차트', 10, { templated: true })]) },
    ]);
    expect(result.map(item => item.title)).toEqual(['엔비디아 신제품', '마이크론 공장', '다른 회사', '엔비디아 차트', '마이크론 차트']);
  });

  it('keeps a story first when it is about one of the chosen companies, whichever company found it first', () => {
    const ok = (items: NewsResponse['result']['items']): NewsResponse => ({ result: { status: 'ok', items }, fetchedAt: 100, askedAt: 100 });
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
