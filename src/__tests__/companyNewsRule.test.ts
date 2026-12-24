import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { companyName, companyNewsRule, listedMentions } from '@/lib/companyNewsRule';

// 제목은 대부분 2026-12-24 뉴스 검색 결과에 실제로 있던 것이다.
const matching = (symbol: string, titles: string[]) => titles.filter(companyNewsRule(symbol).matches);
const aboutOther = (symbol: string, title: string) => { const rule = companyNewsRule(symbol); return rule.matches(title) && rule.aboutOther(title); };

describe('이 회사 기사인가', () => {
  it.each([
    ['LG', '003550.KS', '유안타증권, LG 목표가 12만6천원으로 상향', ['LG전자, 히트펌프 유럽 생산라인 신설', 'LG화학 주가, 지지선 부근에서 횡보', 'LG CNS, AI 사업 확대', 'LG U+, AI 비서 ‘피클’에 클라우드·GPU 공급', 'LG 트윈스 스프링캠프 출발', 'LG·삼성전자, CES서 AI 가전 공개']],
    ['SK', '034730.KS', "SK그룹 지배구조 불확실성 덜었다", ['SK하이닉스 공매도 감소', 'SK 하이닉스 신고가', 'SK스퀘어 자사주 소각', 'SK hynix shares jump']],
    ['KT', '030200.KS', 'KT, AI 경쟁자도 고객으로 동맹 전환', ['KT&G, 출소자 사회 복귀 돕는다', '좌완 박성웅 KT 위즈행', 'KT스카이라이프 배당', '배우 케이티 홈즈 내한']],
    ['LS', '006260.KS', 'LS, 자사주 소각 결정', ['LS ELECTRIC 수주', 'LS일렉트릭, 블룸에너지 타고 질주', 'LS증권 보고서']],
    ['CJ', '001040.KS', 'CJ, 배당 확대', ['CJ ENM 티빙 합병', 'CJ제일제당 만두', 'CJ CGV 유상증자']],
    ['GS', '078930.KS', 'S-Oil·GS 장중 상승 탄력', ['에이아이웍스, GS인증 1등급 계기로 공급 확대', 'GS건설 수주']],
    ['한화', '000880.KS', '한화, 133억원 규모 자기주식 처분 결정', ['한화證 “연준 1월 마지막 금리 인상”', '한화오션 압수수색', 'KB·한화·삼성·유진투자증권, 토큰증권 사업 맞손']],
  ])('%s 카드에는 이름이 겹치는 다른 회사 기사가 나오지 않는다', (_name, symbol, own, others) => {
    expect(matching(symbol, [own, ...others])).toEqual([own]);
  });

  it.each([
    ['030200.KS', 'KT 주가', 'KT·LG유플러스, 피클 막았다'],
    ['033780.KS', 'KT&G 주가', 'KT&G, 출소자 사회 복귀 돕는다'],
    ['015760.KS', '한국전력 주가', '한전기술·한국전력·한전KPS 점프'],
    ['326030.KS', 'SK바이오팜 주가', "SK바이오팜, 방사성의약품 임상 첫 환자 투여"],
    ['010120.KS', 'LS ELECTRIC 주가', 'LS일렉트릭 누적 수주 5억弗 돌파'],
    ['035420.KS', '네이버 주가', '네이버 AI 비서, 출시 일주일 만에 1위'],
    ['055550.KS', '신한금융 주가', '신한금융, 조직 재정비'],
    // 끝말을 함께 쓴 나열이어도 가리키는 회사가 이 회사면 그대로 둔다(메리츠금융·한국금융지주 → 메리츠금융지주).
    ['138040.KS', '메리츠금융지주 주가', '가상자산 약세에 거래소·블록체인주 촉각…메리츠금융·한국금융지주 관심을'],
  ])('등록 이름과 다른 회사는 언론이 쓰는 이름으로 찾는다: %s', (symbol, query, title) => {
    expect(companyNewsRule(symbol).queries[0]).toBe(query);
    expect(matching(symbol, [title])).toEqual([title]);
  });

  it('화면에도 같은 이름을 쓴다', () => {
    expect(['030200.KS', '015760.KS', '035420.KS', '005930.KS', 'AAPL'].map(companyName)).toEqual(['KT', '한국전력', 'NAVER', '삼성전자', '애플']);
  });

  it('띄어 쓴 이름도 같은 회사로 본다', () => {
    expect(matching('BRK.B', ['버크셔 해서웨이, 델타 항공 지분 10% 돌파'])).toHaveLength(1);
    expect(matching('LLY', ['일라이 릴리, 목표주가 상향'])).toHaveLength(1);
    expect(matching('GOOG', ['씨티즌스, 알파벳 클래스A 목표주가 515달러로 상향'])).toHaveLength(1);
  });

  it.each([
    ['대상', '001680.KS', ["대상, 김치 수출 확대", 'DB증권 “대상, 원가 부담 완화”', '대상 주가 3% 상승'], ['플래티어, 임직원 대상 자기주식 3만3500주 처분 완료', '내년 1월 환자 대상 임상 신청', "F&F, 목표 달성해도 '주가 누르기' 대상"]],
    ['신흥', '004080.KS', ['신흥, 주식소각에 따른 변경상장 실시', '신흥 최대주주 보유주식 감소'], ['AI 미래 이끄는 5대 신흥 주식', '“신흥 부촌은 여기” 한소희도 투자']],
    ['미래산업', '025560.KS', ['미래산업, 임시주총서 감사 선임'], ['밀양시 투자 유치…미래산업 기업 13곳 확보', "'50조 민생'·미래산업 투트랙 가동"]],
    ['NEW', '160550.KQ', ['김우택(회장), NEW 보통주 37만9101주 ↑'], ['New Era Energy & Digital 주가 급등', 'Its CEO Hits a New High']],
    ['레이', '228670.KQ', ['메가젠, 레이 지분 9.09%로 확대'], ['[WHO뉴스] 레이 달리오 역설', '[업비트] 레이(REI) 거래지원 종료 안내']],
  ])('흔한 낱말인 이름은 회사로 쓰였을 때만 인정한다: %s', (_name, symbol, own, words) => {
    expect(matching(symbol, [...own, ...words])).toEqual(own);
  });

  it.each([
    ['CSCO', '시스코, AI 인프라 수주 증가', '216억 달러 규모의 인수 이후, 시스코(SYY) 주가가 합리적인 수준'],
    ['250060.KQ', '모비스 주가 오후장 상한가 도달', '현대차그룹, 모비스·트랜시스 수장 교체'],
    ['079370.KQ', '제우스, 반도체 세정장비 수주', "컴투스 '제우스: 오만의 신', AI 활용 공모전 개최"],
    ['035420.KS', '네이버, 새 서비스 공개', 'IBK투자증권, 글로벌텍스프리 ‘매수’ 신규 제시 : 네이버 블로그'],
  ])('이름이 같은 다른 회사·상품은 뺀다: %s', (symbol, own, other) => {
    expect(matching(symbol, [own, other])).toEqual([own]);
  });
});

