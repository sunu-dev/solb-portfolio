import { eulReul, gwaWa, iGa, ieyoYeyo } from '@/utils/koreanJosa';
import { dayOf, longDay } from '@/utils/kstDate';
import { REST, longest, type Piece } from './cake';
import type { Step } from './store';

/**
 * 새해 첫 장(/new-year)의 글. 몫에서 바로 나오는 산수와 적은 사람의 말만 있고, 투자를 어떻게 하라는 말은 하지 않는다.
 * '장'은 따로 떼어 쓰지 않는다. 주식 앱에서는 '장 마감'의 장으로도 읽힌다(2026-12-28).
 */
export const NEW_YEAR_PATH = '/new-year';
export const NEW_YEAR_TITLE = '2027 새해 첫 장';
export const NEW_YEAR_PAGE = {
  path: NEW_YEAR_PATH,
  name: '새해 첫 장',
  title: '2027 새해 계좌 점검, 첫 장 채우기',
  description: '내 계좌를 가래떡처럼 썰어 어느 종목에 얼마나 들었는지 보고, 왜 샀는지 적고, 올해 챙길 날에 동그라미를 쳐요. 로그인하지 않아도 되고 적은 글은 내 브라우저에만 남아요.',
  lead: '떡을 썰고, 산 이유를 적고, 챙길 날에 동그라미를 쳐요.',
  cake: { title: '내 계좌를 가래떡처럼 썰어요', lead: ['돈이 많이 든 종목일수록 길게 썰어요.', '눈대중이면 돼요.'] },
  reasons: { title: '왜 샀는지 적어요', lead: ['시간이 지나면 잊기 쉬우니 기억날 때 적어 두세요.'] },
  days: { title: '챙길 날에 동그라미를 쳐요', lead: ['날짜가 정해진 발표와 쉬는 날을 적어 뒀어요.', '아무 날이나 골라도 돼요.'] },
};

/** 고르기 쉬운 예시 종목(stockPicks의 EXAMPLE_PICKS)이 무엇을 하는 회사인지. 산 이유가 떠오르지 않을 때만 보인다. */
const COMPANY: Record<string, string> = {
  '005930.KS': '메모리 반도체와 스마트폰, 가전을 만드는 회사예요.',
  '000660.KS': '컴퓨터와 서버에 들어가는 메모리 반도체를 만드는 회사예요.',
  '005380.KS': '자동차를 만들어 파는 회사예요.',
  NVDA: 'AI 계산에 쓰이는 GPU와 데이터센터 제품을 만드는 회사예요.',
  TSLA: '전기차와 에너지 저장장치를 만드는 회사예요.',
  AAPL: '아이폰과 맥을 만들고 앱과 구독 서비스도 파는 회사예요.',
};
export const forgotHint = (symbol: string) => `${COMPANY[symbol] ? `${COMPANY[symbol]} ` : ''}떠오르지 않으면 지금 이 회사에서 궁금한 것을 적어도 돼요.`;

export type Move = -1 | 0 | 1;
/** 떡 아래에 나오는 두 문장. 숫자만 굵게 적으려고 나눠 둔다. */
export interface CakeAnswer { head: string; when: string; total: string; amount: string; then: string }
const oneDecimal = (value: number) => String(Math.round(value * 10) / 10);

