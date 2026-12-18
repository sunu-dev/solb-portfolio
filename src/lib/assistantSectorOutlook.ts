import type { AssistantIndustry } from './assistantEvidence';
import { assistantIntent, assistantPrincipleQuestion } from './assistantIntent';
import { priceComparisonWindow } from './assistantPeriod';

/** Only complete, single-line questions can label the optional explanation. */
export function isOutlookDetailQuestion(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim() && value.length >= 4 && value.length <= 60
    && /[?？]$/.test(value) && !/[\r\n\t<>\[\]{}]|https?:|www\.|\b[APNMDFRE]\d+\b/i.test(value)
    && Array.from(value).every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127);
}

/** Shared with the transcript. The caller also checks that the resolved subject is an industry. */
export function isSectorOutlookText(text: string) {
  const words = text.replace(/\s+/g, '');
  if (assistantIntent(text) !== 'explain' || assistantPrincipleQuestion(text)
    || /무슨뜻|뜻이|뜻인가|정의|차이|비교|대비|왜|이유|원인|때문|만약|어떻게만드|취업|진로|직업/.test(words)) return false;
  return /전망|어떨(?:거|것|까|지)|어떻게(?:될|보[나세여]|봐|생각)|어찌될|(?:오를|내릴|괜찮을)까/.test(words)
    || /(?:앞으로|향후|내일|다음(?:주|달|분기)|올해|내년|장기적|단기적).*(?:어때|어떤|어떻|괜찮|좋을|나을|나빠질|오를까|내릴까)/.test(words);
}

/** Carry a previous sector through "그럼 다음 주엔 어떨까?", but not "은행은 어떨까?". */
export function continuesSectorOutlook(text: string) {
  return /^(?:그럼|그러면|그렇다면|이쪽|그쪽|이업종|그업종|이분야|국내|한국|미국|앞으로|향후|이후|단기적|장기적|단기|장기|내일|다음(?:주|달|분기)|올해|내년|주가|흐름|분위기|상황|은|는|이|가|도|엔|에|으로|로|좀|,)*(?:전망|어떨|어떻|어때|어떤|괜찮|좋을|나을|나빠질|오를까|내릴까|어찌될)/.test(text.replace(/\s+/g, ''));
}

/** A request for observed prices can be answered from the exchange observations alone. */
export function asksOnlySectorPrices(text: string) {
  if (assistantIntent(text) !== 'explain' || assistantPrincipleQuestion(text) || isSectorOutlookText(text)) return false;
  const words = text.replace(/\s+/g, '');
  return /주가|가격|시세|등락|수익률|움직였|올랐|내렸|하락했|상승했/.test(words)
    && !/왜|어째서|이유|원인|때문|배경|영향|무슨일|어떤일|뉴스|기사|보도|소식|실적|발표|공시|전망|예상|내일|앞으로|향후|다음주|뜻|무엇|뭐야|정의|얼마나갈|언제까지/.test(words);
}

/** "그럼 어제 주가는?" continues the sector, while "그럼 은행 주가는?" names a new subject. */
export function continuesSectorDiscussion(text: string) {
  if (priceComparisonWindow(text)) return true;
  if (isSectorOutlookText(text)) return continuesSectorOutlook(text);
  const words = text.trim().replace(/\s+/g, '').replace(/^(?:그럼|그러면|그렇다면|이번엔|이번에는)[,，]?/, '');
  const subject = words.replace(/^(?:(?:최근|지난)?(?:(?:5|20)거래일|일주일|한주|한달|거래일)|직전거래일|어제|오늘|전날|요즘|지금|당시|최근|이번주)(?:동안|에는|에도|도|에|엔|간|은|는)?/, '');
  // Explicitly identify a continuation. An unknown new noun ("은행 어때?") has no sector mapping.
  return /^(?:그(?:게|건|거|말|뜻|영향|때|날|업종|쪽|걸|렇게|래)|이(?:게|건|거|말|업종|쪽)|나한테|내게|같은|왜|어떤|어떻|무슨|뭐|얼마|언제|누가|쉽게|예시|다음|비교|더|먼저|앞으로|전망|수익률|주가|가격|시세|등락|많이|올랐|내렸|하락했|상승했|움직였|[?!？.]*$)/.test(subject);
}

export function mentionedIndustries(text: string): AssistantIndustry[] {
  const focus: AssistantIndustry[] = [];
  // An industry may be the subject of a status question even without a direction verb.
  const chipSubject = /(?:^|[\s,?]|한국|국내|미국)반도체(?:은|는|가|도|만|의|를|쪽|주|업종|섹터|기업|회사|전망|\s|$)/.test(text)
    && !/반도체(?:가|는|란)?\s*(?:뭐(?:야|예요)|무슨\s*뜻|무엇|어떻게\s*만)/.test(text)
    && (isSectorOutlookText(text) || /어때|어떤|흐름|상황|분위기|밀리|밀려|밀렸|뛰|움직|힘을\s*못|떨어|내려|하락|급락|올라|오르|상승|반등|빠지|빠졌|(?:는|도)[?!？.\s]*$/.test(text));
  if (chipSubject || /반도체\s*(?:주|업종|섹터|기업|회사)|\b(?:semiconductor|chip)\s+(?:stocks|sector|companies)\b/i.test(text)) focus.push('semiconductors');
  if (/기술주|기술\s*업종|정보기술\s*(?:주|업종)|\bIT\s*(?:주|업종)|\b(?:tech|technology)\s+(?:stocks|sector|companies)\b/i.test(text)) focus.push('technology');
  return focus;
}
