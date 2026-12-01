#!/usr/bin/env node
// Rebuild the page-title font after a page title changes.
//   1. Download Sunflower-Bold.ttf from TITLE_FONT.source (OFL; license copy in public/fonts/brand).
//   2. node scripts/subset-title-font.mjs /path/to/Sunflower-Bold.ttf
// Needs fontTools' pyftsubset. The test in src/__tests__/pageTitleFont.test.ts fails until this is rerun.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TITLE_FONT, pageTitleCharacters } from './page-title-text.mjs';

const source = process.argv[2];
if (!source) throw new Error('Usage: node scripts/subset-title-font.mjs /path/to/Sunflower-Bold.ttf');
const digest = createHash('sha256').update(readFileSync(source)).digest('hex');
if (digest !== TITLE_FONT.sha256) throw new Error(`Unexpected source font ${digest}; expected ${TITLE_FONT.sha256}`);

const work = mkdtempSync(join(tmpdir(), 'joobi-title-font-'));
try {
  const text = join(work, 'text.txt');
  writeFileSync(text, pageTitleCharacters());
  execFileSync(process.env.PYFTSUBSET || 'pyftsubset', [source, `--text-file=${text}`, '--flavor=woff', '--no-hinting', '--name-IDs=*', '--name-legacy', `--output-file=${TITLE_FONT.output}`], { stdio: 'inherit' });
  console.log(`${TITLE_FONT.output}: ${readFileSync(TITLE_FONT.output).length} bytes, ${[...pageTitleCharacters()].length} characters`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
