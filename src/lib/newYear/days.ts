import type { EconomicKind } from '@/lib/economicEvents';

/** 새해 첫 장의 달력에 미리 적어 두는 날. 자료는 서버가 고르고(daysData), 여기에는 보일 말만 있다. */
export type DayKind = Exclude<EconomicKind, 'pce' | 'earnings' | 'holiday'> | 'off' | 'both' | 'usoff' | 'open' | 'seol';
export interface NewYearDay {
  date: string; kind: DayKind;
  /** 한국 시각. '밤 10시 30분' */ time?: string;
  /** 시각이 정해진 일정의 정확한 때. 달력 파일에만 쓴다. */ at?: string;
  /** 한국 공휴일 이름. '설날 연휴' */ label?: string;
  /** 발표된 숫자를 확인했는가. 홈의 말에만 쓴다. */ out?: boolean;
}

interface DayText { /** 날짜 칸에 들어가는 두세 글자 */ tag: string; name: string; note: string; /** 그날 홈에서 하는 말. past는 지나간 뒤 */ today: string; past?: string }
const TEXT: Record<DayKind, DayText> = {
  cpi: { tag: '물가', name: '미국 물가 발표', note: '미국 물가가 1년 전보다 얼마나 올랐는지 나와요', today: '미국 물가가 나와요', past: '미국 물가가 나왔어요' },
  jobs: { tag: '고용', name: '미국 고용 발표', note: '미국 일자리와 실업률이 어떻게 변했는지 나와요', today: '미국 고용 숫자가 나와요', past: '미국 고용 숫자가 나왔어요' },
  fomc: { tag: '금리', name: '미국 금리 결정', note: '미국 중앙은행이 기준금리를 정한 결과가 나와요', today: '미국 금리가 정해져요', past: '미국 금리가 정해졌어요' },
  bok: { tag: '한은', name: '한국은행 금리 결정', note: '한국은행이 우리나라 기준금리를 정해요', today: '한국은행이 금리를 정해요', past: '한국은행이 금리를 정했어요' },
  off: { tag: '휴장', name: '한국 증시 휴장', note: '쉬는 날이에요', today: '한국 증시가 쉬어요' },
  both: { tag: '휴장', name: '한국·미국 증시 휴장', note: '쉬는 날이에요', today: '한국과 미국 증시가 쉬어요' },
  usoff: { tag: '미휴장', name: '미국 증시 휴장', note: '미국 공휴일이라 쉬는 날이에요', today: '미국 증시가 쉬어요' },
  open: { tag: '10시', name: '새해 첫 거래일', note: '한국 증시가 한 시간 늦은 10시에 열려요', today: '한국 증시가 한 시간 늦게 열려요', past: '한국 증시가 한 시간 늦게 열렸어요' },
  seol: { tag: '설날', name: '설날', note: '떡국을 먹는 날이에요', today: '설날이에요' },
};
/** 받침이 있으면 '이라', 없으면 '라'. 공휴일 이름은 모두 한글로 끝난다. */
const because = (label: string) => `${label}${(label.charCodeAt(label.length - 1) - 0xAC00) % 28 ? '이라' : '라'}`;
const REST_REASON: Record<string, string> = { 신정: '새해 첫날이라', '연말 휴장': '한 해의 마지막 날이라' };

export function dayText({ kind, label }: Pick<NewYearDay, 'kind' | 'label'>): DayText {
  const text = TEXT[kind];
  return label ? { ...text, note: `${REST_REASON[label] ?? because(label.replace(/대체$/, '대체공휴일'))} ${text.note}` } : text;
}
/** 한국 증시가 쉬는 날인가. 주말과 같은 색으로 적는다. */
export const isRestDay = ({ kind }: Pick<NewYearDay, 'kind'>) => kind === 'off' || kind === 'both' || kind === 'seol';
export const DAY_KINDS = Object.keys(TEXT) as DayKind[];
/** 아무 일정이 없는 날에 친 동그라미. */
export const PLAIN_DAY = { note: '이 장을 다시 펼쳐 볼 날이에요', today: '이 장을 다시 펼쳐 보기로 한 날이에요' };

/** 동그라미 친 날 홈에서 하는 말. 발표는 시각이 지나도 숫자를 확인하기 전까지는 나왔다고 하지 않는다. */
export const circledLine = (events: readonly NewYearDay[], now: number) => events.length ? events.map(event => {
  const { today, past } = dayText(event), over = event.out || (event.kind === 'open' && !!event.at && now >= Date.parse(event.at));
  return `${event.time ? `${event.time}에 ` : ''}${over && past || today}.`;
}).join(' ') : `${PLAIN_DAY.today}.`;
