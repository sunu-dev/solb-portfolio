import { AVERAGE_PATH, HUB_PATH, RETURN_PATH } from '@/lib/calculators/copy';
import { NEW_YEAR_PATH } from '@/lib/newYear/copy';
import { MARKET_SLUGS, RELEASE_SLUGS } from '@/lib/publicCalendar';
import { WORD_PAGES, wordPath } from '@/lib/words';

/** 검색과 공유 링크로 바로 들어오는 화면. 사이트맵과 링크 미리보기 그림이 이 목록을 쓴다. */
export const CALENDAR_PATHS: string[] = ['/calendar', ...[...RELEASE_SLUGS, ...MARKET_SLUGS].map(slug => `/calendar/${slug}`)];
export const WORD_PATHS: string[] = ['/words', ...WORD_PAGES.map(word => wordPath(word.slug))];
export const CALCULATOR_PATHS: string[] = [HUB_PATH, AVERAGE_PATH, RETURN_PATH];
export const NEW_YEAR_PATHS: string[] = [NEW_YEAR_PATH];
