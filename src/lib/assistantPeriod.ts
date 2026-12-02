import type { AssistantPeriod } from './assistantEvidence';
import { assistantCalendarWindow, type AssistantSessionReference } from './assistantSession';

// "지난주"·"지난달" are fixed calendar windows. "지난 한 주"·"지난 한 달" are the most recent sessions.
// "지지난주", "지난 주말", "지난 주가(과거 주가)", "주식·주주" are not last week.
const lastWeekWord = '(?<!지|저)(?:지난|저번)(?:주(?!말|식|주|간|일)|\\s+주(?!말|식|주|간|일|가))';
const lastMonthWord = '(?<!지|저)(?:지난|저번)\\s*달(?!력|러|리)';
const comparisonWindow = /^(?:(?:그럼|그러면)\s*)?(?:(?:최근|지난)\s*)?(일주일|(?:한|1)\s*주(?:일)?|5\s*거래일|20\s*거래일|(?:한|1)\s*(?:달|개월))(?:간|\s*동안)?\s*(?:에도|도|은|는)?\s*(?:그래(?:요)?|그랬(?:어|나요)|같(?:아|았어)(?:요)?)?[?？.!\s]*$/;
const calendarComparison = new RegExp(`^(?:(?:그럼|그러면)\\s*)?(${lastWeekWord}|${lastMonthWord})\\s*(?:에는|에도|엔|에|은|는|도)?\\s*(?:그래(?:요)?|그랬(?:어|나요)|같(?:아|았어)(?:요)?|어땠(?:어|나요)?(?:요)?)?[?？.!\\s]*$`);

export function priceComparisonWindow(text: string): AssistantPeriod | undefined {
  const window = text.trim().match(comparisonWindow)?.[1];
  if (window) return /달|개월|20/.test(window) ? '1m' : '5d';
  const calendar = text.trim().match(calendarComparison)?.[1];
  if (calendar) return /달/.test(calendar) ? '1m' : '5d';
}

const monthDuration = /(?:최근|지난)\s*(?:한|1)\s*(?:달|개월)|(?<![가-힣\d])(?:한|1)\s*(?:달|개월)\s*(?:동안|간|사이|내내)|(?<![가-힣\d])(?:한|1)\s*(?:달|개월)\s*전\s*(?:보다|대비|에\s*비해)|(?<!\d)20\s*거래일/;
// "며칠째"는 정해진 날이 아니라 최근 며칠의 흐름이다.
// "3일 연속", "이틀째" 같은 짧은 연속 움직임도 최근 5거래일 안에 있다.
const weekWindow = /일주일|(?:최근|지난)\s*(?:한|1)\s*주(?:일)?|(?<!\d)5\s*거래일|(?:최근|지난)\s*5\s*일|이번\s*주|요즘|요새|며칠\s*(?:째|연속|동안|간|사이|내내|새)|연일|(?<!\d)[1-5]\s*(?:거래)?일\s*(?:연속|째)|(?:이틀|사흘|나흘|닷새)\s*(?:연속|째)/;
const weekDuration = new RegExp(`${weekWindow.source}|(?<!\\d)5\\s*일\\s*(?:간|동안)|근황`);

export function mentionedPricePeriod(text: string): AssistantPeriod | undefined {
  const comparison = priceComparisonWindow(text);
  if (comparison) return comparison;
  if (monthDuration.test(text)) return '1m';
  if (weekDuration.test(text)) return '5d';
  if (/오늘|어제|최근\s*거래일/.test(text)) return '1d';
}

export interface PriceWindow {
  period: AssistantPeriod;
  reference: AssistantSessionReference;
}
const dayReference = (reference: AssistantSessionReference) => reference === 'latest' || reference === 'previous';

/** A past day or span that the price data cannot serve exactly (그저께, 11월 27일, 3개월, 올해 …). */
export interface UnsupportedPricePeriod {
  kind: 'day' | 'span';
  /** The words as the user meant them, without particles: "그저께", "11월 27일", "3개월". */
  label: string;
  index: number;
  /** Includes trailing particles such as "에는", "동안". */
  end: number;
  /** Calendar days before today in Korea, when the words name one. */
  daysAgo?: number;
  /** Korean calendar date, when the words name one. */
  day?: string;
  /** Approximate length in days of a span. */
  length?: number;
}

