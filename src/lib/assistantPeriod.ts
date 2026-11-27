import type { AssistantPeriod } from './assistantEvidence';

const comparisonWindow = /^(?:(?:그럼|그러면)\s*)?(?:(?:최근|지난)\s*)?(일주일|(?:한|1)\s*주(?:일)?|5\s*거래일|20\s*거래일|(?:한|1)\s*(?:달|개월))(?:간|\s*동안)?\s*(?:에도|도|은|는)?\s*(?:그래(?:요)?|그랬(?:어|나요)|같(?:아|았어)(?:요)?)?[?？.!\s]*$/;

export function priceComparisonWindow(text: string): AssistantPeriod | undefined {
  const window = text.trim().match(comparisonWindow)?.[1];
  if (window) return /달|개월|20/.test(window) ? '1m' : '5d';
}

export function mentionedPricePeriod(text: string): AssistantPeriod | undefined {
  const comparison = priceComparisonWindow(text);
  if (comparison) return comparison;
  if (/최근\s*(?:한|1)\s*(?:달|개월)|(?<!\d)20\s*거래일/.test(text)) return '1m';
  if (/일주일|(?:최근|지난)\s*(?:한|1)\s*주(?:일)?|(?<!\d)5\s*거래일|(?:최근|지난)\s*5\s*일|5\s*일\s*(?:간|동안)|이번\s*주|요즘|요새|근황/.test(text)) return '5d';
  if (/오늘|어제|최근\s*거래일/.test(text)) return '1d';
}

export interface PriceWindow {
  period: AssistantPeriod;
  reference: 'previous' | 'latest';
}

// A previous close used as a baseline ("전일 종가 대비") does not request yesterday's session.
const sessionWord = /어제|전날|전일|(?:직전|이전|전)\s*거래일|오늘|금일|지금|현재/g;
const baseline = /^\s*(?:의\s*)?(?:종가\s*(?:대비|보다|와|랑)|대비|보다)/;
const durationWord = /최근\s*(?:한|1)\s*(?:달|개월)|(?<!\d)20\s*거래일|일주일|(?:최근|지난)\s*(?:한|1)\s*주(?:일)?|(?<!\d)5\s*거래일|(?:최근|지난)\s*5\s*일|이번\s*주|요즘|요새/g;

export function questionPriceWindows(text: string) {
  const markers: { index: number; window: PriceWindow }[] = [];
  for (const match of text.matchAll(sessionWord)) {
    const tail = text.slice(match.index + match[0].length);
    if (baseline.test(tail) || /^\s*기준(?:으로)?\s*(?:최근|지난|이번)/.test(tail)) continue;
    markers.push({ index: match.index, window: { period: '1d', reference: /오늘|금일|지금|현재/.test(match[0]) ? 'latest' : 'previous' } });
  }
  for (const match of text.matchAll(durationWord)) {
    markers.push({ index: match.index, window: { period: /달|개월|20/.test(match[0]) ? '1m' : '5d', reference: 'latest' } });
  }
  markers.sort((a, b) => a.index - b.index);
  const clauses = markers.map((marker, index) => ({
    ...marker.window, text: text.slice(marker.index, markers[index + 1]?.index),
  }));
  // "어제 올랐는데 오늘 왜 내려?" asks for today's catalyst. The other day's
  // price is context. Keep the price and article searches on the same clause.
  const primary = clauses.find(clause => /왜|이유|원인|때문|어째서/.test(clause.text)) ?? clauses[0];
  const other = clauses.find(clause => clause.period !== primary?.period || clause.reference !== primary.reference);
  return { primary, other };
}
