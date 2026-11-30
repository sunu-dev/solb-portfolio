import { answerSentences } from './answerParagraphs';
import type { AssistantEvidence } from './assistantEvidence';

// These checks need an identifiable measure and a stated observation window. The
// publication date alone says nothing about when a price, sale or shipment changed.
const measures = [
  /수출액|수출(?:이|은)?\s*[\d,.]+\s*(?:억|조|만)?\s*(?:달러|원|弗)/,
  /수출\s*(?:물량|수량|중량)|수출량/,
  /매출(?:액)?/, /영업이익(?!률)/, /영업이익률/, /판매량|판매\s*수량/, /출하량|출하\s*물량/,
];
const priceMeasures = [
  /(?:메모리|반도체|D램|디램|낸드)\s*(?:칩\s*)?(?:가격|단가)/i,
  /원유\s*(?:가격|단가)|국제\s*유가/, /구리\s*(?:가격|단가)/, /철강\s*(?:가격|단가)/, /수출\s*단가/,
];
const qualifier = /(?:라면|이라면|다면|어떨|는지|인지|있을지|모르|수\s*없|못했|확인되지|확인해야|확인하려|예를\s*들|가령|가정|가능성|수\s*있|일\s*수)/;
const priceAttribution = /(?:가격|단가).{0,16}(?:상승|하락|상승분|강세|약세|올라|올랐|오르|내려|내렸|떨어).{0,40}(?:때문|덕분|으로|여파|영향|서|면서|끌어|밀어)/;
const multiplierWords: Record<string, number> = { 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const factorPattern = /(?:의\s*|(?:대비|보다|약|거의|대략)\s*)(?:약\s*|거의\s*|대략\s*)?(\d+(?:\.\d+)?|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*배/;
const growthPattern = /(\d+(?:\.\d+)?)\s*%\s*(?:가량|정도|나|가)?\s*(증가|늘|급증|상승|뛰|감소|줄|하락)/g;

type Window = { month: number; year?: number; from?: number; to?: number };
function windows(text: string): Window[] {
  // An isolated day may be a publication date. A month attached to a business metric is an observation.
  const pattern = /(?:(\d{4})년\s*)?(?<!\d)(1[0-2]|0?[1-9])월\s*(?:(\d{1,2})일?\s*(?:[~∼～–—-]|부터)\s*(\d{1,2})일|까지|(?=수출|매출|영업이익|판매|출하|메모리|반도체|D램|원유|구리|철강))/g;
  return Array.from(text.matchAll(pattern), ([, year, month, from, to]) =>
    ({ month: Number(month), ...(year && { year: Number(year) }), ...(from && { from: Number(from), to: Number(to) }) }));
}

function sameWindow(a: Window, b: Window) {
  return a.month === b.month && (!a.year || !b.year || a.year === b.year)
    && (!a.from || !b.from || a.from === b.from && a.to === b.to);
}

function collectedWindows(lines: string[]) {
  return lines.flatMap(windows);
}

function contradictsWindow(claim: Window[], available: Window[]) {
  return claim.length === 1 && available.length > 0 && !available.some(item => sameWindow(item, claim[0]));
}

function evidenceLines(sources: AssistantEvidence[]) {
  return sources.flatMap(source => [source.title, ...source.text.split(/\n+/).flatMap(answerSentences)]);
}

/** Catch an explicit contradiction in period, growth multiple or dated price attribution. Unknowns stay unknown. */
export function outlookComparisonIssue(report: Record<string, unknown>, lead: string, cited: AssistantEvidence[], reporting: AssistantEvidence[]) {
  const leadScope = windows(lead);
  const measuresInLead = measures.filter(measure => measure.test(lead));
  if (measuresInLead.length === 1) {
    const lines = evidenceLines(cited).filter(line => measuresInLead[0].test(line));
    if (contradictsWindow(leadScope, collectedWindows(lines))) return 'outlook_comparison';
    const factor = lead.match(factorPattern)?.[1];
    if (factor) {
      const expected = multiplierWords[factor] ?? Number(factor);
      const scoped = lines.filter(line => {
        const periods = windows(line);
        return !leadScope.length || periods.some(period => sameWindow(period, leadScope[0]));
      });
      const rates = scoped.flatMap(line => {
        // A list of businesses, bases or rates does not establish which percentage is ours.
        const percents = [...line.matchAll(/\d+(?:\.\d+)?\s*%/g)];
        const growth = [...line.matchAll(growthPattern)];
        if (percents.length !== 1 || growth.length !== 1) return [];
        const [, rate, change] = growth[0];
        return [1 + Number(rate) / 100 * (/감소|줄|하락/.test(change) ? -1 : 1)];
      });
      // 294.4% growth is about 3.94 times the old value. Round to the precision the answer used.
      const precision = factor.includes('.') ? factor.split('.')[1].length : 0;
      if (rates.length && !rates.some(rate => Number(rate.toFixed(precision)) === expected)) return 'outlook_comparison';
    }
  }

  const businessLines = evidenceLines(reporting);
  const sections = [report.currentStatus, ...(Array.isArray(report.keyAdvice) ? report.keyAdvice : []),
    ...(Array.isArray(report.assistantInsights) ? report.assistantInsights.map(claim => claim?.text) : [])];
  for (const section of sections) {
    if (typeof section !== 'string') continue;
    for (const sentence of answerSentences(section)) {
      if (!priceAttribution.test(sentence) || qualifier.test(sentence)) continue;
      const price = priceMeasures.find(measure => measure.test(sentence));
      if (!price) continue;
      const priceWindows = collectedWindows(businessLines.filter(line => price.test(line)));
      if (contradictsWindow(windows(sentence), priceWindows)) return 'outlook_comparison';
    }
  }
}