// A previous close used as a baseline ("전일 종가 대비") does not request yesterday's session.
const sessionWord = /어제|전날|전일|(?:직전|이전|전)\s*거래일|오늘|금일|지금|현재/g;
const baseline = /^\s*(?:의\s*)?(?:종가\s*(?:대비|보다|와|랑)|대비|보다)/;
const durationWord = new RegExp(`${monthDuration.source}|${weekWindow.source}`, 'g');
const calendarWord = new RegExp(`${lastWeekWord}|${lastMonthWord}`, 'g');
// "11월에 왜 떨어졌어?" names a month. "12월 10일", "10월물", "3월 결산"은 달 이름만 쓴 것이 아니다.
const monthName = /(?<![\d.\/-])(1[0-2]|[1-9])\s*월(?!\s*\d)(?!물|말|초|분|결산|요일|급|세|간)/g;
const compareTo = /^\s*(?:보다|대비|에\s*비해|과\s*비교|와\s*비교)/;
const since = /^\s*(?:에\s*)?부터/;
const tail = /^(?:\s*(?:동안|사이|내내|넘게|연속|들어서?)|간|째)?(?:에는|에도|에선|에서|에|엔|은|는|도|부터|까지|쯤|께|경|의)?/;
// The user's own purchase or holding ("3개월 전에 샀는데", "1년째 물려 있는데") dates the purchase, not a price window.
// "외국인이 샀는데", "자사주 매입" are someone else's trades and keep the window.
const ownPurchase = /(?:^|[\s에])(?:샀|사서|사\s*둔|사\s*놓|사들|매수(?!세|\s*의견|\s*추천|\s*신호)|매입|들어갔|들어간|넣은|넣었|투자한|투자했|투자\s*시작|담은|담았|물렸|물려|보유|들고\s*있|갖고\s*있|가지고\s*있|산(?=\s|$|거|건|게|것|뒤|후|다음|주식|종목))/;
const otherBuyer = /외국인|기관|개인(?!적)|연기금|국민연금|투자자|세력|큰손|회사|자사주|대주주|펀드|공매도/;
// "작년 4분기 실적", "올해 FOMC", "6개월 보호예수" — business or macro figures, not a price window.
const business = /실적|매출|이익|영업|적자|흑자|배당|가이던스|분기|상반기|하반기|반기|금리|국채|채권|만기|물가|고용|보호예수|선행|현금\s*흐름|수출|판매|생산|성장|목표|계획|공시|증자|감자|상장|(?<![A-Za-z])(?:FOMC|CPI|PCE|GDP|PER|PBR|EPS|ROE|IPO)(?![A-Za-z])/i;
const priceMove = /올랐|오른|올라|내렸|내린|내려|떨어|하락|상승|급등|급락|폭등|폭락|반등|빠졌|빠진|빠지|빠져|밀렸|밀리|움직|주가|가격|시세|수익률|등락/;
// "25일에 실적 발표하는데"는 앞으로의 일정이다.
const futureCue = /(?:오를|내릴|떨어질|빠질|갈|될|할|살|팔)까|다음\s*(?:주|달|날|해|분기)|내년|내일|모레|앞으로|예정|전망|예상|어떨\s*것|어떻게\s*될|발표(?:하는데|한다는데|한대|할|된다|되는데|를\s*앞두|가\s*있)|앞두고|열리는데|나오는데/;
// The time words frame the asked move directly: "[종목] 3개월 동안 왜 떨어졌어?", "올해 주가 왜 이렇게 빠졌어?".
// At most one subject word may stand between; any other event or clause sends the question to the server.
const adverb = '(?:왜|어째서|얼마나|이렇게|그렇게|저렇게|이리|계속|많이|크게|좀|조금|갑자기|확|쭉|또)';
const directFrame = new RegExp(`^\\s*(?:(?:보다|대비|에\\s*비해)\\s*)?(?:${adverb}\\s+)*(?:((?!주가|주식|가격|시세|지수|수익률|등락률)[^\\s?？.!,]{1,20})\\s+)?(?:(?:주가|주식|가격|시세|지수|수익률|등락률)(?:이|가|은|는|도|의)?\\s*)?((?:${adverb}\\s*)*)`
  + '(올랐|오른|올라|오르|내렸|내린|내려|내리|떨어|하락|상승|급등|급락|폭등|폭락|반등|빠졌|빠진|빠지|빠져|밀렸|밀린|밀리|밀려|움직|뛰었|뛴|어땠|어떻게\\s*(?:됐|움직|흘러|변했)|(?<=왜\\s*)(?:이래|그래|이러|그러))(.*)$');
