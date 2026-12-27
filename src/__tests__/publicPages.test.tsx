import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOME_LINKS, SITE_LINKS } from '@/config/siteLinks';
import { CALCULATOR_PATHS, CALENDAR_PATHS, NEW_YEAR_PATHS, WORD_PATHS } from '@/lib/publicPaths';
import { shareImage, shareImageText } from '@/lib/shareImage';
import { woffCharacters } from './woffCharacters';

// 저장해 둔 공식 일정만 쓴다. 망 밖의 자료(지표 값·한국은행 표)는 못 읽은 것으로 둔다.
vi.mock('@/lib/economicFeed', async () => {
  const { default: snapshot } = await import('@/data/economic-schedule.json');
  return {
    getEconomicFeed: async () => ({ events: snapshot.events, checkedAt: '2026-12-27T00:00:00Z', warnings: [] }),
    getReleaseSchedule: async () => snapshot.events,
    getMacroHistory: async (ids: string[]) => ids.map(() => new Map()), getBokBaseRates: async () => [],
  };
});

vi.mock('next/navigation', async original => ({ ...await original<typeof import('next/navigation')>(), useRouter: () => ({ refresh: () => {} }) }));

type Props = { params: Promise<{ slug: string }> };
interface PageModule { default: (props: Props) => ReactElement | Promise<ReactElement>; metadata?: Meta; generateMetadata?: (props: Props) => Promise<Meta> }
interface Meta { title?: unknown; description?: unknown; alternates?: { canonical?: unknown }; openGraph?: { url?: unknown; images?: unknown } }

const pageModule = async (path: string): Promise<PageModule> => {
  const own = `src/app${path}/page.tsx`;
  return (existsSync(join(process.cwd(), own)) ? await import(/* @vite-ignore */ `../app${path}/page.tsx`)
    : await import(/* @vite-ignore */ `../app${path.slice(0, path.lastIndexOf('/'))}/[slug]/page.tsx`)) as PageModule;
};
const PATHS = [...CALENDAR_PATHS, ...WORD_PATHS, ...CALCULATOR_PATHS, ...NEW_YEAR_PATHS];
const pages = new Map<string, { html: string; text: string; meta: Meta }>();

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-27T18:00:00+09:00'), toFake: ['Date'] });
  for (const path of PATHS) {
    const props = { params: Promise.resolve({ slug: path.split('/').at(-1)! }) }, found = await pageModule(path);
    const html = renderToStaticMarkup(await found.default(props));
    pages.set(path, {
      html, meta: found.metadata ?? await found.generateMetadata!(props),
      text: html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
    });
  }
}, 60_000);
afterAll(() => { vi.useRealTimers(); });

const known = new Set([...PATHS, '/', '/about', '/help', '/notices', '/terms', '/privacy']);

