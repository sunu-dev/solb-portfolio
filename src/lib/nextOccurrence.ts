import { daysBetween, kstDate } from '@/utils/kstDate';

/** 서버와 브라우저가 같은 규칙으로 '다음 일정'을 고른다. 서버가 만든 화면은 며칠 전 것일 수 있어 브라우저가 다시 계산한다. */
export interface Occurrence { at: string; timeKnown: boolean }

/** 시각을 모르는 일정은 그날(한국 날짜)이 끝날 때까지 남은 것으로 본다. */
const endsAt = ({ at, timeKnown }: Occurrence) => timeKnown ? Date.parse(at) : Date.parse(`${kstDate(at).key}T23:59:59+09:00`);

/** 아직 지나지 않은 첫 일정의 자리. 모두 지났으면 -1. 목록은 날짜순이어야 한다. */
export const nextIndex = (items: readonly Occurrence[], now: number) => items.findIndex(item => endsAt(item) >= now);

/** 발표 시각이 됐는지. 시각을 모르는 일정은 그날이 되면 된 것으로 본다. */
export const hasCome = ({ at, timeKnown }: Occurrence, now: number) => timeKnown ? Date.parse(at) <= now : kstDate(at).key <= kstDate(now).key;

/** 오늘 · 내일 · 17일 남았어요 */
export function countdown(at: string, now: number): string {
  const days = daysBetween(kstDate(now).key, kstDate(at).key);
  return days <= 0 ? '오늘이에요' : days === 1 ? '내일이에요' : `${days}일 남았어요`;
}
