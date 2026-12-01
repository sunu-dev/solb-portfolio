import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import JoobiStageScene from '@/components/learning/JoobiStageScene';
import { JOOBI_STAGES, type JoobiStage } from '@/lib/joobiProgress';

const STAGES = Object.keys(JOOBI_STAGES) as JoobiStage[];
const css = readFileSync(join(process.cwd(), 'src/components/learning/JoobiStageScene.module.css'), 'utf8');

describe('Joobi stage scenes', () => {
  it('draws a decorative scene for every real server stage without leaving the status text', () => {
    for (const stage of STAGES) {
      const html = renderToStaticMarkup(createElement(JoobiStageScene, { stage }));
      expect(html).toContain(`data-stage="${stage}"`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain(JOOBI_STAGES[stage]);
    }
  });

  it('keeps SVG resources unique and resolvable when several scenes are mounted', () => {
    const html = renderToStaticMarkup(createElement('div', null, ...STAGES.map(stage => createElement(JoobiStageScene, { key: stage, stage }))));
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const match of html.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(match[1]);
  });

  it('uses the chosen portrait as is for characters without a rig', () => {
    const html = renderToStaticMarkup(createElement(JoobiStageScene, { stage: 'writing', character: 'dog' }));
    expect(html).toContain('dog-avatar-v1.png');
    expect(html).not.toContain('clip-path');
  });

  it('only animates when the reader has not asked for reduced motion', () => {
    const media = '@media (prefers-reduced-motion:no-preference) {';
    const start = css.indexOf(media);
    expect(start).toBeGreaterThan(-1);
    let depth = 0, end = start + media.length - 1;
    for (; end < css.length; end++) {
      if (css[end] === '{') depth++;
      if (css[end] === '}' && --depth === 0) break;
    }
    const outside = css.slice(0, start) + css.slice(end + 1);
    expect(outside).not.toMatch(/animation\s*:/);
    for (const stage of STAGES) expect(css.slice(start, end)).toContain(`[data-stage='${stage}']`);
  });
});
