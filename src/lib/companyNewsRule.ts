/** Server-side only: 거래소 종목 목록 전체를 읽는다. 브라우저 묶음에 넣지 않는다. */
import snapshot from '../../public/stock-catalog.json';
import { STOCK_KR } from '@/config/constants';
import { EXTRA_ALIASES } from '@/config/stockSearchAliases';
import { COMPANY_NEWS_ALIASES, PRESS_NAMES, companyNewsIdentity, nameTail, readsAsCompany } from './companyNewsIdentity';
import { fundNewsRule } from './fundNewsRule';
import { byNewsRank, type NewsMarks } from './newsRank';
import { TITLE_LIMIT, isPersonalPost, isTemplated } from './serverNewsFeed';
import { getStoredIndustry } from './storedIndustry';

const compact = (name: string) => name.replace(/\s+/g, '').toLowerCase();
const korean = snapshot.stocks.filter(stock => /\.K[SQ]$/.test(stock.symbol) && !('isEtp' in stock && stock.isEtp));
const exchangeNames = new Map(korean.map(stock => [stock.symbol, stock.description]));
const usFunds = new Set(snapshot.stocks.filter(stock => 'isEtp' in stock && stock.isEtp && !/\.K[SQ]$/.test(stock.symbol)).map(stock => stock.symbol));

/**
 * 기사에서 이 회사를 찾을 때 쓰는 이름. 국내는 거래소의 짧은 이름이 언론이 쓰는 이름이라 먼저 둔다(케이티 → KT, 한국전력공사 → 한국전력).
 * 등록 이름은 뒤에 두되, 짧은 이름의 앞부분이거나 세 글자 이하면 뺀다: '케이티'는 야구단·사람 이름, '유나이티드'는 항공사·축구단과 겹친다.
 */
export function newsNames(symbol: string): string[] {
  const listed = exchangeNames.get(symbol);
  const registered = getStoredIndustry(symbol).name;
  if (!listed || listed.length < 2) return registered === symbol ? [] : [registered];
  const distinct = registered !== symbol && registered.length > 3 && !compact(listed).startsWith(compact(registered));
  return distinct ? [listed, registered] : [listed];
}

/** 화면과 주비가 부르는 이름: 우리말로 정한 이름 → 언론이 쓰는 이름 → 종목 코드. */
export const companyName = (symbol: string) => STOCK_KR[symbol] || newsNames(symbol)[0] || symbol;

/** 이름이 같은 다른 회사·상품. 이 말이 함께 나오면 그 회사 기사가 아니다(2026-12-24에 한 달 치 제목에서 확인한 것만). */
const SAME_NAME: Record<string, RegExp> = {
  CSCO: /\bSYY\b|Sysco|Restaurant Depot/i, V: /유학|이민|입국|체류|취업|영주권|무비자|비자\s?발급|H-1B/i, '250060.KQ': /현대|기아/, '238490.KQ': /허스|허즈|Hims/i,
  '217500.KQ': /지수|편입/, '313760.KQ': /머라이어/, '079370.KQ': /컴투스|오만의 신/, '000910.KS': /퍼시픽|웨스턴|유럽 유니온/, '034310.KS': /Nice SpA/i,
  // 영어 제목에서만: 미국 식료품 지원 제도(SNAP), 세무 회사 H&R Block, 목표주가("… Price Target Says"), 비트코인 이야기가 없는 전략(strategy), 같은 이름의 고등학교(Snowflake), 스포츠 도박 할인 코드와 경기 예상(DraftKings).
  SNAP: /^(?!.*[가-힣]).*(?:\bSNAP\b|[Ff]arm [Bb]ill|[Ff]ood [Ss]tamp)/, XYZ: /H&R Block/i, TGT: /^(?!Target\b).*(?:price|stock|\$[\d,]+) target/i,
  MSTR: /^(?!.*(?:[가-힣]|bitcoin|btc|crypto|saylor|mstr|strc)).*strategy/i, SNOW: /basketball|football|varsity/i,
  DKNG: /promo code|bonus bets?|(?<!DraftKings )\bpicks?\b|\blineups?\b|\bodds\b|cheat sheet|\bslate\b|showdown|king of the court/i,
};
/**
 * 영어에서 흔한 낱말이기도 한 미국 회사 이름. 영어로 찾으면 이민 비자·박스오피스·쫄깃한(chewy) 사탕·근무일(workday) 글이 섞이므로, 바로 뒤에 회사 이름 다음에 올 말이 있을 때만 센다.
 * 2026-12-25에 실제로 검색해 섞이는 것을 본 회사만 넣었다. 우리말 제목에 적힌 영문 이름은 회사 이름이라 따지지 않는다.
 */