describe('검색과 공유 링크로 들어오는 화면', () => {
  it('제목 하나와 본문이 서버 HTML에 들어 있고, 빈 값이 글로 새지 않는다', () => {
    for (const [path, { html, text }] of pages) {
      expect(html.match(/<h1/g), path).toHaveLength(1);
      expect(text.length, path).toBeGreaterThan(900);
      expect(text, path).not.toMatch(/undefined|NaN|\[object|null/);
    }
  });

  it('남은 날과 지금 상태는 서버 HTML에 넣지 않는다(검색 결과에 지난 값이 남는다)', () => {
    for (const path of CALENDAR_PATHS) expect(pages.get(path)!.text, path).not.toMatch(/\d+일 남았어요|내일이에요|오늘이에요|지금은 쉬는 날|지금 정규장이/);
  });

  it('화면마다 제목·설명·주소·그림이 다르다', () => {
    const read = (key: 'title' | 'description') => [...pages.values()].map(({ meta }) => String(meta[key]));
    expect(new Set(read('title')).size).toBe(PATHS.length);
    expect(new Set(read('description')).size).toBe(PATHS.length);
    for (const [path, { meta }] of pages) {
      expect(String(meta.title), path).toMatch(/ \| 주비$/);
      expect(String(meta.title).length, path).toBeLessThanOrEqual(60);
      expect(String(meta.description).length, path).toBeGreaterThanOrEqual(30);
      expect(meta.alternates?.canonical, path).toBe(`https://joobi.kr${path}`);
      expect(meta.openGraph, path).toMatchObject({ url: `https://joobi.kr${path}`, images: [{ url: `https://joobi.kr/share-image${path}`, width: 1200, height: 630 }] });
    }
  });

  it('안쪽 링크는 모두 있는 화면으로 가고, 자기 이름의 자리도 모두 있다', () => {
    for (const [path, { html }] of pages) {
      const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]));
      for (const [, href] of html.matchAll(/<a[^>]* href="([^"]+)"/g)) {
        if (href.startsWith('#')) expect(ids.has(href.slice(1)), `${path} → ${href}`).toBe(true);
        else if (href.startsWith('/')) expect(known.has(href.split('?')[0]), `${path} → ${href}`).toBe(true);
        else expect(href, path).toMatch(/^https:\/\//);
      }
      for (const [, names] of html.matchAll(/aria-labelledby="([^"]+)"/g)) for (const id of names.split(' ')) expect(ids.has(id), `${path} #${id}`).toBe(true);
    }
  });

  it('구조화한 자료는 읽을 수 있는 JSON이고 화면 주소를 가리킨다', () => {
    for (const [path, { html }] of pages) {
      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]) as Record<string, unknown>);
      expect(blocks.length, path).toBeGreaterThan(0);
      const crumbs = blocks.find(block => block['@type'] === 'BreadcrumbList')!.itemListElement as { item: string }[];
      expect(crumbs.at(-1)!.item, path).toBe(`https://joobi.kr${path}`);
    }
  });
});

describe('공개 화면을 찾아가는 길', () => {
  it('공개 화면은 모두 사이트맵에 한 번씩 있고, 로봇 규칙이 막지 않는다', async () => {
    const [{ default: sitemap }, { default: robots }] = await Promise.all([import('@/app/sitemap'), import('@/app/robots')]);
    const urls = sitemap().map(entry => entry.url.replace('https://joobi.kr', '') || '/');
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toEqual(expect.arrayContaining([...known]));
    expect(urls.filter(url => !known.has(url))).toEqual([]);
    const blocked = [robots().rules].flat().flatMap(rule => rule.disallow ?? []);
    for (const url of [...urls, '/share-image/words/per']) expect(blocked.filter(prefix => url.startsWith(prefix)), url).toEqual([]);
  });

  it('홈과 공개 화면 아래의 링크는 모두 있는 화면이다', () => {
    const links = [...HOME_LINKS, ...SITE_LINKS.flatMap(group => group.links)];
    expect(links.filter(link => !known.has(link.href))).toEqual([]);
    for (const path of [...CALENDAR_PATHS, ...CALCULATOR_PATHS, ...NEW_YEAR_PATHS]) expect(links.some(link => link.href === path), path).toBe(true);
  });

  it('용어 화면은 모두 용어 사전에서 바로 갈 수 있다', () => {
    const hub = pages.get('/words')!.html;
    for (const path of WORD_PATHS.slice(1)) expect(hub, path).toContain(`href="${path}"`);
  });
});

describe('링크 미리보기 그림', () => {
  it('공개 화면마다 그림이 있고, 그림에 쓰는 글자가 글꼴 파일에 모두 있다', async () => {
    const glyphs = woffCharacters(join(process.cwd(), 'src/fonts/share/joobi-share-bold.woff'));
    for (const path of PATHS) {
      const image = await shareImage(path);
      expect(image, path).not.toBeNull();
      expect([...shareImageText(image!)].filter(character => !glyphs.has(character.codePointAt(0)!)), `${path}: scripts/subset-share-font.py`).toEqual([]);
    }
  });

  it('없는 주소의 그림은 만들지 않는다', async () => {
    for (const path of ['/', '/words/none', '/calendar/none', '/calculators/none', '/about']) expect(await shareImage(path), path).toBeNull();
  });
});