const connective = /는데|은데|인데|지만|니까|서\s|어서|아서|져서|해서|면서|더니|길래|고\s/;
const subjectEnding = /(?:데|고|서|면|지만|니까|며|다가|게|요|어|아|해|돼|다|지|까|야|했|됐|있|없|었|았|던|을|를)$/;
const sentenceOf = (text: string, index: number) => {
  const start = Math.max(0, ...[...text.slice(0, index).matchAll(/[.?!？。\n]/g)].map(match => match.index + 1));
  const stop = text.slice(index).search(/[.?!？。\n]/);
  return { start, end: stop < 0 ? text.length : index + stop + 1 };
};
const koreanCount: Record<string, number> = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열두: 12, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 이레: 7, 열흘: 10, 보름: 15 };
const count = (value: string) => Number(value) || koreanCount[value.replace(/\s+/g, '')];
const unitDays = (unit: string) => /주/.test(unit) ? 7 : /달|개월/.test(unit) ? 30 : /년|해/.test(unit) ? 365 : 1;
const weekdays = ['일', '월', '화', '수', '목', '금', '토'];

/** A date that is still ahead (an event schedule) or cannot be told apart from today. */
type Reading = Partial<UnsupportedPricePeriod> & { label?: string; future?: true };
type Rule = { kind: 'day' | 'span'; pattern: RegExp; read: (match: RegExpMatchArray, today: string) => Reading };
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
const between = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400_000);
const pad = (value: number) => String(value).padStart(2, '0');
function namedDate(today: string, month: number, date: number, year?: number, showYear = year !== undefined): Reading | undefined {
  const label = `${showYear ? `${year}년 ` : ''}${month}월 ${date}일`;
  const thisYear = Number(today.slice(0, 4));
  const make = (value: number) => `${value}-${pad(month)}-${pad(date)}`;
  if (new Date(`${make(year ?? thisYear)}T12:00:00Z`).toISOString().slice(0, 10) !== make(year ?? thisYear)) return undefined;
  if (year !== undefined) return make(year) > today ? { label, future: true } : { day: make(year), daysAgo: between(make(year), today), label };
  // 두 달 안에 올 날은 앞으로의 일정이다("12월에 묻는 1월 15일"). 그보다 먼 날은 지난해로 읽는다.
  const current = make(thisYear), next = make(thisYear + 1);
  if (current > today) return between(today, current) <= 62 ? { label, future: true } : { day: make(thisYear - 1), daysAgo: between(make(thisYear - 1), today), label };
  if (between(today, next) <= 62) return { label, future: true };
  return { day: current, daysAgo: between(current, today), label };
}
const rules: Rule[] = [
  { kind: 'day', pattern: /(?<![가-힣])(?:(?:엊)?그저께|엊그제|그제(?!서|야|품))/g, read: match => ({ daysAgo: /엊그제/.test(match[0]) ? undefined : 2 }) },
  // "3일 전", "두 달 전", "이틀 전", "며칠 전". "한 달 전보다"는 아래 기간(최근 한 달)으로 읽는다.
  { kind: 'day', pattern: /(?<![가-힣\d])(?:(\d{1,3}|한|두|세|네)\s*(일|주|달|개월|해|년)|(이틀|사흘|나흘|닷새|엿새|이레|열흘|보름|며칠))\s*(?:전|앞서)(?!\s*거래일)/g,
    read: match => ({ daysAgo: match[3] ? koreanCount[match[3]] : count(match[1]) * unitDays(match[2]) }) },
  { kind: 'day', pattern: /(?<!매)(?:(지난|저번|이번)\s*주\s*|(지난|저번)\s*)?([월화수목금토일])요일/g,
    read: (match, today) => {
      const weekday = weekdays.indexOf(match[3]), todayWeekday = new Date(`${today}T12:00:00Z`).getUTCDay();
      const monday = shift(today, -((todayWeekday + 6) % 7));
      if (match[1]) {
        const daysAgo = between(shift(monday, (match[1] === '이번' ? 0 : -7) + (weekday + 6) % 7), today);
        return daysAgo >= 0 ? { daysAgo } : { future: true };
      }
      // 오늘과 같은 요일만 말하면 오늘인지 지난주인지 알 수 없다.
      const daysAgo = (todayWeekday - weekday + 7) % 7;
      return daysAgo ? { daysAgo } : { future: true };
    } },
  { kind: 'day', pattern: /(?<!\d)(?:(20\d{2})\s*년\s*)?(1[0-2]|0?[1-9])\s*월\s*(3[01]|[12]\d|0?[1-9])\s*일(?!\s*(?:간|동안|째|연속))/g,
    read: (match, today) => namedDate(today, Number(match[2]), Number(match[3]), match[1] ? Number(match[1]) : undefined) ?? {} },
  { kind: 'day', pattern: /(?<![\d./-])(20\d{2})[-.](1[0-2]|0?[1-9])[-.](3[01]|[12]\d|0?[1-9])(?![\d])/g,
    read: (match, today) => namedDate(today, Number(match[2]), Number(match[3]), Number(match[1])) ?? {} },
  // "1/4 빠졌어", "1/2 토막"은 분수다. 분자가 더 작은 한 자리 분모는 날짜로 읽지 않는다.
  { kind: 'day', pattern: /(?<![\d./-])(?!([1-9])\s*\/\s*(?:[2-9]|10)(?![\d]))(1[0-2]|0?[1-9])\s*\/\s*(3[01]|[12]\d|0?[1-9])(?![\d/%])(?!\s*(?:로|배|이|가|만|정도|씩|분|확률|토막|수준|이하|이상|가량))/g,
    read: (match, today) => namedDate(today, Number(match[2]), Number(match[3])) ?? {} },
  { kind: 'day', pattern: /(?<![\d가-힣/])(3[01]|[12]\d|[1-9])\s*일(?=에|날)/g,
    read: (match, today) => {
      // 이번 달의 아직 오지 않은 날은 일정이다. 지난달로 바꾸지 않는다.
      const date = Number(match[1]), [year, month] = today.split('-').map(Number);
      const day = `${year}-${pad(month)}-${pad(date)}`;
      if (new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) !== day || day > today) return { label: `${date}일`, future: true };
      return { day, daysAgo: between(day, today), label: `${month}월 ${date}일` };
    } },
  { kind: 'span', pattern: /(?<!\d)(?:(?:최근|지난)\s*([2-9]|1\d|두|세|네)\s*주(?:일)?|([2-9]|1\d|두|세|네)\s*주(?:일)?(?=\s*(?:동안|간|사이|내내|째|넘게|연속)))/g, read: match => ({ length: count(match[1] ?? match[2]) * 7 }) },
  { kind: 'span', pattern: /보름/g, read: () => ({ length: 15 }) },
  { kind: 'span', pattern: /(?:(?:최근|지난)\s*|(?<![가-힣\d]))([2-9]|1[0-2]|두|세|석|네|넉|다섯|여섯|일곱|여덟|아홉|열두|열)\s*(?:개월|달)(?!력|러|리)(?!\s*(?:만|래|물|선행|연속|최고|최저|신고|신저|보호예수|짜리))/g, read: match => ({ length: count(match[1]) * 30 }) },
  // "10년물 금리", "5년 만기", "3년 만에 최고", "1년 최고가", "2년 연속 적자"의 햇수는 기간 질문이 아니다.
  { kind: 'span', pattern: /(?:(?:최근|지난)\s*)?(?:(?<!\d)(\d{1,2})\s*년(?!\s*(?:\d|만|래|생|차|도|물|짜리|선행|연속|최고|최저|신고|신저|보호예수))|(?<![가-힣])한\s*해\s*(?=동안|간|사이|내내)|(?<![가-힣])일\s*년\s*(?=동안|간|사이|내내)|(?<![가-힣])반\s*년|(?<![가-힣])반년)/g,
    read: match => ({ length: /반/.test(match[0]) ? 182 : (Number(match[1]) || 1) * 365 }) },
  { kind: 'span', pattern: /(?<![가-힣])(?:올해|올\s*들어|금년|연초|작년|재작년|이번\s*달|이달|당월|지지난\s*(?:주|달)|저저번\s*(?:주|달))|(?<![가-힣])지난\s*해(?=$|[\s,.?!]|에|는|도|보다|대비|부터|까지|와|과|의)/g,
    read: match => ({ length: /주/.test(match[0]) ? 7 : /달|당월/.test(match[0]) ? 30 : 365 }) },
  { kind: 'span', pattern: /(?:(?:최근|지난)\s*)?(?:(?<!\d)([1-46-9]|[1-9]\d)\s*일(?=\s*(?:동안|간|사이|내내|째|연속))|(이틀|사흘|나흘)(?=\s*(?:동안|간|사이|내내|째|연속)))/g,
    read: match => ({ length: count(match[1] ?? match[2]) }) },
  { kind: 'span', pattern: /(?<!\d)(?!(?:1|5|20)\s*거래일)(\d{1,3})\s*거래일/g, read: match => ({ length: Number(match[1]) }) },
];

