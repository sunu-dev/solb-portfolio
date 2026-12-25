import { unstable_cache } from 'next/cache';

/**
 * 구글 뉴스가 검색을 거절할 때 대신 보일 지난 검색 결과.
 * 배포가 바뀌어도 남는 Next 데이터 캐시에, 검색마다 두 시간짜리 칸을 두고 그 시간에 처음 찾은 목록을 남긴다. 꺼낼 때는 이틀 안에서 가장 최근 칸을 쓴다.
 * 한 칸을 계속 고쳐 쓰지 않는 까닭: 오래된 칸을 꺼내면 Next가 뒤에서 다시 채우려다 실패해 꺼낼 때마다 'revalidating cache' 오류를 남긴다(2026-12-18~21 FRED가 막혔을 때 지표마다 약 200건).
 */
const SLOT_MS = 2 * 3600_000, SLOTS = 24;
export interface KeptNews<T> { at: number; items: T[] }

/** 칸 하나. 차 있으면 그 목록을 주고, 비어 있으면 fill이 준 목록을 남긴다. fill이 던지면 아무것도 남지 않는다. */
const slot = <T>(search: string, index: number, fill: () => Promise<KeptNews<T>>) => {
  // Next는 함수의 소스 글자까지 열쇠에 넣는데, 빌드가 줄인 변수 이름은 경로와 배포마다 다르다. 글자를 정해 두어야 카드와 다음 배포도 같은 칸을 찾는다. 남기는 목록의 모양을 바꾸면 v1을 올린다.
  const fillSlot = Object.assign(() => fill(), { toString: () => 'kept-news-v1' });
  return unstable_cache(fillSlot, [search, String(index)], { revalidate: 2 * SLOTS * SLOT_MS / 1000 })();
};

export async function keepNews<T>(search: string, items: T[]): Promise<void> {
  const at = Date.now();
  try { await slot(search, Math.floor(at / SLOT_MS), async () => ({ at, items })); } catch { /* 남기지 못해도 지금 찾은 기사는 그대로 보인다. */ }
}

export async function keptNews<T>(search: string): Promise<KeptNews<T> | undefined> {
  const newest = Math.floor(Date.now() / SLOT_MS);
  const slots = await Promise.allSettled(Array.from({ length: SLOTS }, (_, back) => slot<T>(search, newest - back, () => Promise.reject(Error('empty')))));
  return slots.find(found => found.status === 'fulfilled')?.value;
}