describe('다른 회사가 주인공인가', () => {
  it.each([
    ['005930.KS', '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대'],
    ['005930.KS', '계룡건설, 첫 삼성전자 수주 3958억…주가 10%대 급등'],
    ['005930.KS', '접는 폰 기대감이 깨운 FPCB·소재주…삼성전자·삼성전기 뒤에 숨은 탄력주'],
    ['AAPL', '애플·삼성에 부품 팔더니…로봇 타고 주가 19% 껑충 뛴 회사'],
    ['000100.KS', '한미약품, 유한양행 제치고 시총 ‘톱’…10대 제약사 4.8조 증발'],
    ['000150.KS', 'SK하이닉스, 두산 품 가는 SK실트론서 웨이퍼 구매 36% 확대'],
    ['316140.KS', '동양우 5280원, 발행사 동양 우리금융지주 주식 329만주 취득'],
    ['BE', 'LS일렉트릭, 블룸에너지 타고 질주 ... 누적 수주 5억弗 돌파'],
    ['005940.KS', 'NH투자증권 "현대모비스, 분기 영업익 1조 시대 개막"'],
    ['006800.KS', "[리포트 브리핑]CJ대한통운, '성장과 주주환원' 목표가 120,000원 - 미래에셋증권"],
    ['WFC', '웰스파고, Viper Energy 투자의견 ‘비중확대’ 유지…목표주가 61달러→51달러 하향'],
    ['BAC', '뱅크오브아메리카가 선정한 2027년 생명과학 도구·진단주 6선'],
    // 이 회사가 앞에 나와도 까닭이나 상대로만 나온 제목
    ['003550.KS', "삼성·LG 양산 승부수 꺼내자 사피엔반도체 호가창 '기지개'…마이크로 LED '수율 장벽' 넘나"],
    ['032830.KS', '[2026 행동주의 분석] 삼성생명 지분 팔라는 요구에…이마트의 영구채 해법'],
    ['030200.KS', '“AIDC는 KT에 밀리고 배당은 꼴찌…SK텔레콤 목표가 11만원, 앤트로픽 5.3조에 달렸다”'],
    ['UBER', '우버와 로봇택시 계약을 체결한 후 리비안 주식을 주목해야 하는 이유'],
  ])('%s: %s', (symbol, title) => expect(aboutOther(symbol, title)).toBe(true));

  it.each([
    // 함께 나열한 제목
    ['000660.KS', "[특징주] 삼성전자·SK하이닉스, 美 반도체주 반등에 '강세'"],
    ['000660.KS', '코스피 5200선 회복…삼성전자 웃고 SK하이닉스 울었다'],
    ['005930.KS', '삼성전자와 SK하이닉스, 나란히 신고가'],
    ['000660.KS', '삼성전자와 SK하이닉스, 나란히 신고가'],
    ['042700.KS', '미국 기술주 다시 날았다…SK하이닉스·한미반도체에 볕 드나'],
    ['012330.KS', '현대모비스 매수청구 차익에 배당소득세…SKIET도 내년부터'],
    ['402340.KS', 'SK스퀘어 70만원 밑으로…하이닉스 배당 활용해 4조3000억원 이상 환원 계획'],
    ['000660.KS', 'SK하이닉스 13조 투자…한미반도체 수혜 기대'],
    ['AAPL', '[개장전특징주]엔비디아, 브로드컴, 애플'],
    // 증권사 의견의 주인공은 평가받는 회사다
    ['012330.KS', 'NH투자증권 "현대모비스, 분기 영업익 1조 시대 개막"'],
    ['006400.KS', 'DB증권, 삼성SDI 목표주가 84만→70만원'],
    ['NVDA', '골드만삭스, 엔비디아 목표주가 상향'],
    // 해외 소식·까닭·견줄 상대로 나온 회사
    ['181710.KS', "엔비디아 'GPU 직접 소유' 선언…NHN 수혜 기대"],
    ['377300.KS', '코인베이스, 카카오페이와 원화 스테이블코인 사업 협력'],
    ['139480.KS', '[2026 행동주의 분석] 삼성생명 지분 팔라는 요구에…이마트의 영구채 해법'],
    ['017670.KS', 'AIDC는 KT에 밀리고 배당은 꼴찌…SK텔레콤, 앤트로픽에 달렸다'],
    // 합병은 두 회사 모두의 일, 우선주는 같은 회사
    ['096770.KS', 'SKIET, 주총서 SK이노베이션과의 합병안 가결'],
    ['361610.KS', 'SK이노베이션, SKIET 흡수합병 승인…내년 2월 통합 출범'],
    ['001520.KS', '동양우 5280원, 발행사 동양 우리금융지주 주식 329만주 취득'],
    // 그룹 이름이 먼저 나와도 계열사 자신의 기사
    ['247540.KQ', "에코프로 'BBB+' 강등의 나비효과…에코프로비엠 돈 마련도, 주가도 '가시밭길'"],
    ['066570.KS', '“회장님 신년사에 주가도 올랐네요”...LG전자가 과감히 손잡자고 한 기업은'],
  ])('%s 자신의 기사로 둔다: %s', (symbol, title) => {
    expect(companyNewsRule(symbol).matches(title)).toBe(true);
    expect(aboutOther(symbol, title)).toBe(false);
  });

  it('숨기지 않고 맨 뒤로 보내며 표시를 남긴다', () => {
    const other = '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대';
    const list = [other, '삼성전자서비스 채용', '삼성전자, 평택 공장 착공', '삼성전자 공매도 감소'].map(title => ({ title }));
    expect(companyNewsRule('005930.KS').select(list)).toEqual([{ title: '삼성전자, 평택 공장 착공' }, { title: '삼성전자 공매도 감소' }, { title: other, aboutOther: true }]);
  });
});

describe('제목 속 상장사 찾기', () => {
  it('같은 자리에서는 가장 긴 이름을 고르고, 숫자와 붙은 낱말은 회사로 보지 않는다', () => {
    const names = (title: string) => listedMentions(title).map(item => title.slice(item.start, item.end));
    expect(names('LS ELECTRIC·SK 하이닉스, 신고가')).toEqual(['LS ELECTRIC', 'SK 하이닉스']);
    expect(names('OPEC, 하루 100만 배럴 증산…S-Oil 하락')).toEqual(['S-Oil']);
  });

  it('비정상적으로 긴 제목에서도 멈추지 않는다', () => {
    const started = performance.now();
    for (const piece of ['삼성전자, ', '한국 ', '에 속 ', '"', '… ', '[특징주] ']) companyNewsRule('005930.KS').select([{ title: piece.repeat(20000) + '삼성전자' }]);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('화면 코드가 쓰는 이름 규칙은 종목 목록 전체를 끌어오지 않는다', () => {
    expect(readFileSync('src/lib/companyNewsIdentity.ts', 'utf8')).not.toMatch(/stock-catalog|companyNewsRule|storedIndustry/);
  });
});
