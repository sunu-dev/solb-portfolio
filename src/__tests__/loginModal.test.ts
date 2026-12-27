import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import LoginModal from '@/components/auth/LoginModal';

function render(isOpen = true, returnError: 'cancelled' | 'failed' | null = null) {
  return renderToStaticMarkup(createElement(LoginModal, {
    isOpen, onClose: vi.fn(), onKakaoLogin: vi.fn(async () => true), returnError,
  }));
}

describe('로그인 화면 기본 상태', () => {
  it('닫힌 화면은 렌더링하지 않는다', () => {
    expect(render(false)).toBe('');
  });
  it('카카오 인증은 생년월일이나 동의 입력 없이 시작할 수 있다', () => {
    const html = render();
    expect(html).toContain('카카오로 로그인');
    expect(html).not.toContain('Google');
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<fieldset');
  });
  it('로그인 상단은 단순한 주비 워드마크와 짧은 문구를 사용한다', () => {
    const html = render();
    expect(html).toContain('joobi-lockup--modal');
    expect(html).toContain('오늘은 어때요?');
    expect(html).toContain('가격과 소식을 한곳에서 확인해요.');
  });
  it('로그인과 회원가입 진입을 구분하고 로그인에는 가입 조건을 표시하지 않는다', () => {
    const html = render();
    expect(html).toContain('주비에 로그인');
    expect(html).toContain('처음이신가요?');
    expect(html).toContain('회원가입</button>');
    expect(html).not.toContain('초대 코드');
    expect(html).not.toContain('생년월일');
    expect(html).not.toContain('필수 항목 모두 동의');
  });
  it('이름 있는 네이티브 대화상자와 별도 약관 링크를 제공한다', () => {
    const html = render();
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-labelledby="login-title"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('개인정보처리방침');
    expect(html).not.toContain('국외이전 포함');
  });
  it('소개 화면의 가입 버튼(/?signup=1)은 회원가입 쪽으로 바로 연다 (2026-12-22)', () => {
    const html = renderToStaticMarkup(createElement(LoginModal, {
      isOpen: true, onClose: vi.fn(), onKakaoLogin: vi.fn(async () => true), initialMode: 'signup',
    }));
    expect(html).toContain('주비 시작하기');
    expect(html).toContain('카카오로 가입하기');
    expect(html).toContain('이미 회원이신가요?');
  });
  it('다른 화면에서 하던 일을 이어 하려고 열렸으면 일반 안내 대신 그 일을 말한다 (2026-12-28)', () => {
    const purpose = '로그인하면 적은 이유를 종목 메모에 넣을지 물어봐요.';
    const html = renderToStaticMarkup(createElement(LoginModal, { isOpen: true, onClose: vi.fn(), onKakaoLogin: vi.fn(async () => true), purpose }));
    expect(html).toContain(purpose);
    expect(html).not.toContain('가입한 카카오 계정으로 이어서 이용해요.');
    expect(render()).toContain('가입한 카카오 계정으로 이어서 이용해요.');
  });
  it('카카오 인증이 취소되어 돌아오면 재시도와 둘러보기 경로를 안내한다', () => {
    const html = render(true, 'cancelled');
    expect(html).toContain('카카오 로그인이 취소됐어요.');
    expect(html).toContain('먼저 둘러보기');
  });
});
