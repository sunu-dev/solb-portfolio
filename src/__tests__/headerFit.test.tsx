import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import FeatureDirectory from '@/components/layout/FeatureDirectory';
import Header from '@/components/layout/Header';
import StartupShell from '@/components/layout/StartupShell';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));

/**
 * 2026-12-28: 12/9에 사전 단추를 머리글에 더하면서 좁은 화면 규칙을 그대로 두어, 391~430px와 350px 이하 휴대폰에서
 * 로그인 단추가 오른쪽으로 밀려 잘렸다(393px에서 22px). 시험 환경은 화면을 그리지 않으므로 실제로 나오는 단추를 세고,
 * 스타일 파일의 규칙을 폭마다 적용해 머리글에 필요한 폭을 더한다. 단추를 더해 넘치면 여기서 어느 폭인지 나온다.
 */
const PHONE = Array.from({ length: 767 - 320 + 1 }, (_, i) => 320 + i);
// 크로미움에서 잰 값을 올림했다(로고 85.8, '로그인' 글자 33.5). 계정 단추는 UserMenu의 왼쪽 여백 8과 단추 44.
const LOGO = 86, LOGIN_TEXT = 34, ACCOUNT = 52;

const css = readFileSync('src/components/layout/Navigation.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules: { selectors: string[]; body: string; min: number; max: number }[] = [];
for (const [, query, inside, plain] of css.matchAll(/@media\(([^)]*)\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}@]+\{[^{}]*\})/g)) {
  const limit = Number(query?.match(/width:\s*(\d+)px/)?.[1]);
  if (query && !limit) continue; // 폭과 상관없는 조건(움직임 줄이기)
  for (const [, selectors, body] of (plain ?? inside).matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({
    selectors: selectors.split(',').map(selector => selector.trim()), body,
    min: query?.startsWith('min') ? limit : 0, max: query?.startsWith('max') ? limit : Infinity,
  });
}
/** 폭 w에서 .name에 걸리는 값. 클래스 하나짜리 규칙뿐이라 나중에 적힌 것이 이긴다. */
const value = (name: string, property: string, w: number) => rules
  .filter(rule => rule.selectors.includes(`.${name}`) && w >= rule.min && w <= rule.max)
  .flatMap(rule => [...rule.body.matchAll(/([\w-]+):([^;]+)/g)]).filter(([, key]) => key === property).at(-1)?.[2].trim();
const px = (name: string, property: string, w: number) => parseFloat(value(name, property, w) ?? '0');

/** 머리글 오른쪽 단추들의 클래스 이름, 나온 차례대로. */
const controls = (html: string) => {
  const inside = html.split(/_actions_\w+"[^>]*>/)[1].split('</header>')[0];
  const found = [...inside.matchAll(/class="([^"]*)"/g)].map(([, names]) => [...names.matchAll(/_([A-Za-z]+)_[0-9a-f]+/g)].map(([, name]) => name))
    .filter(names => names.some(name => ['action', 'searchWrap', 'login'].includes(name)));
  return inside.includes('aria-label="계정 메뉴"') ? [...found, ['account']] : found;
};
const shown = (list: string[][], w: number) => list.filter(names => !names.some(name => value(name, 'display', w) === 'none'));
const needed = (list: string[][], w: number) => {
  const visible = shown(list, w);
  const widths = visible.map(names => names.includes('account') ? ACCOUNT
    : names.includes('login') ? LOGIN_TEXT + 2 * parseFloat(value('login', 'padding', w)!.split(' ')[1]) + px('login', 'margin-left', w)
      : names.includes('searchWrap') ? px('search', 'width', w) + px('search', 'margin-left', w) : px('action', 'width', w));
  return 2 * px('inner', 'padding-inline', w) + LOGO + px('inner', 'gap', w)
    + widths.reduce((sum, width) => sum + width, 0) + (visible.length - 1) * px('actions', 'gap', w);
};

const guest = controls(renderToStaticMarkup(<Header />));
const member = controls(renderToStaticMarkup(<Header user={{ id: 'u', user_metadata: { name: '시험' } } as unknown as User} />));
const shell = controls(renderToStaticMarkup(<StartupShell />));

describe('휴대폰 머리글의 폭', () => {
  it.each([['비회원', guest, 'login'], ['회원', member, 'account'], ['첫 화면 뼈대', shell, 'login']])('%s: 320px부터 마지막 단추까지 화면 안에 들어간다', (_, list, last) => {
    expect(list.at(-1)).toEqual([last]);
    const over = PHONE.filter(w => needed(list, w) > w).map(w => `${w}px에서 ${Math.ceil(needed(list, w) - w)}px 넘침`);
    expect(over).toEqual([]);
    for (const w of PHONE) expect(shown(list, w).at(-1)).toEqual([last]);
  });

  it('첫 화면 뼈대와 실제 머리글은 같은 단추를 같은 차례로 둔다(다르면 화면이 준비될 때 단추가 튄다)', () => {
    expect(shell).toEqual(guest);
  });

  it('좁아서 숨긴 단추는 더보기 메뉴에 있다', () => {
    const hidden = guest.filter(names => !shown(guest, 320).includes(names)).map(names => names[1]);
    expect(hidden.sort()).toEqual(['guestSettings', 'help', 'theme']);
    const menu = renderToStaticMarkup(<FeatureDirectory onNavigate={() => {}} />);
    for (const label of ['설정', '도움말', '다크 모드']) expect(menu).toContain(`>${label}<`);
  });

  it('들어가는 폭에서는 숨기지 않는다', () => {
    expect(shown(guest, 428)).toContainEqual(['action', 'help']);
    expect(shown(guest, 360)).toContainEqual(['action', 'theme']);
  });

  it('글자를 크게 쓰는 휴대폰에서 모자란 폭은 로그인 단추가 아니라 아이콘 단추가 줄어 메운다', () => {
    expect(value('actions', 'min-width', 360)).toBe('0');
    expect(value('login', 'flex-shrink', 360)).toBe('0');
    expect(value('action', 'flex-shrink', 360)).toBeUndefined();
    expect(px('action', 'min-width', 360)).toBeGreaterThanOrEqual(24);
  });
});
