import { describe, expect, it } from 'vitest';
import { headlineTier, orderHeadlines } from '@/lib/headlineOrder';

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

  it('한글 제목은 전망 기사라도 영문 제목보다 먼저 보인다', () => {
    expect(titles(['Apple opens a new plant', '애플 주가 전망'])).toEqual(['애플 주가 전망', 'Apple opens a new plant']);
  });

  it('순매수·순매도·공매도는 있었던 일로 본다', () => {
    for (const title of ['외국인, 삼성전자 3일째 순매수', '기관 순매도 1위는 현대차', 'SK하이닉스 공매도 잔고 감소']) expect(headlineTier(title)).toBe(0);
    expect(headlineTier('지금이 매수 기회')).toBe(2);
  });

  it('가격만 적거나 묻기만 하는 제목은 가운데에 둔다', () => {
    expect(headlineTier('테슬라, 왜 이러나?')).toBe(1);
    expect(headlineTier('삼성전자 주가 1.06% 상승')).toBe(1);
  });
});
