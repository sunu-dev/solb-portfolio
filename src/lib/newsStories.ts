import { headlineTier } from '@/lib/headlineOrder';
import { newsRank, type NewsMarks } from '@/lib/newsRank';

/**
 * 종목 화면에 보일 다섯 건과 주비 답변이 근거로 쓸 다섯 건을 고른다. 화면은 고른 기사를 날짜순으로 보인다.
 * 새로 나온 순으로 다섯 건을 자르면 같은 일을 다룬 기사가 여러 자리를 차지하고, 며칠 전의 큰일(창업자 해임, 광산의 불가항력 선언)은 오늘 나온 작은 기사에 밀린다.
 * 구글이 준 관련도 순으로 자르면 하루 안에 나온 기사가 있는 회사 41곳 중 20곳에서 그 기사가 하나도 보이지 않았다(2026-12-25, 62곳). 그래서 첫 자리는 늘 가장 새 기사다.
 */

/** 다른 날 다른 기사에도 나와서 같은 일을 다뤘다는 근거가 되지 않는 말. 우리말은 앞 두 글자, 영어는 앞 다섯 글자로 적는다. */
const COMMON = new Set((
  '주가 주식 증시 종목 관련 기자 단독 속보 종합 특징 오늘 올해 내년 지난 이번 대한 위한 통해 따른 있는 없는 상승 하락 급등 급락 강세 약세 반등 마감 장중 장초 개장 정규 시간 코스 나스 다우 외국 기관 개인 매수 매도 순매 수급 거래'
  + ' 연속 행진 보합 혼조 돌파 신고 최고 최저 목표 전망 이유 투자 증권 억원 달러 만원 소폭 동반 나란 일제 회복 기록 대비 전일 전날 오름 내림 주목 관심 기대 분석 포착'
  + ' the and for with from into over after amid its his her this that are was will has have why how what who when can could shoul would may not but you your our their more than about just new says say said'
  + ' stock share inc corp corpo compa group holdi ltd plc nasda nyse news today week year rise rises rose fall falls fell gain gains drop drops slip slips jump jumps surge soar soars plung slump rally close trade tradi highe lower marke price targe buy sell hold analy inves perce point'
).split(' '));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 제목에서 이 회사를 가리키는 말. 괄호 속 영문은 종목 코드다: (NASDAQ: BYND), (EXPE). */
const companyPattern = (names: readonly string[]) => new RegExp([...[...names].sort((a, b) => b.length - a.length)
  .map(name => name.trim().split(/\s+/).map(escape).join('\\s*')), '\\([a-z.:\\s]+\\)'].join('|'), 'gi');

interface Story<T> { stems: Set<string>; items: T[] }

/** 같은 일을 다룬 기사끼리 묶는다. 회사 이름과 흔한 말을 뺀 낱말이 둘 이상, 짧은 제목의 40% 이상 겹치면 같은 일로 본다. */
function groupStories<T extends { title: string }>(items: readonly T[], company: RegExp): Story<T>[] {
  // 우리말은 조사와 어미가 붙으므로 앞 두 글자만 견준다.
  const stemsOf = (title: string) => new Set((title.replace(company, ' ').toLowerCase().match(/[가-힣]{2,}|[a-z]{3,}/g) ?? [])
    .map(word => word.slice(0, /[가-힣]/.test(word) ? 2 : 5)).filter(stem => !COMMON.has(stem)));
  const stories: Story<T>[] = [];
  for (const item of items) {
    const stems = stemsOf(item.title);
    let same: Story<T> | undefined, closest = 0;
    for (const story of stories) {
      const shared = [...stems].filter(stem => story.stems.has(stem)).length, share = shared / Math.min(stems.size, story.stems.size);
      if (shared >= 2 && share >= 0.4 && share > closest) { same = story; closest = share; }
    }
    if (same) same.items.push(item); else stories.push({ stems, items: [item] });
  }
  return stories;
}

/**
 * 앞의 다섯 자리: 가장 새 기사 → 여러 곳이 다룬 일 → 있었던 일을 전하는 새 기사 → 여러 곳이 다룬 일 → 있었던 일을 전하는 새 기사. 같은 일은 한 번만 고른다.
 * 가격만 말하거나 전망을 앞세운 제목(headlineOrder)은 있었던 일이 모자랄 때 쓴다. 여섯째부터는 새로 나온 순이고, 다른 회사가 주인공인 기사와 틀에 맞춘 분석 글·시세 쪽은 그대로 맨 뒤다.
 * 제목이 같은 기사는 하나만 남긴다. names: 이 회사를 가리키는 말(CompanyNewsRule).
 */
export function leadStories<T extends { title: string; source?: string; pubDate: string }>(items: readonly (T & NewsMarks)[], names: readonly string[]): (T & NewsMarks)[] {
  const company = companyPattern(names), letters = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), seen = new Set<string>();
  const newest = [...items].sort((a, b) => newsRank(a) - newsRank(b) || Date.parse(b.pubDate) - Date.parse(a.pubDate))
    .filter(item => !seen.has(letters(item.title)) && seen.add(letters(item.title)));
  const own = newest.filter(item => newsRank(item) === 0), stories = groupStories(own, company);
  const storyOf = new Map(stories.flatMap(story => story.items.map(item => [item, story] as const)));
  const tier = new Map(own.map(item => [item, headlineTier(item.title, company)]));
  const events = [...own].sort((a, b) => tier.get(a)! - tier.get(b)!), told = events.filter(item => tier.get(item) === 0);
  const outlets = new Map(stories.map(story => [story, new Set(told.filter(item => storyOf.get(item) === story).map(item => item.source)).size]));
  const covered = [...told].sort((a, b) => outlets.get(storyOf.get(b)!)! - outlets.get(storyOf.get(a)!)!);
  const lead: (T & NewsMarks)[] = [], used = new Set<Story<T & NewsMarks>>();
  const take = (from: readonly (T & NewsMarks)[]) => {
    const item = from.find(candidate => !used.has(storyOf.get(candidate)!));
    if (item) { used.add(storyOf.get(item)!); lead.push(item); }
    return !!item;
  };
  for (const from of [own, covered, events, covered, events]) if (!take(from)) take(events);
  return [...lead, ...newest.filter(item => !lead.includes(item))];
}
