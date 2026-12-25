import { STOCK_KR } from '@/config/constants';
import { KOREAN_UNIVERSE_DEDUPED } from '@/config/koreanUniverse';
import { newsRank, type NewsMarks } from '@/lib/newsRank';

/**
 * 회사 이름으로 찾은 기사 가운데 무엇을 맨 앞에 둘지 정한다.
 * 0 = 회사에 있었던 일, 1 = 가격만 말하거나 묻기만 하는 제목, 2 = 전망·목표주가·평가·매매를 앞세운 제목.
 * 숨기지 않고 순서만 바꾼다. 2026-12-23에는 삼성전자의 첫 기사가 "28일까지 사야 받는다… 지금 주가는 적정할까"였다.
 */
const OUTLOOK = /전망|예측|시나리오|목표\s?주가|목표[가價]|적정|적중률|공정\s?가치|저평가|고평가|밸류에이션|투자\s?의견|추천|유망|불기둥|대박|(?<![순공])매수|(?<![순공])매도|사야|팔아야|살까|팔까|담아야|눈여겨|볼까|올라탈까|관심\s?가져라|(?:될|오를|내릴|회복할|적정할|이을)까|살아나나|커지나|\b(?:buy|sell|overvalued|undervalued|price target|forecast|prediction|upside)\b/i;
const ASKS_OR_FLOW = /수급포착|\[마감\s?분석\]|[?？]/;

/*
 * 가격만 말하는 제목은 문구가 끝없이 달라져서, 회사 이름·숫자·가격 표현을 모두 뺀 뒤 남는 말이 있는지로 가린다.
 * 2026-12-24 종목 80개의 첫 기사 중 30개가 "18만 2800원 기록하며 1.11% 상승세" 같은 제목이었다.
 * "3,100억 전량 매각…주가 0.99% 상승"은 매각이 남으므로 있었던 일이다.
 */
const PARTICLE = '(?:에서도|에서는|에서|서|으로|까지|부터|보다|에는|에도|은|는|이|가|을|를|의|에|로|도|만|과|와)?';
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAMES = new RegExp(`(?<![가-힣A-Za-z])(?:${[...new Set([...Object.values(STOCK_KR), ...KOREAN_UNIVERSE_DEDUPED.map(item => item.krName), '알파벳', '하이닉스', '삼전닉스'])]
  .sort((a, b) => b.length - a.length).map(escape).join('|')})(?:그룹주|그룹)?${PARTICLE}(?![가-힣A-Za-z])`, 'g');
const TAGS = /\[[^\]]*\]|\([^)]*\)|(?:뚜렷한|특별한|별다른)\s(?:개별\s)?(?:공시|악재|호재|재료|이유|소식)\s?없이/g;
const NUMBERS = /[+\-−$]*\d[\d,.]*\s?(?:거래일|개월|주|일|시|분|만|천|억|p|포인트|원|달러|%|％)?\s?(?:\d[\d,.]*\s?)?(?:천\s?)?(?:원|달러|%)?(?:대|선)?/g;
const PRICE_WORDS = ['주가', '주식', '종가', '고가', '저가', '시가', '시초가', '장중', '장초반', '장', '초반', '후반', '정규장', '장전', '장마감', '개장', '개장전', '시간', '외', '거래일', '거래', '전일', '전날', '전', '당일', '오늘', '어제', '이날',
  '하루', '이틀', '사흘', '나흘', '째', '연속', '연일', '[월화수목금토일]요일', '미국', '뉴욕', '국내', '증시', '지수', '코스피', '코스닥', '나스닥', '다우', '대비', '마감', '강보합세', '약보합세', '보합세', '강보합', '약보합', '보합권', '보합', '혼조', '등락', '상승폭', '하락폭', '상승세', '하락세', '상승', '하락', '오름세', '내림세',
  '강세', '약세', '급등', '급락', '폭등', '폭락', '반등', '반락', '횡보세', '횡보', '랠리', '회복', '후퇴', '하회', '상회', '조정', '돌파', '안착', '유지', '기록', '경신', '최고치', '최저치', '신고가', '신저가', '저항선', '지지선', '가격대', '기술적', '신호', '분석', '주간', '모멘텀', '추세', '흐름',
  '소폭', '대폭', '크게', '강하게', '주요', '인근', '부근', '아래', '위', '수준', '안팎', '넘게', '이상', '웃돈', '숨', '고르기', '주춤', '약', '동반', '나란히', '일제히', '주도', '축소', '확대', '엇갈린', '크리스마스', '성탄절', '연말', '앞두고', '앞둔'].sort((a, b) => b.length - a.length).join('|');
const PRICE_VERBS = '하며|하면서|한|했다|했으며|해|하는|된|중|속|후|끝에|가운데|오른|오르며|오르고|올라|올랐다|내린|내리며|내려|내렸다|밀린|밀려|뛰며|뛴|뛰고|뛰었다|찍고|마쳐|마쳤다|보이며|보여|이어가며|이어지며|나타내|치솟아|치솟은|향해';
// 한 낱말에 붙는 표현은 6개까지만 본다. 제한이 없으면 '장초반'(장+초반)이 되풀이된 긴 제목에서 끝나지 않는다.
const PRICE_ONLY_WORD = new RegExp(`^(?:${PRICE_WORDS}){0,6}(?:${PRICE_VERBS})?${PARTICLE}$`);
const COMPANY_TAIL = /^(?:테크놀로지|플랫폼스|홀세일|월트|홀딩스|오토모티브|그룹|체이스|컴퍼니)$/;

/** 회사 이름과 가격 표현을 빼면 아무 말도 남지 않는 제목인가. company: 어느 회사 기사인지 알 때 그 이름들('일라이 릴리'처럼 두 낱말인 미국 회사 이름은 NAMES에 없다). */
export function saysOnlyPrice(title: string, company?: RegExp): boolean {
  const untagged = title.replace(TAGS, ' ').trim();
  const named = (company ? untagged.replace(company, ' ') : untagged).replace(NAMES, ' ');
  // 어느 회사인지 모르고 목록에도 없으면 맨 앞 말을 회사 이름으로 본다. 낱말로만 된 영어 제목은 이렇게 하면 통째로 이름이 된다.
  const rest = company || named !== untagged ? named : untagged.replace(/^(?:[A-Za-z][A-Za-z&.'-]*\s?)+|^\S+/, ' ');
  return rest.replace(NUMBERS, ' ').split(/[^가-힣A-Za-z]+/).every(word => PRICE_ONLY_WORD.test(word) || COMPANY_TAIL.test(word));
}

export function headlineTier(title: string, company?: RegExp): 0 | 1 | 2 {
  if (OUTLOOK.test(title)) return 2;
  return ASKS_OR_FLOW.test(title) || saysOnlyPrice(title, company) ? 1 : 0;
}

/** 이 회사 기사, 다른 회사가 주인공인 기사, 틀에 맞춘 분석 글·시세 쪽 차례(newsRank). 그 안에서는 한글 제목 먼저, 그 안에서 있었던 일 먼저. 같은 묶음 안에서는 받은 순서를 지킨다. */
export function orderHeadlines<T extends { title: string } & NewsMarks>(items: readonly T[]): T[] {
  const weight = (item: T) => newsRank(item) * 6 + (/[가-힣]/.test(item.title) ? 0 : 3) + headlineTier(item.title);
  return items.map((item, index) => ({ item, index, weight: weight(item) }))
    .sort((a, b) => a.weight - b.weight || a.index - b.index).map(({ item }) => item);
}
