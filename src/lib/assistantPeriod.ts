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