interface Marker { index: number; end: number; window?: PriceWindow; unsupported?: UnsupportedPricePeriod; future?: string }
const seoulDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const recent = (daysAgo: number | undefined): PriceWindow | undefined =>
  daysAgo === undefined ? undefined : daysAgo <= 6 ? { period: '5d', reference: 'latest' } : daysAgo <= 31 ? { period: '1m', reference: 'latest' } : undefined;

function priceMarkers(text: string, now: number): { markers: Marker[]; mentions: string[] } {
  const markers: Marker[] = [];
  const mentions: string[] = [];
  const sentence = (index: number) => { const bounds = sentenceOf(text, index); return { ...bounds, words: text.slice(bounds.start, bounds.end) }; };
  // The user's own purchase after the time words, or a business figure without any price words.
  const describesOther = (index: number, end: number) => {
    const { end: stop, words } = sentence(index);
    const after = text.slice(end, stop), bought = after.match(ownPurchase);
    return !!bought && !otherBuyer.test(after.slice(0, bought.index! + bought[0].length)) || business.test(words) && !priceMove.test(words);
  };
  for (const match of text.matchAll(sessionWord)) {
    const rest = text.slice(match.index + match[0].length);
    // "지금까지"는 기간의 끝이다. "오늘 기준으로 최근 한 달"의 오늘은 기준일이다.
    if (baseline.test(rest) || /^\s*기준(?:으로)?\s*(?:최근|지난|이번|올해|작년|\d|한|두|세)/.test(rest) || /^\s*까지/.test(rest) && /지금|현재/.test(match[0])) continue;
    markers.push({ index: match.index, end: match.index + match[0].length, window: { period: '1d', reference: /오늘|금일|지금|현재/.test(match[0]) ? 'latest' : 'previous' } });
  }
  for (const match of text.matchAll(durationWord)) {
    markers.push({ index: match.index, end: match.index + match[0].length, window: { period: /달|개월|20/.test(match[0]) ? '1m' : '5d', reference: 'latest' } });
  }
  const today = seoulDay(now), thisMonth = Number(today.slice(5, 7));
  const calendar = (index: number, length: number, month: boolean, label: string) => {
    const end = index + length, rest = text.slice(end);
    if (describesOther(index, end)) { mentions.push(label); return; }
    // "지난주부터 계속", "지난주보다"는 그때부터 지금까지의 흐름이다.
    markers.push({ index, end, window: compareTo.test(rest) || since.test(rest)
      ? { period: month ? '1m' : '5d', reference: 'latest' } : { period: month ? '1m' : '5d', reference: month ? 'lastMonth' : 'lastWeek' } });
  };
  for (const match of text.matchAll(calendarWord)) calendar(match.index, match[0].length, /달/.test(match[0]), match[0].replace(/\s+/g, ''));
  for (const match of text.matchAll(monthName)) {
    const month = Number(match[1]), ago = (thisMonth - month + 12) % 12, ahead = (month - thisMonth + 12) % 12;
    const label = `${month}월`;
    if (ahead >= 1 && ahead <= 2) { markers.push({ index: match.index, end: match.index + match[0].length, future: label }); continue; }
    // 바로 앞 달은 지난달과 같다. 이번 달이나 그보다 앞선 달은 아래에서 직접 묻는 말인지 본다.
    if (ago === 1 && !/작년|지난해|재작년/.test(text.slice(Math.max(0, match.index - 6), match.index))) { calendar(match.index, match[0].length, true, label); continue; }
    const rest = text.slice(match.index + match[0].length), suffix = rest.match(tail)?.[0] ?? '';
    markers.push({ index: match.index, end: match.index + match[0].length + suffix.length, unsupported: { kind: 'span', label, index: match.index,
      end: match.index + match[0].length + suffix.length, length: 30 } });
  }
  for (const rule of rules) for (const match of text.matchAll(rule.pattern)) {
    const core = match.index + match[0].length;
    const rest = text.slice(core), suffix = rest.match(tail)?.[0] ?? '';
    const read = rule.read(match, today);
    const label = read.label ?? match[0].replace(/\s+/g, ' ').trim();
    const end = core + suffix.length;
    if (read.future) { markers.push({ index: match.index, end, future: label }); continue; }
    const daysAgo = Number.isFinite(read.daysAgo) ? read.daysAgo : undefined;
    // "월요일부터 계속", "3일 전부터"는 그날부터 지금까지의 흐름이다.
    const from = rule.kind === 'day' && /부터$/.test(suffix) ? recent(daysAgo) : undefined;
    if (from) { markers.push({ index: match.index, end, window: from }); continue; }
    markers.push({ index: match.index, end, unsupported: { kind: rule.kind, label, index: match.index, end,
      ...(daysAgo !== undefined ? { daysAgo, day: read.day ?? shift(today, -daysAgo) } : {}), ...(Number.isFinite(read.length) && read.length ? { length: read.length } : {}) } });
  }
  // Keep the longest reading of overlapping words: "지난주 금요일" is one day, "한 달 전보다" is a month, "3일 연속" is the recent week.
  const kept = markers.sort((a, b) => (b.end - b.index) - (a.end - a.index) || Number(!!a.unsupported) - Number(!!b.unsupported))
    .filter((marker, index, all) => !all.slice(0, index).some(other => marker.index < other.end && other.index < marker.end));
  const active = kept.filter(marker => {
    if (marker.future) { mentions.push(marker.future); return false; }
    if (!marker.unsupported) return true;
    // Answer on screen only when the time words frame the asked move. Anything else goes to the server with the words noted.
    const { end: stop, words } = sentence(marker.index);
    const frame = text.slice(marker.unsupported.end, stop).match(directFrame);
    const subject = frame?.[1];
    const direct = !!frame && !futureCue.test(words) && !connective.test(frame[3] + frame[4])
      && (!subject || !subjectEnding.test(subject) && !business.test(subject) && !ownPurchase.test(` ${subject}`) && !priceMove.test(subject));
    if (!direct) mentions.push(marker.unsupported.label);
    return direct;
  });
  return { markers: active.sort((a, b) => a.index - b.index), mentions: [...new Set(mentions)] };
}

