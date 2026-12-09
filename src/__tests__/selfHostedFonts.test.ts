import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

it('serves Pretendard from joobi.kr: every subset the stylesheet names is in the repository', () => {
  const css = read('src/fonts/pretendard/pretendard-dynamic-subset.css');
  const files = [...css.matchAll(/url\(\.\/([^)]+)\)/g)].map(match => match[1]);
  expect(files).toHaveLength(92);
  for (const file of files) expect(existsSync(join(root, 'src/fonts/pretendard', file)), file).toBe(true);
  expect(read('src/app/layout.tsx')).toContain("import '@/fonts/pretendard/pretendard-dynamic-subset.css'");
});

it('keeps first paint free of third-party stylesheets and fonts', () => {
  expect(read('src/app/globals.css')).not.toMatch(/@import\s+url\(\s*['"]?https?:/);
  const config = read('next.config.ts');
  expect(config).toMatch(/"style-src 'self' 'unsafe-inline'"/);
  expect(config).toMatch(/"font-src 'self' data:"/);
});

it('loads the handwritten wordmark only on the internal preview screens', () => {
  expect(read('src/app/layout.tsx')).not.toContain('single-day');
  expect(read('src/app/brand-preview/layout.tsx')).toContain('joobi-single-day-regular.ttf');
});