const ENGLISH_WORDS = new Set(['V', 'SNAP', 'SNOW', 'MSTR', 'TGT', 'GAP', 'TOST', 'XYZ', 'BOX', 'CHWY', 'WDAY']);
const AFTER_ENGLISH_NAME = new RegExp(`^(?:['’]s\\b|,? Inc\\b|(?:,| and) Mastercard\\b| (?:vs|${[
  'stock|shares?|CEO|CFO|CTO|COO|co-founder|founder|owner|insider|director|officer|chief|executive|president|svp|evp|earnings|profits?|revenue|sales|spending|investors|shareholders|layoffs|breach',
  'says|sees|finds|expects|warns|plans|wants|reports|reported|posts|beats|misses|cuts|raises|lifts|lowers|hits|tops|jumps|soars|surges|climbs|gains|rises|advances|rebounds|rallies|falls|drops|slides|slips|dips|sinks|tumbles|plunges',
  'buys|sells|acquires|invests|agrees|signs|wins|loses|launches|unveils|introduces|announces|opens|closes|expands|extends|adds|starts|ends|recalls|partners|joins|names|appoints|hires|pays|faces|sues|settles|fined|bets|draws|keeps|kept|continues',
].join('|')})\\b)`, 'i');
const BEFORE_ENGLISH_NAME = /(?:\bvs\.?|\bMastercard(?:,| and))\s$/i;

/** 기사가 아니라 사진 설명인 제목: "사진=FNC엔터테인먼트". */
const PHOTO_CREDIT = /^\s*사진\s?=/;

interface ListedName { key: string; tail: RegExp; symbols: string[] }
const HANGUL_TAIL = new RegExp(`^${nameTail('가')}`), LATIN_TAIL = new RegExp(`^${nameTail('A')}`, 'i');
const byStart = new Map<string, ListedName[]>();
{
  const names = new Map<string, ListedName>();
  const add = (symbol: string, name: string) => {
    const key = compact(name);
    if (key.length < 2) return;
    const entry = names.get(key);
    if (!entry) names.set(key, { key, tail: /[가-힣]/.test(name) ? HANGUL_TAIL : LATIN_TAIL, symbols: [symbol] });
    else if (!entry.symbols.includes(symbol)) entry.symbols.push(symbol);
  };
  for (const { symbol } of korean) for (const name of newsNames(symbol)) add(symbol, name);
  for (const [symbol, name] of Object.entries(STOCK_KR)) add(symbol, name);
  for (const table of [COMPANY_NEWS_ALIASES, PRESS_NAMES, EXTRA_ALIASES])
    for (const [symbol, aliases] of Object.entries(table)) for (const name of aliases) add(symbol, name);
  for (const entry of names.values()) {
    const start = entry.key.slice(0, 2);
    byStart.set(start, [...(byStart.get(start) ?? []), entry]);
  }
  for (const entries of byStart.values()) entries.sort((a, b) => b.key.length - a.key.length);
}

export interface ListedMention { symbols: readonly string[]; key: string; start: number; end: number }

/** 제목에 적힌 상장사를 앞에서부터 찾는다. 같은 자리에서는 가장 긴 이름이 맞다: 'LS ELECTRIC'은 LS가 아니고 'SK 하이닉스'는 SK가 아니다. */
export function listedMentions(title: string): ListedMention[] {
  const at: number[] = [];
  let text = '';
  for (let index = 0; index < title.length; index++) if (!/\s/.test(title[index])) {
    const lower = title[index].toLowerCase();
    at.push(index);
    text += lower.length === 1 ? lower : title[index];
  }
  const found: ListedMention[] = [];
  for (let index = 0; index < text.length - 1; index++) {
    if (at[index] > 0 && /[가-힣A-Za-z0-9&]/.test(title[at[index] - 1])) continue;
    const hit = byStart.get(text.slice(index, index + 2))?.find(({ key, tail }) => {
      if (!text.startsWith(key, index)) return false;
      const last = at[index + key.length - 1];
      // 짧은 이름은 붙여 쓴 것만 인정한다('5대 상'은 대상이 아니다).
      if (key.length < 4 && last - at[index] !== key.length - 1) return false;
      return tail.test(title.slice(last + 1)) && readsAsCompany(key, title, at[index], last + 1);
    });
    if (!hit) continue;
    found.push({ symbols: hit.symbols, key: hit.key, start: at[index], end: at[index + hit.key.length - 1] + 1 });
    index += hit.key.length - 1;
  }
  return found;
}

