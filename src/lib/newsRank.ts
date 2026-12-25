/** 회사 뉴스 검색이 기사에 남기는 표시. 둘 다 없으면 이 회사가 주인공인 기사다. */
export interface NewsMarks {
  /** 이 회사 이름은 나오지만 다른 회사나 개인이 주인공인 기사(companyNewsRule). */
  aboutOther?: true;
  /** 종목마다 같은 틀로 올리는 주가 분석 글이나 시세 쪽(serverNewsFeed isTemplated). */
  templated?: true;
}

/** 놓는 차례: 0 이 회사 기사, 1 다른 회사나 개인이 주인공인 기사, 2 같은 틀로 올리는 분석 글과 시세 쪽. 숨기지 않고 순서만 바꾼다. */
export const newsRank = ({ aboutOther, templated }: NewsMarks) => templated ? 2 : aboutOther ? 1 : 0;

/** 차례대로 놓는다. 차례가 같으면 받은 순서를 지킨다. */
export const byNewsRank = <T extends object>(items: readonly (T & NewsMarks)[]): (T & NewsMarks)[] => [...items].sort((a, b) => newsRank(a) - newsRank(b));

/** 종목 화면이 먼저 보이고 주비 답변이 근거로 쓰는 기사 수. */
export const PAGE_NEWS = 5;

const ownCount = (items: readonly NewsMarks[]) => items.filter(item => newsRank(item) === 0).length;

/** 한 번 더 찾을까. 이 회사가 주인공인 기사가 하나도 없으면 찾는다. fillPage(미국 회사의 우리말 기사)면 다섯 자리를 채우지 못했을 때도 찾는다. */
export const needsSecondSearch = (first: readonly NewsMarks[], fillPage = false) => ownCount(first) < (fillPage ? PAGE_NEWS : 1);

/** 두 번째로 찾은 기사를 합친다. 처음에 이 회사 기사가 없었으면 찾은 것을 앞에 놓는다. 몇 건 있었으면 처음 기사를 모두 남기고, 모자란 자리만 이 회사 기사 가운데 앞의 것(loadFeed가 새로 나온 순으로 준다)부터 채운다. */
export function withSecondSearch<T extends { title: string }>(first: readonly (T & NewsMarks)[], found: readonly (T & NewsMarks)[]): (T & NewsMarks)[] {
  const own = ownCount(first), titles = new Set((own ? first : found).map(item => item.title));
  if (!own) return byNewsRank([...found, ...first.filter(item => !titles.has(item.title))]);
  const fill = found.filter(item => newsRank(item) === 0 && !titles.has(item.title) && titles.add(item.title));
  return byNewsRank([...first, ...fill.slice(0, Math.max(0, PAGE_NEWS - own))]);
}
