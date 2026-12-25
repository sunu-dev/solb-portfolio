import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memoryDataCache } from './helpers/memoryDataCache';
import { keepNews, keptNews } from '@/lib/newsKept';

const start = Date.parse('2026-12-26T01:10:00+09:00'), hour = 3600_000;
let store: ReturnType<typeof memoryDataCache>;
beforeEach(() => { store = memoryDataCache(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(start); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('남긴 목록을 그대로 돌려주고 찾은 때를 함께 알린다', async () => {
  await keepNews('삼성전자', [{ title: '공장 착공', aboutOther: true }]);
  vi.setSystemTime(start + 3 * hour);
  expect(await keptNews('삼성전자')).toEqual({ at: start, items: [{ title: '공장 착공', aboutOther: true }] });
});

it('가장 최근에 남긴 목록을 쓴다', async () => {
  for (const [hours, title] of [[0, '첫 목록'], [5, '다음 목록'], [9, '마지막 목록']] as const) {
    vi.setSystemTime(start + hours * hour);
    await keepNews('삼성전자', [{ title }]);
  }
  vi.setSystemTime(start + 20 * hour);
  expect(await keptNews('삼성전자')).toEqual({ at: start + 9 * hour, items: [{ title: '마지막 목록' }] });
});

it('어제 비슷한 때 찾은 목록은 쓰고 이틀이 지난 목록은 쓰지 않는다', async () => {
  await keepNews('삼성전자', [{ title: '공장 착공' }]);
  vi.setSystemTime(start + 26 * hour);
  expect((await keptNews('삼성전자'))?.at).toBe(start);
  vi.setSystemTime(start + 48 * hour);
  expect(await keptNews('삼성전자')).toBeUndefined();
});

it('한 칸에는 한 번만 적어 다시 찾을 때마다 저장하지 않는다', async () => {
  await keepNews('삼성전자', [{ title: '첫 목록' }]);
  vi.setSystemTime(start + 10 * 60_000);
  await keepNews('삼성전자', [{ title: '십 분 뒤 목록' }]);
  expect(store.writes()).toBe(1);
  expect((await keptNews<{ title: string }>('삼성전자'))?.items[0].title).toBe('첫 목록');
});

it('저장 열쇠에 함수 소스를 넣지 않아, 빌드가 이름을 다르게 줄여도 같은 칸을 찾는다', async () => {
  await keepNews('삼성전자', [{ title: '공장 착공' }]);
  expect(store.keys()).toEqual([`kept-news-v1-삼성전자,${Math.floor(start / (2 * hour))}-[]`]);
});

it('다른 검색의 목록을 섞지 않고, 찾아보기만 해서는 빈 칸을 채우거나 오류를 기록하지 않는다', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await keepNews('삼성전자', [{ title: '공장 착공' }]);
  expect(await keptNews('마이크론')).toBeUndefined();
  expect(store.writes()).toBe(1);
  expect(log).not.toHaveBeenCalled();
});

it('저장소가 없거나 고장 나도 던지지 않는다', async () => {
  for (const broken of [undefined, { isOnDemandRevalidate: false, generateSimpleCacheKey: async (key: string) => key, get: () => Promise.reject(Error('down')), set: () => Promise.reject(Error('down')) }]) {
    vi.stubGlobal('__incrementalCache', broken);
    await expect(keepNews('삼성전자', [{ title: '공장 착공' }])).resolves.toBeUndefined();
    await expect(keptNews('삼성전자')).resolves.toBeUndefined();
  }
});
