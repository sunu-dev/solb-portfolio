/**
 * Groups news items whose titles share several words (2026-12-08 decision: seven "나스닥 23시간 거래" articles in
 * a row filled the first screen). The first item in list order leads its group and the rest stay one tap away
 * behind "비슷한 기사 N건 더 보기". Nothing is dropped.
 *
 * Word overlap cannot tell two companies' look-alike headlines apart ("삼성전자 3분기 실적 발표, 영업이익 10조" and
 * the same for SK하이닉스 group together), so the UI says "비슷한 기사", not "같은 소식".
 */

// Bracket tags like [단독] are dropped as words; a tag like [뉴욕증시] is kept, since it names the story.
const STOP_WORDS = new Set(['단독', '종합', '속보', '네이버', '블로그', '기자', '뉴스', '오늘', '이번', '관련', '위해', '대한', '하는', '있는']);
const ALIASES: Record<string, string> = { '美': '미국', '中': '중국', '日': '일본', '韓': '한국' };
// Common endings trimmed so "서학개미에" and "서학개미" meet; only on longer words.
const ENDINGS = /(?:에서|에게|으로|에도|까지|부터|이다|했다|한다|은|는|이|가|을|를|에|의|도|로|와|과)$/;

export function titleWords(title: string): Set<string> {
  const text = title
    .replace(/[美中日韓]/g, char => ` ${ALIASES[char]} `)
    .toLowerCase()
    // Keep a dot only inside a number ("1.49%"); "개막...첫날" is two words.
    .replace(/\.(?!\d)|(?<!\d)\./g, ' ')
    .replace(/[^\p{L}\p{N}%.]+/gu, ' ');
  const words = new Set<string>();
  for (const raw of text.split(/\s+/)) {
    const word = raw.length >= 3 ? raw.replace(ENDINGS, '') : raw;
    if (word.length >= 2 && !STOP_WORDS.has(word)) words.add(word);
  }
  return words;
}

export function sameStory(a: Set<string>, b: Set<string>): boolean {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  const smaller = Math.min(a.size, b.size);
  return smaller > 0 && (shared >= 4 || (shared >= 3 && shared / smaller >= 0.35));
}

export interface NewsGroup<T> { lead: T; others: T[] }

/** Keeps list order: a group sits where its first article was. */
export function groupSameStory<T>(items: T[], title: (item: T) => string): NewsGroup<T>[] {
  const words = items.map(item => titleWords(title(item)));
  const groups: { lead: number; members: number[] }[] = [];
  const owner = new Array<number>(items.length).fill(-1);
  items.forEach((_, index) => {
    // Compare with each group's lead only: matching any member chains unrelated stories together
    // (2026-12-08: 15 US-market articles collapsed into 2 groups).
    const match = groups.findIndex(group => sameStory(words[group.lead], words[index]));
    if (match >= 0) { groups[match].members.push(index); owner[index] = match; }
    else { owner[index] = groups.length; groups.push({ lead: index, members: [index] }); }
  });
  return groups.map(group => ({ lead: items[group.lead], others: group.members.slice(1).map(index => items[index]) }));
}