export function questionPriceWindows(text: string, now = Date.now()) {
  const { markers, mentions } = priceMarkers(text, now);
  const clauses = markers.map((marker, index) => ({ ...marker, text: text.slice(marker.index, markers[index + 1]?.index) }));
  // "어제 올랐는데 오늘 왜 내려?" asks for today's catalyst. The other day's
  // price is context. Keep the price and article searches on the same clause.
  const first = clauses.find(clause => /왜|이유|원인|때문|어째서/.test(clause.text)) ?? clauses[0];
  const unused = (used?: Marker) => [...mentions, ...clauses.filter(clause => clause.unsupported && clause !== used).map(clause => clause.unsupported!.label)];
  if (first?.unsupported) return { primary: undefined, other: undefined, unsupported: first.unsupported, mentions: [...new Set(unused(first))] };
  const primary = first && { ...first.window!, text: first.text };
  // A calendar week or month is never paired with a single session.
  const other = primary && dayReference(primary.reference) ? clauses.find(clause => clause.window && dayReference(clause.window.reference)
    && (clause.window.period !== primary.period || clause.window.reference !== primary.reference)) : undefined;
  return { primary, other: other && { ...other.window!, text: other.text }, unsupported: undefined, mentions: [...new Set(unused())] };
}

/** Time words in the question that the price window does not cover: a purchase date, an event day, a span Joobi cannot price. */
export function questionPeriodMentions(text: string, now = Date.now()) {
  return questionPriceWindows(text, now).mentions;
}

