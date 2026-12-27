import type { MetadataRoute } from 'next';
import { CALCULATORS_CHECKED } from '@/lib/calculators/copy';
import { CALCULATOR_PATHS, CALENDAR_PATHS, NEW_YEAR_PATHS, WORD_PATHS } from '@/lib/publicPaths';
import { WORDS_CHECKED } from '@/lib/words';

const page = (path: string, changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly', priority: number, lastModified?: string) =>
  ({ url: `https://joobi.kr${path}`, changeFrequency, priority, ...(lastModified ? { lastModified } : {}) });

/** 고친 날은 아는 화면에만 적는다. 만들 때마다 오늘로 적으면 검색 엔진이 그 값을 믿지 않는다. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    page('/', 'daily', 1),
    page('/about', 'monthly', 0.9),
    ...CALENDAR_PATHS.map(path => page(path, path.endsWith('-hours') ? 'monthly' : 'daily', 0.8)),
    ...CALCULATOR_PATHS.map(path => page(path, 'monthly', 0.8, CALCULATORS_CHECKED)),
    ...NEW_YEAR_PATHS.map(path => page(path, 'monthly', 0.8)),
    ...WORD_PATHS.map(path => page(path, 'monthly', path === '/words' ? 0.8 : 0.7, WORDS_CHECKED)),
    page('/help', 'monthly', 0.5),
    page('/notices', 'weekly', 0.3),
    page('/terms', 'yearly', 0.2),
    page('/privacy', 'yearly', 0.2),
  ];
}
