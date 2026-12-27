import type { SiteLink } from '@/config/siteLinks';
import { SECURITIES_TRANSACTION_TAX_2026 as TAX } from '@/config/taxRates';
import type { QnA, SourceLink } from '@/lib/publicCalendarCopy';
import { percentText } from './amounts';

/**
 * 계산기 화면(/calculators)의 글. 적은 숫자에 따라 바뀌는 문장은 average.ts와 returns.ts에 있다.
 * 세율은 src/config/taxRates.ts에서만 읽는다. 법이 바뀌면 그 값과 CALCULATORS_CHECKED를 함께 고친다.
 */
export const CALCULATORS_CHECKED = '2026-12-27';
export const CALCULATORS_CHECKED_ON = CALCULATORS_CHECKED.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1년 $2월 $3일');

export const HUB_PATH = '/calculators', AVERAGE_PATH = '/calculators/average-price', RETURN_PATH = '/calculators/return';

export interface CalculatorPage {
  path: string;
  name: string;
  /** 검색 결과에 보이는 제목 */ title: string;
  description: string;
  lead: string;
  /** 주비에게 물어보기 단추가 묻는 말 */ ask: string;
  missing: { name: string; text: string }[];
  faqs: QnA[];
  next: (SiteLink & { note: string })[];
}

const SPLIT_BUYS: QnA = { question: '여러 번 나눠 샀으면 어떻게 적나요?', answer: '증권사 앱에 나오는 평균 단가를 ‘산 가격’에, 지금 가진 수를 ‘주식 수’에 적으면 돼요.' };
const SAVED: QnA = { question: '적은 숫자가 저장되나요?', answer: '저장하거나 보내지 않아요. 계산은 지금 보고 있는 화면 안에서만 하고, 새로고침하면 처음 예시로 돌아가요.' };
const CALENDAR = { label: '올해 주식 일정', href: '/calendar', note: '발표와 쉬는 날을 한 해로 모아 보기' };
const STOP_LOSS = { label: '손절 뜻', href: '/words/stop-loss', note: '손해를 보고 파는 일과 본전의 계산' };

export const AVERAGE_PAGE: CalculatorPage = {
  path: AVERAGE_PATH,
  name: '물타기 계산기',
  title: '물타기 계산기: 더 사면 평단가는 얼마일까',
  description: '산 가격과 주식 수, 지금 가격을 적으면 더 샀을 때의 평균 산 가격(평단가)과 본전까지 남은 폭, 늘어나는 돈을 바로 보여 드려요. 한국 주식과 미국 주식 모두 계산해요.',
  lead: '더 사면 평균 산 가격이 얼마로 바뀌는지, 그때 함께 늘어나는 돈은 얼마인지 보여 드려요.',
  ask: '물타기를 하면 평단가와 손실은 어떻게 달라져요?',
  missing: [
    { name: '가격이 내린 까닭', text: '회사에 일이 있어서 내렸을 때와 시장이 함께 내렸을 때는 달라요. 새 소식과 실적을 같이 보면 차이가 보여요.' },
    { name: '한 종목에 쏠리는 정도', text: '더 사면 내 투자에서 이 종목이 차지하는 몫도 커져요.' },
    { name: '수수료와 거래세', text: '사고팔 때마다 조금씩 나가요. 수익률 계산기에서 빼 볼 수 있어요.' },
  ],
  faqs: [
    { question: '물타기를 하면 손실이 줄어드나요?', answer: '산 순간에는 줄지 않아요. 잃고 있는 돈은 그대로이고, 본전까지 올라야 하는 폭이 줄어요. 대신 가진 주식이 늘어서, 그 뒤로 가격이 움직일 때 늘거나 줄어드는 돈도 커져요.' },
    SPLIT_BUYS,
    { question: '오른 가격에 더 사도 계산할 수 있나요?', answer: '할 수 있어요. 지금 가격에 산 가격보다 높은 숫자를 적으면 평균이 얼마나 올라가는지 보여 드려요. 이렇게 사는 것을 ‘불타기’라고도 불러요.' },
    { question: '증권사 앱의 평단가와 왜 조금 달라요?', answer: '여기서는 산 가격과 주식 수만으로 계산해요. 증권사 앱은 수수료를 넣거나 반올림하는 자리가 다를 수 있어요.' },
    SAVED,
  ],
  next: [
    { label: '주식 수익률 계산기', href: RETURN_PATH, note: '지금 몇 퍼센트인지, 팔면 얼마가 남는지' },
    STOP_LOSS,
    { label: '레버리지 뜻', href: '/words/leverage', note: '오르내림을 몇 배로 키우는 상품' },
    CALENDAR,
  ],
};

