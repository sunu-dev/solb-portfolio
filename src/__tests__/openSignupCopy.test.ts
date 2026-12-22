import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 2026-12-15부터 가입은 오픈(app_config service_mode=open)인데, 홍보 링크가 향하는 /about과 도움말이
 * 12/22까지 "가입에는 초대 코드가 필요해요"라고 안내하고 있었다. 방문자 가입 0명의 원인 후보.
 * 가입을 다시 초대제로 돌리면(service_mode beta + invite_required true) 이 시험과 두 화면의 문구를 함께 바꾼다.
 */
const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

describe('공개 안내 문구는 오픈 가입과 맞는다', () => {
  for (const file of ['src/app/about/page.tsx', 'src/app/help/page.tsx']) {
    it(`${file}는 초대 코드가 필요하다고 안내하지 않는다`, () => {
      const source = read(file);
      expect(source).not.toMatch(/초대 코드가 필요|초대 코드로 시작|초대 코드를 받은 분부터|초대 조건이 적용/);
    });
  }

  it('소개 화면의 가입 버튼은 회원가입 화면으로 바로 연다', () => {
    const source = read('src/app/about/page.tsx');
    expect(source).toContain('href="/?signup=1"');
    expect(source).toContain('카카오로 무료 시작하기');
  });
});
