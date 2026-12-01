import { describe, expect, it } from 'vitest';
import { groupStockPriceBulletins } from '@/lib/stockPriceBulletins';

const company = '주성엔지니어링';
const article = (title: string, pubDate = '2026-12-01T01:40:00Z') => ({
  title, pubDate, source: '발행처', description: '', link: 'https://example.com/' + encodeURIComponent(title),
});

describe('stock price bulletin lists', () => {
  it('keeps the originals while folding only the named company’s pure same-session updates', () => {
    const first = article('주성엔지니어링 주가, 12월 1일 장중 167,000원 0.18% 상승');
    const second = article('[특징주] 주성엔지니어링, 장중 16만6900원 보합권 등락 : 기업주식정보');
    const other = [
      article('주성엔지니어링, 장중 167,000원 0.18% 상승…장비 계약 발표'),
      article('주성엔지니어링, 장중 167,000원 0.18% 상승', '2026-11-30T01:20:00Z'),
      article('주성엔지니어링 주가, 11월 30일 장중 167,000원 0.18% 상승'),
      article('다른기업, 장중 167,000원 0.18% 상승'),
    ];
    expect(groupStockPriceBulletins([first, ...other, second], company)).toEqual({ individual: other, groups: [['2026-12-01', [first, second]]] });
    expect(groupStockPriceBulletins([first], undefined)).toEqual({ individual: [first], groups: [] });
  });
});