interface Span { start: number; end: number }

/** 나열은 끝말을 함께 쓴다: "KB·한화·삼성·유진투자증권"의 한화는 한화투자증권이고 "LG·삼성전자"의 LG는 LG전자다. 그렇게 가리킨 회사의 종목 코드를 돌려준다. */
function sharedEnding(title: string, span: Span): readonly string[] {
  const last = title.slice(span.end).match(/^(?:[·ㆍ][가-힣A-Za-z&]+)+/)?.[0].split(/[·ㆍ]/).at(-1) ?? '';
  const name = compact(title.slice(span.start, span.end));
  for (let cut = 1; cut < last.length - 1; cut++) {
    const key = name + compact(last.slice(cut));
    const hit = byStart.get(key.slice(0, 2))?.find(entry => entry.key === key);
    if (hit) return hit.symbols;
  }
  return [];
}

/** 제목을 '…'와 쉼표에서 마디로 나눈다. 숫자 안의 쉼표(3,100억)에서는 나누지 않는다. */
function clauses(title: string): Span[] {
  const parts: Span[] = [];
  let start = 0;
  for (const cut of title.matchAll(/…|⋯|·{3}|\.{2,}|(?<!\d),|,(?!\d)|\s[-–—|]\s/g)) {
    parts.push({ start, end: cut.index });
    start = cut.index + cut[0].length;
  }
  return [...parts, { start, end: title.length }].filter(part => title.slice(part.start, part.end).trim());
}

const isKorean = (symbol: string) => /\.K[SQ]$/.test(symbol);
/** 보통주와 우선주는 종목 코드의 끝 글자만 다르다(001520 동양, 001525 동양우). 알파벳 A주와 C주도 한 회사다. */
const issuer = (symbol: string) => isKorean(symbol) ? symbol.slice(0, 5) : symbol === 'GOOG' ? 'GOOGL' : symbol;
/** 남의 회사 의견을 전하는 쪽. "NH투자증권 "현대모비스, …""의 주인공은 현대모비스다. */
const REPORTERS = new Set(['GS', 'MS', 'JPM', 'C', 'BAC', 'WFC']);
const RATES_OTHERS = /목표\s?주가|목표가|투자\s?의견|선호주|선호\s?종목|꼽은|(?:이|가) 선정한|추천/;
/** 같은 이름의 야구·농구·배구단이 있는 회사. 선수 계약과 경기 기사는 회사 소식이 아니다("NC 김주원, 10년 310억...KBO 최고액 새로 썼다"). */
const HAS_TEAM = new Set(['036570.KS', '030200.KS', '003550.KS', '034730.KS', '000880.KS', '000150.KS', '002380.KS', '012030.KS', '012330.KS', '003490.KS', '000810.KS', '015760.KS', '036460.KS', '000720.KS', '024110.KS', '067160.KQ']);
/**
 * 운동 기사 제목에 나오는 말. 2026-12-24에 이 회사들의 운동 기사 830개 중 75%를 잡고 경제 기사 304개는 하나도 잡지 않았다('주가'를 붙여 찾는 검색이 나머지를 대부분 거른다).
 * 경제 기사에도 쓰는 말(외인, 꺾고, 선발, 유니폼, 10년 310억)은 넣지 않는다. 감독은 말을 옮기거나 사진에 나온 제목(감독 "…", 감독 [포토])만 본다. 지배구조·선수금·넥스트레이드·FA-50에도 걸리지 않아야 한다.
 */
