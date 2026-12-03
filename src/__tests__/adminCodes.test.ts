import { describe, expect, it } from 'vitest';
import { isCodeExpired, isCodeUsable } from '@/lib/adminCodes';
import { summarizeAdmitResults } from '@/lib/waitlistAdmin';

const NOW = Date.parse('2026-12-03T05:00:00Z');
const code = (over: Partial<Parameters<typeof isCodeUsable>[0]> = {}) => ({ is_active: true, use_count: 0, max_uses: 1, expires_at: null, ...over });

describe('관리자 코드 — 지금 나눠줘도 되는 코드 (재확인 O-12)', () => {
  it('만료된 코드는 복사 대상에서 뺀다 — 서버 가입 판정(expires_at <= now)과 같은 기준', () => {
    expect(isCodeUsable(code({ expires_at: '2026-12-02T00:00:00Z' }), NOW)).toBe(false);
    expect(isCodeUsable(code({ expires_at: '2026-12-03T05:00:00Z' }), NOW)).toBe(false);
    expect(isCodeUsable(code({ expires_at: '2026-12-04T00:00:00Z' }), NOW)).toBe(true);
    expect(isCodeExpired({ expires_at: 'not-a-date' }, NOW)).toBe(false);
  });

  it('소진·비활성 코드도 빼고, 무제한 코드는 남긴다', () => {
    expect(isCodeUsable(code({ use_count: 1 }), NOW)).toBe(false);
    expect(isCodeUsable(code({ is_active: false }), NOW)).toBe(false);
    expect(isCodeUsable(code({ max_uses: null, use_count: 99 }), NOW)).toBe(true);
  });
});

describe('가입 대기 — 처리 결과 요약', () => {
  it('허용·이미 가능·실패를 나눠 말하고 실패 이유를 숨기지 않는다', () => {
    expect(summarizeAdmitResults([
      { userId: 'a', ok: true, notify: 'sent' },
      { userId: 'b', ok: true, already: true },
      { userId: 'c', ok: false, error: '현재 베타 참여 인원이 모두 찼어요.' },
    ])).toBe('1명 입장을 허용했어요 · 1명은 이미 들어올 수 있었어요 · 1명은 허용하지 못했어요 — 현재 베타 참여 인원이 모두 찼어요.');
    expect(summarizeAdmitResults([])).toBe('처리한 계정이 없어요.');
  });
});
