import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HOME_SNAPSHOT_KEY, HOME_SNAPSHOT_MAX_AGE, HOME_SNAPSHOT_SCRIPT, usableSnapshot } from '@/lib/homeSnapshot';
import { USER_STORAGE_KEYS } from '@/lib/userStorage';

// 2026-12-14: 재방문 첫 그림 0.1초 목표 — 비로그인 방문자에게 지난 홈 사본을 첫 그림에 그린다.
describe('재방문 홈 사본', () => {
  const now = 1_800_000_000_000;
  const raw = (patch: object = {}) => JSON.stringify({ html: '<div data-home-root>홈</div>', build: 'b1', ts: now - 1000, ...patch });

  it('같은 배포·3일 안·비로그인일 때만 쓴다', () => {
    expect(usableSnapshot(raw(), 'b1', false, now)?.html).toContain('홈');
    expect(usableSnapshot(raw(), 'b2', false, now)).toBeNull(); // 배포가 바뀌면 스타일 이름이 달라 깨진 화면이 된다
    expect(usableSnapshot(raw(), 'b1', true, now)).toBeNull(); // 로그인 이용자 홈(보유 종목)은 평문 사본을 남기지 않는다
    expect(usableSnapshot(raw({ ts: now - HOME_SNAPSHOT_MAX_AGE - 1 }), 'b1', false, now)).toBeNull();
    expect(usableSnapshot('{깨진', 'b1', false, now)).toBeNull();
  });

  it('첫 스크립트도 같은 규칙을 쓰고, 사본은 계정 전환·로그아웃 정리 대상이다', () => {
    expect(HOME_SNAPSHOT_SCRIPT).toContain(HOME_SNAPSHOT_KEY);
    expect(HOME_SNAPSHOT_SCRIPT).toContain("getAttribute('data-auth-hint') !== 'member'");
    expect(HOME_SNAPSHOT_SCRIPT).toContain('snap.build === build');
    expect(USER_STORAGE_KEYS).toContain(HOME_SNAPSHOT_KEY);
    // 새 요소를 끼우면 React 화면 맞추기가 어긋났다(#418). layout이 내용 비교를 하지 않는 빈 자리를 미리 그린다.
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toMatch(/id=\{HOME_SNAPSHOT_ID\}[^>]*suppressHydrationWarning[^>]*dangerouslySetInnerHTML/);
    expect(layout).toContain('name="joobi-build"');
  });

  it('로그인 이용자 화면은 저장하지 않는다', () => {
    const home = readFileSync('src/app/HomeContent.tsx', 'utf8');
    expect(home).toMatch(/if \(!ready \|\| user \|\| currentSection !== 'portfolio' \|\| analysisSymbol\) return;/);
  });
});
