import { describe, expect, it } from 'vitest';
import { changeText, firstSentence, glanceQuestion, priceText, quoteTimeLabel, sharedStory, type GlanceNews } from '@/lib/stockGlance';
import { askLinkHref, readAskLink } from '@/lib/joobiAskLink';
import { termsInHeadline } from '@/lib/stockGlanceServer';

const news = (title: string, at = '2026-12-22T03:00:00Z'): GlanceNews => ({ title, source: '매체', at, url: 'https://example.com', terms: [] });
const NOW = Date.parse('2026-12-22T07:00:00Z');

describe('소개 화면 종목 한 장', () => {
  it('같은 기사에 함께 나온 종목을 묶는다 — 이름이 더 많이 나온 기사, 같으면 최근 기사', () => {
    const shared = sharedStory([
      { symbol: '005930.KS', name: '삼성전자', news: [news('美 반도체 규제 여파…삼성전자 3%·SK하이닉스 5%대 급락', '2026-12-22T02:00:00Z'), news('삼성전자 단독 소식')] },
      { symbol: '000660.KS', name: 'SK하이닉스', news: [news('삼성전자·SK하이닉스 공매도 감소', '2026-12-22T04:00:00Z')] },
      { symbol: 'NVDA', name: '엔비디아', news: [news('엔비디아 소식')] },
    ]);
    expect(shared?.symbols).toEqual(['005930.KS', '000660.KS']);
    expect(shared?.news.title).toBe('삼성전자·SK하이닉스 공매도 감소');
  });

  it('한 종목만 골랐거나 겹치는 기사가 없으면 묶지 않는다', () => {
    expect(sharedStory([{ symbol: 'NVDA', name: '엔비디아', news: [news('엔비디아·테슬라')] }])).toBeNull();
    expect(sharedStory([
      { symbol: 'NVDA', name: '엔비디아', news: [news('엔비디아 소식')] },
      { symbol: 'TSLA', name: '테슬라', news: [news('테슬라 소식')] },
    ])).toBeNull();
  });

  it('질문은 움직임 → 실적 → 돈 버는 방법 순서로 고르고 조사를 맞춘다', () => {
    const base = { earnings: [] };
    expect(glanceQuestion({ ...base, name: 'SK하이닉스', quote: { price: 1, change: -1, changePct: -5.21, asOf: '' } }, NOW)).toBe('SK하이닉스 왜 내렸어?');
    expect(glanceQuestion({ ...base, name: '현대차', quote: { price: 1, change: 1, changePct: 2.4, asOf: '' } }, NOW)).toBe('현대차 왜 올랐어?');
    expect(glanceQuestion({ name: '테슬라', quote: { price: 1, change: 0, changePct: -0.4, asOf: '' },
      earnings: [{ date: '2027-01-26', session: 'amc', at: '2027-01-26T21:00:00Z', reported: false }] }, NOW)).toBe('테슬라 실적 발표에서 뭘 보면 돼?');
    expect(glanceQuestion({ ...base, name: '애플', quote: null }, NOW)).toBe('애플은 어떻게 돈을 벌어?');
    expect(glanceQuestion({ ...base, name: '엔비디아', quote: null }, NOW)).toBe('엔비디아는 어떻게 돈을 벌어?');
  });

  it('가격·등락률·기준 시각 표기', () => {
    expect(priceText({ price: 178900, change: 0, changePct: 0, asOf: '' }, 'kr')).toBe('178,900원');
    expect(priceText({ price: 141.4, change: 0, changePct: 0, asOf: '' }, 'us')).toBe('$141.40');
    expect(changeText(-3.6099)).toBe('−3.61%');
    expect(changeText(0.64)).toBe('+0.64%');
    expect(changeText(0)).toBe('0.00%');
    expect(quoteTimeLabel('2026-12-22T06:30:00Z', 'kr')).toBe('12월 22일 15:30 기준');
    expect(quoteTimeLabel('2026-12-19T21:00:00Z', 'us')).toBe('미국 12월 19일 16:00 기준');
  });

  it('회사 설명은 첫 문장만, 소수점·약어에서 자르지 않는다', () => {
    expect(firstSentence('삼성전자는 반도체와 휴대폰을 만들어요. 둘째 문장이에요.')).toBe('삼성전자는 반도체와 휴대폰을 만들어요.');
    expect(firstSentence('Inc. 3.5배 성장한 회사예요. 다음.')).toBe('Inc. 3.5배 성장한 회사예요.');
    expect(firstSentence('')).toBeNull();
  });

  it('기사 제목의 사전 용어는 실제로 적힌 것만, 흔한 낱말(주가)은 빼고 2개까지', () => {
    expect(termsInHeadline('삼성전자·SK하이닉스 주가 급락에도 공매도 67% 감소').map(term => term.title)).toEqual(['공매도']);
    expect(termsInHeadline('삼성전자 실적 발표 앞두고 PER 낮아져, ETF 자금 유입').length).toBeLessThanOrEqual(2);
    expect(termsInHeadline('APERTURE 회사 소식').map(term => term.title)).not.toContain('PER');
  });
});

describe('주비에게 물어보기 링크', () => {
  it('질문을 주소에 담고 다시 읽는다', () => {
    const href = askLinkHref('삼성전자 왜 내렸어?', '005930.KS');
    expect(readAskLink(href.slice(1))).toEqual({ question: '삼성전자 왜 내렸어?', symbol: '005930.KS' });
  });

  it('ask=1은 질문 없이 연다, ask가 없으면 아무것도 하지 않는다', () => {
    expect(readAskLink('?ask=1')).toEqual({});
    expect(readAskLink('?stock=NVDA')).toBeNull();
  });

  it('긴 질문은 잘라 담는다', () => {
    expect(readAskLink(`?ask=${encodeURIComponent('가'.repeat(500))}`)?.question).toHaveLength(200);
  });
});
