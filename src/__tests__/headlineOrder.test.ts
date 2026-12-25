import { describe, expect, it } from 'vitest';
import { headlineTier, orderHeadlines, saysOnlyPrice } from '@/lib/headlineOrder';

const titles = (list: string[]) => orderHeadlines(list.map(title => ({ title }))).map(item => item.title);

describe('첫 기사 고르기', () => {
  // 2026-12-23 삼성전자 검색 결과의 실제 앞부분
  it('전망·목표주가·사라는 제목보다 있었던 일을 먼저 둔다', () => {
    const buy = '28일까지 사야 받는다…삼성전자 결산배당 ’주당 6270원’ 전망, 지금 주가는 적정할까';
    const target = '삼성전자 주가 전망 2026: 증권가 목표주가 23만 ~ 60만 원';
    const fact = '삼성전자·SK하이닉스 공매도 감소';
    expect(titles([buy, target, fact])).toEqual([fact, buy, target]);
  });

  it('숨기지 않고 순서만 바꾸며, 같은 묶음에서는 받은 순서를 지킨다', () => {
    const list = ['애플 목표주가 400달러', '애플, 보안 취약점 경고', '애플 주가 전망', '애플, 새 공장 착공'];
    expect(titles(list)).toEqual(['애플, 보안 취약점 경고', '애플, 새 공장 착공', '애플 목표주가 400달러', '애플 주가 전망']);
    expect(titles(list)).toHaveLength(list.length);
  });

  it('다른 회사가 주인공인 기사는 있었던 일이라도 맨 뒤에 둔다 (2026-12-24 삼성전자·비에이치)', () => {
    const other = { title: '비에이치 주가 22% 급등…삼성전자·북미 로봇 고객사 확대 기대', aboutOther: true as const };
    const price = { title: '삼성전자 주가 1.06% 상승' }, english = { title: 'Samsung Electronics opens a new plant' }, own = { title: '삼성전자, 평택 공장 착공' };
    expect(orderHeadlines([other, price, english, own])).toEqual([own, price, english, other]);
  });

  it('틀에 맞춘 분석 글과 시세 쪽은 한글 제목이어도 다른 회사 기사보다 뒤에 둔다', () => {
    const chart = { title: '마이크론 주식 움직였습니다: 변동을 뒷받침하는 사실', templated: true as const }, both = { title: '삼성전자 반등에 마이크론도 지지선 확인', templated: true as const, aboutOther: true as const };
    const other = { title: 'Samsung slides, Micron customers wait', aboutOther: true as const }, outlook = { title: 'Micron price target raised' };
    expect(orderHeadlines([chart, both, other, outlook])).toEqual([outlook, other, chart, both]);
  });

  it('한글 제목은 전망 기사라도 영문 제목보다 먼저 보인다', () => {
    expect(titles(['Apple opens a new plant', '애플 주가 전망'])).toEqual(['애플 주가 전망', 'Apple opens a new plant']);
  });

  it('목표주가를 한자로 줄여 써도 뒤에 둔다', () => {
    expect(headlineTier('[분석] 순현금 1.2조 품은 LG…"목표價 12만6000원"')).toBe(2);
  });

  it('언제 팔지를 다루는 제목도 뒤에 두고, 투자자들이 판 결과는 있었던 일로 본다', () => {
    expect(headlineTier('삼성전자 주식 팔고 배당금도 받고 싶은데…언제 팔아야 받을 수 있을까')).toBe(2);
    expect(headlineTier("코스피 5200선 반납…외국인은 13일째 '팔자'")).toBe(0);
  });

  it('순매수·순매도·공매도는 있었던 일로 본다', () => {
    for (const title of ['외국인, 삼성전자 3일째 순매수', '기관 순매도 1위는 현대차', 'SK하이닉스 공매도 잔고 감소']) expect(headlineTier(title)).toBe(0);
    expect(headlineTier('지금이 매수 기회')).toBe(2);
  });

  it('가격만 적거나 묻기만 하는 제목은 가운데에 둔다', () => {
    expect(headlineTier('테슬라, 왜 이러나?')).toBe(1);
    expect(headlineTier('삼성전자 주가 1.06% 상승')).toBe(1);
  });

  // 2026-12-24 종목별 첫 기사로 실제로 나오던 제목
  it('표현이 달라도 가격만 말하는 제목은 가운데에 둔다', () => {
    for (const title of [
      '삼성전자, 18만 2800원 기록하며 1.11% 상승세', '[특징주] SK하이닉스, 장중 118만원선 보합권 등락', '[특징주] 현대차, 3.63% 상승한 328,000원에 거래',
      'NAVER, 16만 1100원에 거래 중… 전일 대비 2.74% 상승', '[특징주] KB금융, 뚜렷한 개별 공시 없이 장중 소폭 강세', '[특징주] 한화에어로스페이스 장중 소폭 상승세 유지',
      '현대차그룹주 연일 강세…현대차 0.6% 오르고 기아 3.7% 급등(종합)', '[마감분석] 현대차, 31만 6500원에 거래 마쳐… 0.16% 상승', '마이크로소프트 주가, 저항선 아래에서 주춤: 주간 분석',
      '메타 플랫폼스($META), 종가 732달러·약 98만원', '[개장시황] 하이닉스·삼성전자 1%대 올랐다… 크리스마스 앞둔 코스피', '코스트코 홀세일 뉴욕 증시서 1.66% 상승 마감', 'Advanced Micro Devices 주가 반등하며 480달러선 안착', '엔비디아, 테슬라, 디즈니',
    ]) expect(headlineTier(title), title).toBe(1);
  });

  it('가격이 함께 적혀 있어도 있었던 일이 남으면 먼저 둔다', () => {
    for (const title of [
      "카카오엔터, '카카오페이지' 물적분할해 픽코마에 3,100억 전량 매각…카카오 주가 0.99% 상승", '셀트리온 21만5500원…자사주 활용 방안 내년 주총으로',
      '삼성바이오로직스 1.82% 하락…아시아 고객사 위탁생산 계약 정정', 'POSCO홀딩스 27만4000원 강보합…2500억원 자사주 취득 결정', '인텔($INTC), 장전 1.8% 하락…수출통제법 서명 대기',
      '[특징주] 삼성전자·SK하이닉스, 美 반도체주 반등에 \'강세\'', '테슬라, EMAG 자산 인수 독일 승인 획득: TSLA, $389.44 지지선 부근에서 횡보', '애플, 액면분할에 3% 상승', '삼성생명 거래 정지', '두산에너빌리티 수주 6195억원, 매출 대비 3.6%',
    ]) expect(headlineTier(title), title).toBe(0);
  });

  it('이름 목록에 없는 회사도 맨 앞 말을 이름으로 보고 가린다', () => {
    expect(saysOnlyPrice('가나다전자, 3만 2000원에 마감… 전일 대비 1.2% 하락')).toBe(true);
    expect(saysOnlyPrice('가나다전자, 신공장 착공에 1.2% 상승')).toBe(false);
  });

  it('회사 이름을 알려 주면 두 낱말인 이름과 영어 제목도 가린다', () => {
    const lilly = /일라이\s*릴리|Eli\s*Lilly/gi, beyond = /비욘드\s*미트|Beyond\s*Meat/gi;
    expect(headlineTier('일라이 릴리 1.55% 상승 마감 1349달러선 기록')).toBe(0);
    expect(headlineTier('일라이 릴리 1.55% 상승 마감 1349달러선 기록', lilly)).toBe(1);
    expect(headlineTier('일라이 릴리, 비만약 승인에 1.55% 상승', lilly)).toBe(0);
    // 이름을 모르면 낱말로만 된 영어 제목을 통째로 회사 이름으로 본다.
    expect(headlineTier('Beyond Meat Founder Removed as CEO')).toBe(1);
    expect(headlineTier('Beyond Meat Founder Removed as CEO', beyond)).toBe(0);
    expect(headlineTier('Trump warning sinks odds for chip export law (SMH)', /SMH/gi)).toBe(0);
    expect(headlineTier('Is Beyond Meat Stock a Buy?', beyond)).toBe(2);
  });

  it('사 보라고 권하는 제목은 가격만 말하는 제목보다도 뒤에 둔다', () => {
    expect(headlineTier('배당주 시대 지나고 성장주 온다…한미반도체·HD현대일렉트릭 노려볼까')).toBe(2);
    expect(titles(['AI 전력망 투자에 구리 수요 급증…고려아연·LS에코에너지 눈여겨 볼까', '고려아연 100만원선 하회, 장중 6.54% 하락세']))
      .toEqual(['고려아연 100만원선 하회, 장중 6.54% 하락세', 'AI 전력망 투자에 구리 수요 급증…고려아연·LS에코에너지 눈여겨 볼까']);
  });

  it('비정상적으로 긴 제목도 바로 끝난다', () => {
    const started = performance.now();
    for (const title of [`삼성전자 ${'장중장전장초반'.repeat(400)}x`, `${'A'.repeat(5000)}!`, '1,'.repeat(3000), `삼성전자 ${'('.repeat(3000)}`, `삼성전자 ${'['.repeat(3000)}`]) headlineTier(title);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('선물로 시초가 방향을 맞힌다는 제목과 공정가치 제목은 전망으로 본다', () => {
    expect(headlineTier('[개장 전 시그널] 삼성전자, 24일 무기한 선물 1.70% 상승…시초가 방향 적중률 86%')).toBe(2);
    expect(headlineTier('일라이 릴리(LLY) 주가가 공정가치보다 낮은 수준에서 거래될 수 있다')).toBe(2);
  });
});