export const RETURN_PAGE: CalculatorPage = {
  path: RETURN_PATH,
  name: '주식 수익률 계산기',
  title: '주식 수익률 계산기: 지금 몇 퍼센트, 본전까지 얼마',
  description: '산 가격과 주식 수, 지금 가격을 적으면 수익률과 이익, 수수료와 거래세를 뺀 뒤 남는 돈, 본전까지 남은 폭을 바로 보여 드려요. 한국 주식과 미국 주식 모두 계산해요.',
  lead: '지금 몇 퍼센트인지, 팔면 얼마가 남는지, 본전까지는 얼마인지 보여 드려요.',
  ask: '주가가 20% 내리면 왜 25%가 올라야 본전이에요?',
  missing: [
    { name: '해외 주식의 양도소득세', text: '한 해 동안의 이익을 모아 따로 신고하는 세금이라 한 종목만으로는 계산할 수 없어요.' },
    { name: '배당', text: '그동안 받은 배당금이 있다면 실제로 번 돈은 더 많아요.' },
    { name: '환율', text: '미국 주식은 달러로만 계산해요. 원으로 바꾸면 환율과 환전 수수료에 따라 달라져요.' },
  ],
  faqs: [
    { question: '이익과 수익률은 어떻게 달라요?', answer: '이익은 번 돈의 크기이고, 수익률은 넣은 돈에 비해 얼마나 벌었는지예요. 똑같이 10만원을 벌어도 100만원을 넣었다면 10%, 1,000만원을 넣었다면 1%예요.' },
    { question: '수수료는 얼마를 적어야 하나요?', answer: '증권사와 계좌마다 달라요. 처음에 적혀 있는 숫자는 예시이니, 증권사 앱의 수수료 안내에 나온 숫자로 바꾸면 돼요.' },
    { question: 'ETF를 팔 때도 거래세를 내나요?', answer: '국내 ETF는 세법에서 주식이 아니라 펀드라서 팔 때 증권거래세가 없어요. ‘팔 때 거래세’ 칸에 0을 적으면 돼요.' },
    { question: '본전은 어떤 가격이에요?', answer: '여기서는 산 가격과 같아지는 때를 본전이라고 불러요. 수수료와 거래세까지 되찾으려면 그보다 조금 더 올라야 해요.' },
    SPLIT_BUYS,
    SAVED,
  ],
  next: [
    { label: '물타기 계산기', href: AVERAGE_PATH, note: '더 사면 평균 산 가격이 얼마가 되는지' },
    STOP_LOSS,
    { label: '배당락일 뜻', href: '/words/ex-dividend', note: '배당을 받으려면 언제까지 사야 하는지' },
    CALENDAR,
  ],
};

/** 산 금액이 아니라 남은 금액을 기준으로 다시 올라야 해서, 내린 폭보다 본전까지의 폭이 크다. */
export const BREAK_EVEN = {
  title: '잃은 만큼만 오르면 본전이 아니에요',
  lead: '내린 뒤에는 남은 돈을 기준으로 다시 계산해요. 그래서 많이 내릴수록 본전까지 더 크게 올라야 해요.',
  head: ['이만큼 내리면', '본전까지 올라야 하는 폭'],
  rows: [10, 20, 30, 50, 70].map(drop => [`${drop}%`, percentText(1 / (1 - drop / 100) - 1)]),
};

