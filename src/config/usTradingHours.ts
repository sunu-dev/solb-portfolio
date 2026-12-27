import { spokenMinutes } from '@/utils/kstDate';

/** 미국 증시의 하루. 미국 동부 시각(분)이다. 주간거래는 전날 저녁 8시(대체거래소)에 시작해 새벽 4시에 끝난다. */
export const US_SESSIONS = [
  { label: '주간거래', from: -240, to: 240, note: '한국 낮에 열려요. 대체거래소가 먼저 열고 한 시간 뒤 나스닥 같은 정규거래소도 열어요. 증권사마다 시각이 달라요.' },
  { label: '프리마켓', from: 240, to: 570, note: '정규장보다 먼저 여는 시간이에요. 아침에 나온 실적과 소식이 여기서 먼저 반영돼요.' },
  { label: '정규장', from: 570, to: 960, note: '거래가 가장 많은 시간이에요. 종가도 이때 정해져요.', main: true },
  { label: '애프터마켓', from: 960, to: 1200, note: '정규장이 끝난 뒤예요. 이때 실적을 내는 회사가 많아요.' },
];
/** 미국 동부 시각에 더하면 한국 시각이 되는 분. */
export const US_SHIFT = { winter: 840, summer: 780 };

/** 하루 시간표 그림의 자리. 한국 시각(분)이고 주간거래가 열리는 때부터 하루다. */
export function usBoard(shift: number) {
  const rows = US_SESSIONS.map(session => ({ ...session, from: session.from + shift, to: session.to + shift, time: usSessionTime(session, shift) }));
  const from = rows[0].from, to = rows[rows.length - 1].to;
  const ticks = ([[720, '낮 12시'], [1080, '저녁 6시'], [1440, '자정'], [1800, '오전 6시']] as [number, string][]).filter(([tick]) => tick >= from && tick <= to);
  return { rows, from, to, ticks };
}

/** '밤 11시 30분 ~ 다음 날 오전 6시' */
export const usSessionTime = ({ from, to }: { from: number; to: number }, shift: number): string =>
  `${spokenMinutes(from + shift)} ~ ${Math.floor((to + shift) / 1440) > Math.floor((from + shift) / 1440) ? '다음 날 ' : ''}${spokenMinutes(to + shift)}`;
