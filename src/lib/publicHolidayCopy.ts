import type { KrClosurePage } from './publicClosures';
import type { QnA, SourceLink } from './publicCalendarCopy';

/** 휴장일·거래시간 화면의 글. 사실은 2026-12-27에 거래소와 증권사 안내로 확인했다. */
export const KR_HOLIDAY_SOURCES: SourceLink[] = [
  { label: '한국거래소 · 휴장일 목록', url: 'https://open.krx.co.kr/contents/MKD/01/0110/01100305/MKD01100305.jsp' },
  { label: '한국거래소 · 휴장일 규칙과 매매거래시간', url: 'https://regulation.krx.co.kr/contents/RGL/03/03010100/RGL03010100T1.jsp' },
];
export const US_HOLIDAY_SOURCES: SourceLink[] = [
  { label: '뉴욕증권거래소 · 휴장일과 거래시간', url: 'https://www.nyse.com/trade/hours-calendars' },
];

export function krHolidayQuestions({ opening, dividend, year }: KrClosurePage): QnA[] {
  return [
    { question: '대체공휴일에도 주식시장이 쉬나요?', answer: '네. 달력에 대체공휴일로 정해진 평일에는 한국거래소도 쉬어요. 위 표에 모두 들어 있어요.' },
    { question: '12월 31일에도 쉬나요?', answer: `네. 한국거래소는 공휴일이 아니어도 12월 31일에 쉬어요. 그날이 토요일이나 공휴일이면 바로 앞 거래일에 쉬어요. ${year - 1}년의 마지막 거래일은 ${opening.last}이에요.` },
    { question: '연말 배당을 받으려면 언제까지 가지고 있어야 하나요?', answer: `배당 받을 사람을 12월 말에 정하는 회사라면, ${dividend.year}년은 ${dividend.buyBy}까지 산 사람이 받아요. 산 주식이 내 이름으로 옮겨지는 데 두 거래일이 걸리기 때문이에요. 다음 거래일인 ${dividend.exDate}은 그해 배당을 받을 권리가 사라지는 배당락일이에요. 기준일을 이듬해로 옮긴 회사도 많아서, 회사 공시에서 배당 기준일을 먼저 확인해요.` },
    { question: '수능 보는 날에도 쉬나요?', answer: '쉬지는 않지만 여닫는 시각이 늦어져요. 2026년 수능일(11월 19일)에는 정규장이 오전 10시에 열고 오후 4시 30분에 닫았어요. 다음 수능일 시각은 거래소가 알리면 이 화면에 채울게요.' },
    { question: '임시공휴일이 생기면 증시도 쉬나요?', answer: '정부가 임시공휴일로 정하면 거래소도 쉬어요. 새로 정해지면 이 표에도 더할게요.' },
    { question: '쉬는 날에 주문을 넣으면 어떻게 되나요?', answer: '쉬는 날에는 거래가 되지 않아요. 다음 거래일에 넣을 주문을 미리 받아 두는 증권사도 있으니, 쓰는 앱의 예약 주문 안내를 확인해 보세요.' },
  ];
}

export const US_HOLIDAY_MEANING: Record<string, string> = {
  신정: '새해 첫날이에요.',
  '마틴 루서 킹 기념일': '흑인 인권 운동을 이끈 마틴 루서 킹 목사를 기려요. 1월 셋째 월요일이에요.',
  '대통령의 날': '초대 대통령 조지 워싱턴의 생일을 기려요. 2월 셋째 월요일이에요.',
  성금요일: '부활절 바로 앞 금요일이에요. 나라 전체가 쉬는 날은 아니지만 주식시장은 쉬어요.',
  '메모리얼 데이': '나라를 지키다 숨진 군인을 기려요. 5월 마지막 월요일이에요.',
  준틴스: '1865년 6월 19일 텍사스에 노예 해방 소식이 전해진 날을 기려요.',
  독립기념일: '1776년 7월 4일 독립 선언을 기념해요.',
  노동절: '일하는 사람을 기리는 날이에요. 미국은 9월 첫째 월요일에 쉬어요.',
  추수감사절: '가족이 모여 한 해에 감사하는 명절이에요. 11월 넷째 목요일이에요.',
  크리스마스: '12월 25일이에요.',
};
export const US_HOLIDAY_QUESTIONS: QnA[] = [
  { question: '미국이 쉬는 날에는 주간거래도 안 되나요?', answer: '정규장이 쉬는 날에는 프리마켓과 애프터마켓도 쉬어요. 한국 낮에 하는 주간거래는 시장과 증권사마다 여닫는 날이 달라서, 쓰는 증권사의 안내를 확인해야 해요.' },
  { question: '휴일이 주말이면 언제 쉬나요?', answer: '토요일이면 보통 하루 앞 금요일에, 일요일이면 다음 날 월요일에 쉬어요. 새해 첫날이 토요일일 때는 앞 금요일에 쉬지 않아요.' },
  { question: '한국이 쉬는 날에도 미국 주식을 살 수 있나요?', answer: '네. 한국 공휴일이어도 미국 증시가 열리면 거래할 수 있어요. 두 나라의 쉬는 날은 따로 정해져요.' },
  { question: '일찍 닫는 날에는 몇 시까지 거래하나요?', answer: '미국 동부 시간 오후 1시에 정규장이 끝나요. 한국 시간으로는 겨울에 새벽 3시, 서머타임 기간에는 새벽 2시예요.' },
];