const SALE_TAX = percentText(TAX.kospiWithRuralTax);
/** 계산기 칸 바로 아래에 적는 말. */
export const SALE_TAX_NOTE = `거래세는 코스피와 코스닥 모두 ${SALE_TAX} 세율이에요. ${CALCULATORS_CHECKED_ON}에 확인했어요.`;
export const SALE_TAX_COPY = [
  `코스피나 코스닥에 있는 주식을 팔면 판 금액의 ${SALE_TAX}를 세금으로 내요. 번 돈이 아니라 판 금액에 매기는 세금이라 손해를 보고 팔아도 내요. 살 때는 내지 않아요.`,
  `코스피 주식은 증권거래세 ${percentText(TAX.kospi)}에 농어촌특별세 ${percentText(TAX.kospiWithRuralTax - TAX.kospi)}를 더하고, 코스닥 주식은 증권거래세만 ${percentText(TAX.kosdaq)}예요. 증권사가 판 돈에서 떼기 때문에 따로 신고하지 않아요.`,
];
const LAW = 'https://www.law.go.kr/법령';
export const SALE_TAX_SOURCES: SourceLink[] = [
  { label: '국가법령정보센터 · 증권거래세법 시행령 제5조(탄력세율)', url: encodeURI(`${LAW}/증권거래세법시행령/제5조`) },
  { label: '국가법령정보센터 · 농어촌특별세법 제5조(과세표준과 세율)', url: encodeURI(`${LAW}/농어촌특별세법/제5조`) },
  { label: '국가법령정보센터 · 증권거래세법 제7조(과세표준)', url: encodeURI(`${LAW}/증권거래세법/제7조`) },
  { label: '한국거래소 · ETF 세금 제도', url: 'https://regulation.krx.co.kr/contents/RGL/03/03060105/RGL03060105.jsp' },
];

export const HUB_PAGE = {
  path: HUB_PATH,
  name: '주식 계산기',
  title: '주식 계산기: 물타기 평단가와 수익률',
  description: '더 사면 평단가가 얼마로 바뀌는지, 지금 수익률은 몇 퍼센트이고 팔면 얼마가 남는지 숫자만 적으면 바로 보여 드려요. 로그인하지 않아도 되고, 한국 주식과 미국 주식 모두 계산해요.',
  lead: '내 주식의 숫자를 적으면 바로 계산하고, 그 숫자가 무슨 뜻인지 그림과 쉬운 말로 풀어 드려요. 로그인하지 않아도 쓸 수 있어요.',
  ask: '주식을 살 때 평단가와 수익률은 어떻게 계산해요?',
  words: [
    { name: '평균 산 가격', text: '여러 번 나눠 샀을 때 한 주에 평균 얼마를 냈는지예요. 넣은 돈을 모두 더해 주식 수로 나눠요. 줄여서 ‘평단가’라고도 불러요.' },
    { name: '본전', text: '지금 가격이 평균 산 가격과 같아져서 벌지도 잃지도 않은 때예요.' },
    { name: '수익률', text: '넣은 돈에 비해 얼마나 벌거나 잃었는지예요. 100만원을 넣어 10만원을 벌었다면 10%예요.' },
    { name: '물타기', text: '산 주식의 가격이 내렸을 때 같은 주식을 더 사서 평균 산 가격을 낮추는 일이에요. 짠 국에 물을 더 부어 간을 맞추는 것과 비슷해요.' },
  ],
  faqs: [
    { question: '어떤 계산기를 쓰면 되나요?', answer: '더 살 때 무엇이 달라지는지 궁금하면 물타기 계산기를, 지금 얼마나 벌거나 잃고 있는지 궁금하면 수익률 계산기를 쓰면 돼요.' },
    { question: '미국 주식도 계산할 수 있나요?', answer: '할 수 있어요. 계산기 맨 위에서 미국 주식을 누르면 달러로 바뀌고, 센트까지 적을 수 있어요.' },
    SAVED,
  ],
};
