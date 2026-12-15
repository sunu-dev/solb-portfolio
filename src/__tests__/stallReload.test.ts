import { describe, expect, it } from 'vitest';
import { claimStallReload, STALL_RELOAD_WINDOW_MS } from '@/lib/stallReload';

// 2026-12-15: 동의 확인이 멈추면 페이지를 한 번만 새로 연다. 진짜 장애일 때 새로고침이 반복되면 안 된다.
const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
};

describe('멈춘 계정 확인 — 한 번만 새로 열기', () => {
  it('같은 탭·같은 계정에서는 10분 안에 한 번만 허락한다', () => {
    const storage = memory();
    expect(claimStallReload('u1', storage, 1_000)).toBe(true);
    expect(claimStallReload('u1', storage, 1_000 + 60_000)).toBe(false);
    expect(claimStallReload('u1', storage, 1_000 + STALL_RELOAD_WINDOW_MS)).toBe(true);
  });

  it('다른 계정으로 바뀌면 다시 한 번 허락한다', () => {
    const storage = memory();
    expect(claimStallReload('u1', storage, 1_000)).toBe(true);
    expect(claimStallReload('u2', storage, 2_000)).toBe(true);
  });

  it('저장소를 쓸 수 없거나 기록이 망가졌으면 새로 열지 않는다', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(claimStallReload('u1', broken, 1_000)).toBe(false);
    const ignored = { getItem: () => null, setItem: () => {} }; // 쓰기가 조용히 무시되는 저장소
    expect(claimStallReload('u1', ignored, 1_000)).toBe(false);
    const storage = memory();
    storage.setItem('joobi_stall_reload', '{not json');
    expect(claimStallReload('u1', storage, 1_000)).toBe(false);
  });
});
