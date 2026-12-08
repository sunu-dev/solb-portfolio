import { describe, expect, it } from 'vitest';
import { groupSameStory, titleWords } from '@/lib/newsGrouping';

// Headlines from the 소식 tab on 2026-12-08 (미국 시장), in list order.
const titles = [
  '나스닥 23시간 거래, 한낮에도 서학개미 몰렸다... 거래대금 30%↑',
  "'나스닥 23시간 거래' 첫날...주요 증권사 3곳 거래대금 18%↑",
  "낮에도 열린 나스닥...'23시간 거래' 첫날부터 서학개미 매매 늘었다",
  '美 증시 23시간 거래 시대...서학개미에 달라지는 것들 : 네이버 블로그',
  "미 나스닥·NYSE Arca '주 5일·하루 23시간' 거래 개막... 한국 시간 낮에도 미국 주식 정규 거래소 매매",
  '미국 증시 야간거래 개막, 낮에도 미국 주식 직접 사고판다...',
  '美증시 야간거래 개막...첫날 엔비디아 등 기술주 투자 집중',
  '[뉴욕증시] AI 성장 기대 꺾이자 반도체주 급락... 나스닥 1.49%↓',
  '뉴욕증시, 빅테크 급락에 일제히 하락...나스닥 1.49%↓',
  '[뉴욕증시] 테슬라·엔비디아 급락...나스닥 1.49% 하락',
  '테슬라, 오스틴에서 로보택시 유료 서비스 확대',
  '애플 아이폰 중국 판매 감소, 3개월 연속',
];

describe('grouping articles about the same event', () => {
  const groups = groupSameStory(titles, title => title);
  const sizes = groups.map(group => 1 + group.others.length);

  it('folds the 23-hour trading articles under the first one', () => {
    expect(groups[0].lead).toBe(titles[0]);
    expect(groups[0].others).toEqual(expect.arrayContaining([titles[1], titles[2], titles[3]]));
  });

  it('keeps every article and the original order of leads', () => {
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(titles.length);
    const leadIndexes = groups.map(group => titles.indexOf(group.lead));
    expect(leadIndexes).toEqual([...leadIndexes].sort((a, b) => a - b));
  });

  it('leaves unrelated stories on their own', () => {
    for (const title of [titles[10], titles[11]]) {
      const group = groups.find(item => item.lead === title || item.others.includes(title))!;
      expect(group.lead).toBe(title);
      expect(group.others).toEqual([]);
    }
  });

  it('does not merge two different stories that share one company name', () => {
    const pair = groupSameStory(['테슬라, 오스틴에서 로보택시 유료 서비스 확대', '[뉴욕증시] 테슬라·엔비디아 급락...나스닥 1.49% 하락'], t => t);
    expect(pair).toHaveLength(2);
  });

  it('reads 美 as 미국 and ignores outlet tags', () => {
    expect(titleWords('[단독] 美증시 개막')).toEqual(new Set(['미국', '증시', '개막']));
  });
});
