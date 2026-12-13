import { expect, it } from 'vitest';
import { quoteCacheMaxAge } from '@/lib/quoteCacheAge';

it('두 시장이 모두 닫힌 주말에는 지난 시세를 사흘까지, 장중에는 5분까지만 첫 화면에 다시 쓴다', () => {
  expect(quoteCacheMaxAge(new Date('2026-12-13T13:12:00+09:00'))).toBe(72 * 3600 * 1000); // 일요일 오후
  expect(quoteCacheMaxAge(new Date('2026-12-14T10:00:00+09:00'))).toBe(5 * 60 * 1000); // 월요일 국내 장중
  expect(quoteCacheMaxAge(new Date('2026-12-15T00:30:00+09:00'))).toBe(5 * 60 * 1000); // 화요일 새벽 미국 장중
});