export const KR_HOURS_QUESTIONS: QnA[] = [
  { question: '저녁 8시까지 모든 종목을 거래할 수 있나요?', answer: '아니요. ETF와 ETN은 한국거래소 애프터마켓에서 거래할 수 없어요. 관리종목이나 투자경고 종목, 그날 정규장에서 한 번도 거래되지 않은 종목도 빠져요. 넥스트레이드는 따로 정해 둔 종목만 거래할 수 있어요.' },
  { question: '정규장에서 거래되지 않은 주문은 애프터마켓으로 넘어가나요?', answer: '한국거래소에 넣은 주문은 넘어가지 않아요. 애프터마켓에서 거래하려면 새로 주문해야 하고, 시장가 주문은 쓸 수 없어요. 넥스트레이드로 간 주문은 취소하지 않으면 저녁 8시까지 남아 있어요.' },
  { question: '종가는 언제 가격인가요?', answer: '정규장이 끝나는 오후 3시 30분에 정해진 가격이에요. 애프터마켓에서 가격이 움직여도 그날 종가는 그대로예요.' },
  { question: '시간외 단일가는 없어졌나요?', answer: '네. 오후 4시부터 6시까지 10분마다 한 번씩 거래하던 시간외 단일가는 2026년 9월 14일에 없어졌어요. 그 자리에 저녁 8시까지 바로 거래되는 애프터마켓이 생겼어요.' },
  { question: '아침 8시에도 거래할 수 있나요?', answer: '넥스트레이드 프리마켓에서 오전 8시부터 8시 50분까지 거래할 수 있어요. 2027년 1월 18일부터는 프리마켓이 열린 직후 주문을 잠시 모아 한 가격으로 첫 거래를 해요. 한국거래소는 아직 프리마켓을 열지 않았어요. 시작하는 날이 정해지면 이 화면에 더할게요.' },
  { question: '주문은 몇 시부터 받나요?', answer: '정규장 주문은 오전 8시 30분부터 받아요. 오전 9시까지 모인 주문으로 그날의 첫 가격인 시가를 정해요.' },
];
export const KR_HOURS_SOURCES: SourceLink[] = [
  { label: '한국거래소 · 매매거래시간', url: 'https://regulation.krx.co.kr/contents/RGL/03/03010100/RGL03010100T1.jsp' },
  { label: '한국거래소 · 시간외 종가와 애프터마켓', url: 'https://regulation.krx.co.kr/contents/RGL/03/03010301/RGL03010301.jsp' },
  { label: '신한투자증권 · 넥스트레이드 이용 안내', url: 'https://open.shinhansec.com/mobilealpha/html/CS/NXTPolicyGuide_v2.html' },
  { label: '신한투자증권 · 저녁까지 남는 주문과 없어지는 주문', url: 'https://open.shinhansec.com/mobilealpha/html/CS/NXTPolicyGuide.html' },
  { label: 'SBS Biz · 넥스트레이드 프리마켓의 첫 가격', url: 'https://biz.sbs.co.kr/amp/article/20000341161' },
  { label: '키움증권 · 애프터마켓 주문 안내', url: 'https://www.kiwoom.com/e/home/event/VEvent20260093View?dummyVal=0' },
];

export const US_HOURS_QUESTIONS: QnA[] = [
  { question: '서머타임은 왜 있나요?', answer: '해가 긴 계절에 시계를 한 시간 앞당겨 낮을 더 길게 쓰는 제도예요. 한국은 쓰지 않아서, 미국 시계가 바뀌면 한국에서 보는 거래시간도 한 시간 달라져요.' },
  { question: '주간거래는 어느 증권사에서나 같나요?', answer: '아니요. 여는 시각과 닫는 시각, 받을 수 있는 주문이 증권사마다 달라요. 거래하는 사람이 적어 원하는 가격에 바로 거래되지 않을 수도 있어요.' },
  { question: '미국 회사의 실적은 언제 나오나요?', answer: '정규장이 열리기 전이나 닫힌 뒤에 내는 회사가 많아요. 그래서 한국 시간으로는 저녁이나 새벽에 나오고, 정규장이 열리기 전에 가격이 먼저 움직이기도 해요.' },
  { question: '일찍 닫는 날도 있나요?', answer: '추수감사절 다음 날처럼 정규장이 미국 동부 시간 오후 1시에 끝나는 날이 있어요. 한국 시간으로는 새벽 3시예요. 정확한 날짜는 미국 주식 휴장일 화면에 있어요.' },
];
export const US_HOURS_SOURCES: SourceLink[] = [
  { label: '뉴욕증권거래소 · 거래시간과 휴장일', url: 'https://www.nyse.com/trade/hours-calendars' },
  { label: '나스닥 · 하루 23시간 거래 안내', url: 'https://www.nasdaq.com/23-5-trading' },
];
