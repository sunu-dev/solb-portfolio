import { spokenMinutes } from '@/utils/kstDate';
import { krSessionMinutes } from './marketHolidays';

/**
 * 한국 증시의 하루 시간표. 분 단위(한국 시간).
 * - 한국거래소: 매매거래시간·애프터마켓 안내(KRX_HOURS_URL, KRX_AFTER_URL)를 2026-12-27에 확인.
 *   2026-09-14부터 시간외 단일가(16~18시)가 없어지고 애프터마켓(16~20시)이 생겼다. 한국거래소 프리마켓은 아직 없다.
 * - 넥스트레이드: 신한투자증권 이용 안내(NXT_GUIDE_URL)와 2026-12-17 연말 운영 안내 보도로 확인. 누리집은 자동 접속을 막아 직접 보지 못했다.
 */
export const KRX_HOURS_URL = 'https://regulation.krx.co.kr/contents/RGL/03/03010100/RGL03010100T1.jsp';
export const KRX_AFTER_URL = 'https://regulation.krx.co.kr/contents/RGL/03/03010301/RGL03010301.jsp';
export const NXT_GUIDE_URL = 'https://open.shinhansec.com/mobilealpha/html/CS/NXTPolicyGuide_v2.html';

export interface TradingSession { label: string; from: number; to: number; note: string; main?: boolean }

export const KRX_SESSIONS: TradingSession[] = [
  { label: '장 시작 전 시간외 종가', from: 510, to: 520, note: '전날 종가 한 가격으로만 거래해요.' },
  { label: '정규장', from: 540, to: 930, note: '하루 거래의 중심이에요. 뉴스에 나오는 종가도 이때 정해져요.', main: true },
  { label: '장 마감 뒤 시간외 종가', from: 940, to: 960, note: '그날 종가 한 가격으로만 거래해요.' },
  { label: '애프터마켓', from: 960, to: 1200, note: '정규장처럼 가격이 맞으면 바로 거래돼요. ETF와 ETN은 빠져요.' },
];
export const NXT_SESSIONS: TradingSession[] = [
  { label: '프리마켓', from: 480, to: 530, note: '한국거래소보다 먼저 열려요.' },
  { label: '메인마켓', from: 540, to: 920, note: '정규장과 함께 열려요. 시작은 30초 늦고, 10분 먼저 닫아요.', main: true },
  { label: '애프터마켓', from: 940, to: 1200, note: '오후 3시 30분부터 주문을 모아 첫 가격을 정해요.' },
];

/** '오전 9시 ~ 오후 3시 30분' */
export const krSessionTime = ({ from, to }: Pick<TradingSession, 'from' | 'to'>): string => `${spokenMinutes(from)} ~ ${spokenMinutes(to)}`;

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** 상단 '한국 주식시장' 창에 보이는 시간표(한국거래소). 새해 첫 거래일처럼 늦게 여는 날은 그날 시각을 쓴다. */
export function krxPopoverRows(date: string): { label: string; time: string; note: string }[] {
  const { open, close } = krSessionMinutes(date);
  return [
    { label: '동시호가', time: `${hhmm(open - 30)} – ${hhmm(open)}`, note: '매수·매도 주문 접수' },
    { label: '정규장', time: `${hhmm(open)} – ${hhmm(close)}`, note: '종가 동시호가 포함 · KRX 기준' },
    { label: '종가단일가', time: `${hhmm(close - 10)} – ${hhmm(close)}`, note: '종가 결정' },
    { label: '시간외 종가', time: `${hhmm(close + 10)} – ${hhmm(close + 30)}`, note: '당일 종가로 거래' },
    { label: '애프터마켓', time: `${hhmm(close + 30)} – 20:00`, note: '실시간 거래 · ETF·ETN 제외' },
  ];
}
