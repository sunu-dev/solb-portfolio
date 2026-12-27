/** 한국 날짜·시각 표기. 서버(UTC)와 브라우저 어디서 불러도 같은 글이 나온다. */
const KST_OFFSET_MS = 9 * 3600000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export interface KstDate { key: string; year: number; month: number; day: number; weekday: string; hour: number; minute: number }

export function kstDate(at: string | number): KstDate {
  const date = new Date((typeof at === 'number' ? at : Date.parse(at)) + KST_OFFSET_MS);
  return {
    key: date.toISOString().slice(0, 10),
    year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    weekday: WEEKDAYS[date.getUTCDay()], hour: date.getUTCHours(), minute: date.getUTCMinutes(),
  };
}

/** 'YYYY-MM-DD'처럼 시각이 없는 날짜의 요일 등. */
export const dayOf = (key: string): KstDate => kstDate(`${key}T00:00:00+09:00`);

/** 1월 13일 (수) */
export const shortDay = (date: Pick<KstDate, 'month' | 'day' | 'weekday'>) => `${date.month}월 ${date.day}일 (${date.weekday})`;
/** 1월 13일 수요일 */
export const longDay = (date: Pick<KstDate, 'month' | 'day' | 'weekday'>) => `${date.month}월 ${date.day}일 ${date.weekday}요일`;
/** 22:30 */
export const clock = (date: Pick<KstDate, 'hour' | 'minute'>) => `${String(date.hour).padStart(2, '0')}:${String(date.minute).padStart(2, '0')}`;
/** 밤 10시 30분 · 새벽 4시 · 오전 9시 */
export function spokenClock({ hour, minute }: Pick<KstDate, 'hour' | 'minute'>): string {
  const part = hour < 6 ? '새벽' : hour < 12 ? '오전' : hour < 18 ? '오후' : hour < 21 ? '저녁' : '밤';
  return `${part} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ''}`;
}
/** 자정부터 센 분으로 적은 시각. 하루를 넘거나 앞서면 그날 시계로 바꾼다. */
export function spokenMinutes(minutes: number): string {
  const wrapped = (minutes % 1440 + 1440) % 1440;
  return spokenClock({ hour: Math.floor(wrapped / 60), minute: wrapped % 60 });
}

/** 두 한국 날짜 사이의 날수(뒤 − 앞). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
/** 'YYYY-MM-DD'에 날수를 더한다. */
export const addDays = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
