import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import JoobiSproutRig, { SPROUT_RIG_IMAGE } from '@/components/learning/JoobiSproutRig';
import { JOOBI_CHARACTERS } from '@/config/joobiCharacters';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? (entry.name === '__tests__' || entry.name === 'brand-preview' ? [] : sources(join(dir, entry.name)))
    : /\.tsx$/.test(entry.name) ? [join(dir, entry.name)] : []);
}

// SVG <image> is downloaded as is (no Next image optimizer). The 1254px originals are 744-827KB; the header
// logo once loaded one on every page (2026-12-08).
describe('Joobi pictures stay light', () => {
  it('the animated rig uses the small WebP, not the 1254px PNG', () => {
    const svg = renderToStaticMarkup(createElement('svg', null, createElement(JoobiSproutRig, { id: 't', classes: {} })));
    expect(svg).toContain(SPROUT_RIG_IMAGE);
    expect(svg).not.toContain('sprout-avatar-v1.png');
  });

  it('every SVG picture file is under 40KB', () => {
    for (const path of [SPROUT_RIG_IMAGE, ...JOOBI_CHARACTERS.map(character => character.svgImage)]) {
      expect(statSync(`public${path}`).size, path).toBeLessThan(40 * 1024);
    }
  });

  it('no SVG <image> in the app points at an original character PNG', () => {
    const offenders = sources('src').filter(file => /<image\s+href=\{[^}]*\.image\}|<image\s+href="[^"]*avatar-v1\.png"/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
