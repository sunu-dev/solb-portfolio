import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import StartupShell from '@/components/layout/StartupShell';
import PortfolioEmptyState from '@/components/portfolio/PortfolioEmptyState';
import { HOME_LINKS } from '@/config/siteLinks';

// 2026-12-14: 서버가 보내는 첫 화면이 로딩 화면뿐이라 느린 휴대폰 망에서 5초 가까이 '화면을 불러오고 있어요'만 보였다.
describe('첫 화면 뼈대', () => {
  const html = renderToStaticMarkup(<StartupShell />);

  it('비로그인 방문자에게 홈의 머리·제목·검색창을 서버 HTML로 보이고, 로그인 기록이 있으면 기존 로딩 화면을 쓴다', () => {
    expect(html).toContain('data-startup-shell');
    expect(html).toContain('내 투자');
    expect(html).toContain('어떤 종목을 찾으세요?');
    expect(html).toContain('data-startup-screen'); // AccountAccessStatus(로그인 기록이 있는 브라우저용)
    expect(html).toMatch(/role="status"[^>]*>주비 화면을 불러오고 있어요\./);
  });

  it('제목 아래 한 줄은 준비된 홈과 같다(다르면 준비되는 순간 아래가 움직인다)', () => {
    const noop = () => {}, subtitle = (page: string) => page.match(/<h1>내 투자<\/h1>\s*<p[^>]*>([^<]+)<\/p>/)?.[1];
    const home = renderToStaticMarkup(<PortfolioEmptyState title="" suggestions={[]} onSearch={noop} onRegister={noop} onStock={noop} onSample={noop} onReport={noop} />);
    expect(subtitle(home)).toBeTruthy();
    expect(subtitle(html)).toBe(subtitle(home));
  });

  it('로그인 확인이 느리면 오류 대신 느리다는 안내와 다시 연결을 먼저 보인다', () => {
    const slow = renderToStaticMarkup(<StartupShell slow />);
    expect(slow).toContain('연결이 느려 로그인 확인이 늦어지고 있어요');
    expect(slow).toMatch(/<details[^>]*open=""/);
    expect(slow).not.toContain('지금 계정을 확인할 수 없어요');
  });

  it('준비 전 뼈대의 버튼은 초점을 받지 않는다', () => {
    const guest = html.split('data-startup-screen')[0];
    for (const button of guest.match(/<button[^>]*>/g) ?? []) expect(button).toContain('tabindex="-1"');
  });

  it('서버 HTML에 공개 화면으로 가는 링크가 있다(검색 엔진은 홈의 링크로 다른 화면을 찾는다)', () => {
    const guest = html.split('data-startup-screen')[0];
    for (const link of HOME_LINKS) expect(guest).toContain(`href="${link.href}"`);
  });

  it('첫 스크립트가 로그인 기록이나 로그인 복귀를 보고 로딩 화면 쪽을 고른다', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toContain("setAttribute('data-auth-hint', 'member')");
    expect(layout).toMatch(/sb-\.\+-auth-token/);
    expect(readFileSync('src/components/layout/StartupShell.module.css', 'utf8')).toContain(":global(html[data-auth-hint='member']) .guest { display: none; }");
  });
});