const SPORTS = /KBO|KBL|MLB|WBC|LCK|V-?리그|빅리그|야구|농구|(?<!지)배구|올스타|트리플더블|역전승|연승|연패|득점|투수|(?<![가-힣])(?:포수|세터|트레이드(?!마크)|감독\s?["“”'‘’[])|범실|셧아웃|[0-3]-[0-3]\s?(?:패|승(?!인)|완[승패파]|역전|제압)|치어리더|구단|선수(?!금)|\bFA\b(?!-)/;
/**
 * 개인의 외모·연애·결혼·신상을 다룬 제목. 회사 이름이 들어 있어도 회사 소식이 아니다(SOOP 방송인의 '실물 얼굴', '삼성전자 부장♥' 방송인).
 * 경영자의 이혼·불륜은 회사에 영향을 주므로 넣지 않는다(SK 재산분할 판결, 엔비디아 신용등급 강등).
 * 2026-12-24에 회사 이름으로 찾은 제목 6,953개에서 7개가 걸렸고 모두 사생활 기사였다. 한파경보·알파경제·고막남친에 걸리지 않아야 한다.
 */
const PRIVATE_LIFE = /실물\s?얼굴|빨간약|사생활\s?(?:폭로|루머)|(?<![가-힣])(?:열애|파경|전?[남여]친)|전\s?[남여]자\s?친구|(?:결별|결혼|이혼|동거)설(?![계명])|혼전\s?임신|(?<![가-힣])미모(?!사)|몸매|각선미|비키니|노출\s?(?:드레스|의상)|♥/;
export const isPrivateLife = (title: string) => PRIVATE_LIFE.test(title);
const TAGS = /^(?:\s*(?:\[[^\]]*\]|\([^)]*\)))+\s*/;
/** 이름은 나오지만 다른 종목을 궁금하게 하는 제목: "애플·삼성에 부품 팔더니…19% 껑충 뛴 회사", "삼성전자·삼성전기 뒤에 숨은 탄력주". */
const POINTS_ELSEWHERE = /(?:회사|기업|종목|수혜주|관련주|탄력주|부품주|소재주|협력사)(?:은|는)?[\s?!"'”’]*(?:\[[^\]]*\]\s*)?$/;
/** 이름 바로 뒤가 이러면 상대로 나온 회사다: "KT에 밀리고…SK텔레콤", "우버와 계약을 체결한 후 리비안". '이마트의 해법'은 이마트 이야기라 '의'는 넣지 않는다. */
const COUNTERPART = /^(?:에|에서|에게|을|를|와|과|보다|로|으로)(?:\s|$)/;
/** 이름이 든 마디가 까닭으로 끝난다: "삼성생명 지분 팔라는 요구에…", "LG 양산 승부수 꺼내자 …". '투자·적자·관리자'는 까닭이 아니다. */
const CAUSE = /^[^,]*?(?:[가-힣](?<!만)에도?|\s속|덕에?|탓에?|(?:하|되|르|(?<!관)리|(?<!지)지|뛰|오|서|히|내|솟)자(?:마자)?)["'”’]*(?:\s|$)/;

/** 종목 카드·종목 화면·주비 답변이 함께 쓰는 규칙: 무엇으로 검색하고, 어떤 제목이 이 회사 기사이며, 그중 다른 회사가 주인공인 것은 무엇인가. */
export interface CompanyNewsRule {
  /** 첫 검색어와, 이 회사 기사가 없을 때 쓰는 둘째 검색어. */
  queries: string[];
  matches(title: string): boolean;
  aboutOther(title: string): boolean;
  /** 이 회사 기사만 남기고(개인이 올린 글은 뺀다), 다른 회사나 개인이 주인공인 기사와 틀에 맞춘 분석 글·시세 쪽은 표시해서 뒤로 보낸다. 숨기지는 않는다. */
  select<T extends { title: string; source?: string }>(items: readonly T[]): (T & NewsMarks)[];
}

export function companyNewsRule(symbol: string, requestedQuery?: string): CompanyNewsRule {
  if (usFunds.has(symbol)) return fundNewsRule(symbol);
  const identity = companyNewsIdentity(symbol, newsNames(symbol), requestedQuery);
  const isThis = (name: { symbols: readonly string[] }) => name.symbols.some(code => issuer(code) === issuer(symbol));
  const isReporter = REPORTERS.has(symbol) || /증권$/.test(exchangeNames.get(symbol) ?? '');
  /** 등록 이름이 소문자로 시작하는 회사(eBay, monday.com)는 소문자로 적어도 이름이다. */
  const lowerCaseName = newsNames(symbol).some(name => /^[a-z]/.test(name));
  /**
   * 미국 회사 이름이 영어 제목에 낱말이 아니라 이름으로 적혔는가. 소문자로 적힌 것은 낱말이다: "20-hour workday"는 Workday가, "first solar-powered"는 First Solar가 아니다
   * (2026-12-25, 제목 3,359개에서 걸린 21개가 모두 그런 글이었다). 흔한 낱말인 이름은 앞뒤에 오는 말까지 본다.
   */
  const isEnglishName = (title: string, { start, end }: Span) => isKorean(symbol) || /[가-힣]/.test(title)
    || (lowerCaseName || !/^[a-z]/.test(title.slice(start)))
      && (!ENGLISH_WORDS.has(symbol) || AFTER_ENGLISH_NAME.test(title.slice(end)) || BEFORE_ENGLISH_NAME.test(title.slice(0, start)));
  /** 이 회사 이름이 적힌 자리. 띄어 쓴 이름(버크셔 해서웨이)도 찾고, 다른 회사 이름의 일부(SK 하이닉스의 SK, LG·삼성전자의 LG)는 뺀다. */
  const read = (title: string) => {
    if (SAME_NAME[symbol]?.test(title)) return { own: [], listed: [] };
    const listed = listedMentions(title);
    const spans: Span[] = [...identity.mentions(title), ...listed.filter(name => isThis(name) && identity.keys.includes(name.key))];
    return { listed, own: spans.filter(span => {
      if (!isEnglishName(title, span)) return false;
      const meant = sharedEnding(title, span);
      return (!meant.length || isThis({ symbols: meant })) && !listed.some(name => !isThis(name)
        && name.start <= span.start && name.end >= span.end && name.end - name.start > span.end - span.start);
    }) };
  };
  /**
   * 이 회사 이름이 나오지만 다른 회사나 개인이 주인공인 제목인가. 우리말 제목은 주인공을 앞에 둔다("비에이치 주가 22% 급등…삼성전자 고객사 확대 기대").
   * 상장사가 처음 나오는 마디에 이 회사가 없으면 다른 회사 이야기로 본다. 함께 나열한 제목(삼성전자·SK하이닉스)은 이 회사 기사다.
   */
  const aboutOther = (fullTitle: string) => {
    const title = fullTitle.slice(0, TITLE_LIMIT);
    const { own, listed } = read(title);
    // 합병은 두 회사 모두의 일이다.
    if (!own.length || /합병/.test(title)) return false;
    if (isPrivateLife(title) || HAS_TEAM.has(symbol) && SPORTS.test(title)) return true;
    if (isReporter && (RATES_OTHERS.test(title) || own.some(span => /^\s*[,:]?\s*["'“‘]/.test(title.slice(span.end)) || /[-–—|]\s*$/.test(title.slice(0, span.start))))) return true;
    if (POINTS_ELSEWHERE.test(title) && !own.some(span => /^(?:,|(?:은|는|이|가)\s)/.test(title.slice(span.end)))) return true;
    const parts = clauses(title);
    const inside = (part: Span) => (span: Span) => span.start >= part.start && span.start < part.end;
    const inPassing = (span: Span, part: Span) => COUNTERPART.test(title.slice(span.end)) || CAUSE.test(title.slice(span.end, part.end));
    for (const [index, part] of parts.entries()) {
      // '삼전'처럼 줄여 부른 이름도 이 회사다.
      const here = [...own, ...listed.filter(isThis)].filter(inside(part));
      if (here.some(span => !inPassing(span, part))) return false;
      const lead = listed.find(name => inside(part)(name) && !isThis(name) && !inPassing(name, part)
        // "삼성전자와 SK하이닉스", "…에 SKIET도"는 함께 다룬 기사다.
        && here.every(span => span.end <= name.start && !/^[와과]\s*$/.test(title.slice(span.end, name.start))) && !/^도(?:\s|$)/.test(title.slice(name.end))
        // 그룹 이름(LG전자 카드의 LG)과 의견을 전하는 증권사는 주인공으로 세지 않는다.
        && !identity.keys.some(key => key !== name.key && key.startsWith(name.key))
        && !name.symbols.some(code => REPORTERS.has(code)) && !/증권$/.test(name.key)
        // 미국 회사가 먼저 나오는 국내 회사 기사는 해외 소식이 이 회사에 미친 영향을 다룬다("엔비디아 'GPU 직접 소유' 선언…NHN 수혜 기대").
        && !(isKorean(symbol) && !name.symbols.some(isKorean)));
      if (!lead) continue;
      // "엔비디아, 브로드컴, 애플"처럼 쉼표로 나열한 제목.
      const bare = (piece: Span, span: Span) => !/[가-힣A-Za-z0-9]/.test((title.slice(piece.start, span.start) + title.slice(span.end, piece.end)).replace(TAGS, ''));
      const next = parts.slice(index + 1).find(piece => own.some(inside(piece)));
      const span = next && own.find(inside(next));
      return !(next && span && bare(part, lead) && bare(next, span));
    }
    return false;
  };
  const matches = (title: string) => !PHOTO_CREDIT.test(title) && (identity.hasTicker(title) || read(title.slice(0, TITLE_LIMIT)).own.length > 0);
  return {
    queries: identity.queries, matches, aboutOther,
    select(items) {
      const own = items.filter(item => !isPersonalPost(item.source) && matches(item.title));
      return byNewsRank(own.map(item => isTemplated(item) ? { ...item, templated: true as const } : aboutOther(item.title) ? { ...item, aboutOther: true as const } : item));
    },
  };
}