/** Periods Joobi can answer, in the order offered for an unsupported question. */
export type AssistantPeriodChoice = 'today' | 'yesterday' | '5d' | 'lastWeek' | '1m';
const choicePhrase: Record<AssistantPeriodChoice, string> = { today: '오늘', yesterday: '어제', '5d': '최근 5거래일 동안', lastWeek: '지난주에', '1m': '최근 한 달 동안' };
const comparePhrase: Record<AssistantPeriodChoice, string> = { today: '어제', yesterday: '어제', '5d': '일주일 전', lastWeek: '지난주', '1m': '한 달 전' };

export function assistantPeriodChoices(period: UnsupportedPricePeriod, now = Date.now()): AssistantPeriodChoice[] {
  const choices: AssistantPeriodChoice[] = [];
  if (period.kind === 'day') {
    const { daysAgo, day } = period;
    const week = assistantCalendarWindow('lastWeek', now);
    const inLastWeek = !!day && day >= week.fromDay && day <= week.throughDay;
    if (daysAgo === undefined) choices.push('5d', 'lastWeek');
    else if (daysAgo <= 0) choices.push('today');
    else if (daysAgo === 1) choices.push('yesterday', '5d');
    else if (inLastWeek) choices.push('lastWeek', daysAgo <= 6 ? '5d' : '1m');
    else if (daysAgo <= 6) choices.push('5d', ...(daysAgo <= 3 ? ['yesterday' as const] : []));
    else choices.push('1m');
  } else {
    const length = period.length ?? 30;
    if (length <= 3) choices.push('5d', 'yesterday');
    else if (length <= 21) choices.push('5d', '1m');
    else if (length <= 31) choices.push('1m', '5d');
    else choices.push('1m');
  }
  return [...new Set(choices)].slice(0, 2);
}

