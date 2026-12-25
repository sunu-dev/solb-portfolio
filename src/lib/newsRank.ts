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

/** 이 회사가 주인공인 기사가 있는가. 없으면 이름으로 한 번 더 찾는다. */
export const hasOwnNews = (items: readonly NewsMarks[]) => items.some(item => newsRank(item) === 0);
