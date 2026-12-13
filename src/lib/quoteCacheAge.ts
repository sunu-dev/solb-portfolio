import { getMarketStatus } from '@/utils/marketStatus';

/**
 * 브라우저에 저장한 지난 시세 응답을 첫 화면에 다시 쓸 수 있는 최대 나이.
 * 국내·미국 정규장이 모두 닫혀 있으면(주말·휴장·밤) 가격이 바뀌지 않으므로 사흘까지 먼저 보여준다
 * (2026-12-13 실기기: 주말에 다시 열면 첫 화면이 '시세를 확인하지 못했어요'로 비어 보였다).
 * 장중이나 개장 직전에는 5분 넘은 값이 지금 가격처럼 보이지 않게 버린다. 어느 쪽이든 새 응답이 오면 바로 덮는다.
 */
export function quoteCacheMaxAge(now: Date = new Date()): number {
  const markets = getMarketStatus(now);
  return markets.kr.status === 'closed' && markets.us.status === 'closed' ? 72 * 3600 * 1000 : 5 * 60 * 1000;
}