/** The same question with the unsupported words replaced by a supported period. */
export function questionWithPeriod(text: string, period: UnsupportedPricePeriod, choice: AssistantPeriodChoice) {
  const rest = text.slice(period.end);
  const phrase = compareTo.test(rest) ? comparePhrase[choice] : choicePhrase[choice];
  // "3일 전보다" keeps its attached particle; other words stay separated as written.
  return `${text.slice(0, period.index)}${phrase}${/^[\s?？.!,]|^$/.test(rest) || compareTo.test(rest) ? '' : ' '}${rest}`.replace(/\s{2,}/g, ' ').trim();
}

/** Answer on screen, without a request or a used question, when the period cannot be served exactly. */
export function assistantUnsupportedPeriodReply(text: string, now = Date.now()) {
  const period = questionPriceWindows(text, now).unsupported;
  if (!period) return null;
  // "어제랑 그저께"에 다시 "어제"를 권하지 않는다.
  const asked = { today: /오늘/, yesterday: /어제|전날/, lastWeek: new RegExp(lastWeekWord), '5d': /5\s*거래일/, '1m': /한\s*달/ } as const;
  const choices = assistantPeriodChoices(period, now).filter(choice => !asked[choice].test(text.slice(0, period.index) + text.slice(period.end)));
  const opening = period.kind === 'day'
    ? `${period.label} 하루만 따로 떼어 보는 건 아직 못 해요.`
    : `${period.label} 전체 흐름을 한 번에 보는 건 아직 못 해요.`;
  return {
    reply: `${opening}\n\n주비는 오늘, 어제, 최근 5거래일, 지난주, 최근 한 달의 주가 움직임을 설명할 수 있어요. 아래에서 가까운 기간을 골라 이어서 물어보세요.`,
    followUps: [...new Set(choices.map(choice => questionWithPeriod(text, period, choice)))],
  };
}