export function cakeAnswer(pieces: readonly Piece[], move: Move): CakeAnswer | null {
  const top = longest(pieces);
  if (!top) return null;
  const stocks = pieces.filter(piece => piece.symbol !== REST), same = stocks.filter(piece => piece.pct === top.pct), rest = pieces.find(piece => piece.symbol === REST);
  const { name, pct } = top;
  const head = pieces.length === 1 ? `떡 하나가 통째로 ${name}${ieyoYeyo(name)}.`
    : same.length === pieces.length ? `조각 길이가 모두 같아요. ${pct}%씩이에요.`
    : same.length === 2 ? `가장 긴 조각은 ${name}${gwaWa(name)} ${same[1].name}, ${pct}%씩이에요.`
    : same.length > 2 ? `가장 긴 조각은 ${same.map(piece => piece.name).join(', ')}, ${pct}%씩이에요.`
    : rest && rest.pct > pct ? `한 종목으로는 ${name}${iGa(name)} 가장 길어요. ${pct}%예요.`
    : `가장 긴 조각은 ${name}, ${pct}%예요.`;
  const who = move || same.length === 1 ? `${name}${iGa(name)}` : '그 가운데 하나가', about = pieces.length > 1 ? '약 ' : '';
  return {
    head, when: `${who} 10% ${move > 0 ? '오르면' : move < 0 ? '내리면' : '움직이면'}`, total: `계좌 전체는 ${about}`,
    amount: `${oneDecimal(pct / 10)}%`, then: move > 0 ? '늘어요.' : move < 0 ? '줄어요.' : '움직여요.',
  };
}
export const knifeLabel = (left: Piece, right: Piece) => ({ label: `${left.name}${gwaWa(left.name)} ${right.name} 사이의 칼`, text: `${left.name} ${left.pct}%, ${right.name} ${right.pct}%` });
export const reasonLabel = (name: string) => `${name}${eulReul(name)} 산 이유`;

/** 하다 만 사람에게 하는 말. 종목을 담아 둔 사람은 카드를 누르기만 해도 떡이 썰리므로, 적은 것이 있다고는 말하지 않는다. */
const NEXT: Record<Step, string> = {
  cake: '이제 떡을 썰 차례예요.', reason: '이제 산 이유를 적을 차례예요.', day: '이제 챙길 날을 고를 차례예요.', stamp: '이제 도장만 찍으면 돼요.',
};
/** 홈의 시작 카드에 적는 말. holds: 계좌에 담긴 금액으로 떡을 썰어 두었는가. */
export const startLine = (step: Step | null, holds: boolean) => step ? NEXT[step]
  : holds ? '내 계좌 비율대로 떡을 썰어 뒀어요.' : '가래떡을 썰면서 계좌를 점검해 보세요.';
/** 도장을 찍은 뒤의 한 줄. 알림을 보내지 않으므로 '열면'이라고 말한다. */
export function comesBack(marks: readonly string[], today: string): string {
  const next = [...marks].sort().find(day => day > today);
  return next ? `${longDay(dayOf(next))}에 주비를 열면 다시 보여 드릴게요.` : '적은 내용은 언제든 고칠 수 있어요.';
}
/** 도장과 그림에 적는 날. '2027. 1. 1' */
export const stampDate = (day: string) => day.split('-').map(Number).join('. ');

export const NEW_YEAR_FAQS = [
  { question: '금액을 적어야 하나요?', answer: '적지 않아요. 어느 종목에 얼마나 들었는지 눈대중으로 길이만 맞추면 돼요. 주비에 보유 종목을 담아 두었다면 홈에서 열 때 떡이 계좌대로 썰려 있어요.' },
  { question: '적은 글은 어디에 저장되나요?', answer: '지금 쓰는 브라우저에만 남고, 주비 서버로 보내지 않아요. 브라우저의 기록을 지우거나 로그아웃하면 함께 지워지고, 오래 열지 않으면 브라우저가 지우기도 해요. 오래 두고 싶으면 그림으로 남기거나 로그인해서 종목 메모에 넣어 두세요.' },
  { question: '그림에는 무엇이 들어가나요?', answer: '떡과 종목 이름, 적은 이유 하나, 동그라미 친 날이 들어가요. 금액은 들어가지 않고, 종목 이름은 떡 이름으로 바꿔서 가릴 수 있어요.' },
  { question: '한 종목이 길면 안 좋은 건가요?', answer: '좋고 나쁨을 말하는 그림이 아니에요. 조각이 길수록 그 종목이 오르고 내릴 때 계좌 전체도 크게 움직인다는 뜻이에요. 45%를 차지하는 종목이 10% 움직이면 계좌 전체는 약 4.5% 움직여요.' },
  { question: '산 이유는 왜 적어 두나요?', answer: '시간이 지나면 왜 샀는지 잊기 쉬워서예요. 적어 두면 주가가 크게 움직인 날에 무슨 생각으로 샀는지 다시 볼 수 있어요.' },
];
