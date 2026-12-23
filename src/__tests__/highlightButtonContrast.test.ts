import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';

const files = (readdirSync('src', { recursive: true }) as string[]).filter(file => file.endsWith('.module.css'));

// globals.css의 `.dark button { color }`는 클래스 하나짜리 규칙보다 세다. 노란 바탕 위 글자가 다크에서 흰색으로 뒤집혀
// 소개 화면의 가장 중요한 버튼이 거의 안 보였다(2026-12-23). 글자색은 --text-on-highlight, 선택자는 두 겹 이상이어야 한다.
/** 같은 폴더의 화면 코드에서 이 클래스를 <button>에 바로 쓰는가. 버튼 안의 span은 자기 색을 그대로 지킨다. */
function onButton(file: string, name: string): boolean {
  const dir = join('src', dirname(file));
  return readdirSync(dir).filter(entry => entry.endsWith('.tsx')).some(entry =>
    readFileSync(join(dir, entry), 'utf8').split('<button').slice(1).some(chunk => new RegExp(`styles\\.${name}\\b`).test(chunk.split(/<[a-zA-Z/]/)[0])));
}

it('노란 바탕 위 글자색은 다크 모드에서도 뒤집히지 않는다', () => {
  const broken: string[] = [];
  let checked = 0;
  for (const file of files) {
    const css = readFileSync(join('src', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/background(?:-color)?:\s*var\(--brand-highlight\)/.test(body) || !/(?:^|[;\s])color:/.test(body)) continue;
      checked++;
      const weight = (selector.match(/\.|\[|:(?!:|where)/g) ?? []).length;
      const single = weight < 2 && onButton(file, selector.trim().slice(1));
      if (!/color:\s*var\(--text-on-highlight\)/.test(body) || single) broken.push(`${file} ${selector.trim()}`);
    }
  }
  expect(checked).toBeGreaterThan(1);
  expect(broken).toEqual([]);
});
