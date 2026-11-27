import type { AssistantEvidencePacket } from './assistantEvidence';
import { assessAssistantNews, newsCompanyMatches } from './assistantNewsAssessment';

type Contributor = 'issuer' | 'market';

const market = /시장|지수|업종|코스피|코스닥|나스닥|S&P/i;
const issuer = /회사|기업|개별\s*종목|신규\s*계약|공급\s*계약|수주\s*소식/;
const rankedInfluence = /더\s*(?:(?:크게|많이)\s*(?:작용|영향|기여|반영)|(?:큰|강한)\s*(?:영향|요인)|(?:영향|기여도?|비중)(?:이|가|은|는)?\s*(?:컸|크))|(?:영향|기여도?|비중)(?:이|가|은|는)?\s*더\s*(?:컸|크)/;
const unresolved = /(?:는지|다고|라고).{0,25}(?:(?:알|가릴|확인할|단정할|판단할|볼|말할)\s*수(?:는|도|가)?\s*없|확인되지 않|(?:단정|판단|말)하기 어렵|근거(?:가|는)? 없)/;

// Infer only the direction of an explicit comparison of two contributors.
// Outperforming the index does not measure how much a contract contributed.
function largerContributor(sentence: string): Contributor | undefined {
  const index = sentence.indexOf('보다');
  if (index === -1 || !rankedInfluence.test(sentence) || unresolved.test(sentence)) return;
  if (!market.test(sentence) || !issuer.test(sentence)) return;
  const compared = sentence.slice(0, index);
  if (/(?:시장|지수|업종|코스피|코스닥|나스닥|S&P)(?:\s*(?:전체|흐름|움직임|요인|영향|분위기))*\s*$/i.test(compared)) return 'issuer';
  if (/(?:회사|기업|개별\s*종목|신규\s*계약|공급\s*계약|수주)(?:\s*(?:쪽|자체|소식|사건|요인|영향|이슈))*\s*$/.test(compared)) return 'market';
}

const sentences = (text: string) => text.split(/[.!?。\n]+/).map(part => part.trim()).filter(Boolean);

/** Scope: explicit Korean rankings of company and market contributions in a price explanation. */
export function unsupportedRelativeCause(report: Record<string, unknown>, packet?: AssistantEvidencePacket): boolean {
  if (!packet?.price || packet.symbol.startsWith('^')) return false;
  const conclusion = report.conclusion as { desc?: string } | undefined;
  const texts = [report.currentStatus, conclusion?.desc,
    ...(Array.isArray(report.keyAdvice) ? report.keyAdvice : []),
    ...(Array.isArray(report.assistantInsights) ? report.assistantInsights.map(item => item?.text) : []),
  ];
  const claims = texts.filter((item): item is string => typeof item === 'string').flatMap(sentences).map(largerContributor)
    .filter((claim): claim is Contributor => claim !== undefined);
  if (!claims.length) return false;

  const eligible = new Set(assessAssistantNews(packet).sourceIds);
  const supported = new Set<Contributor>();
  for (const source of packet.evidence) {
    if (!eligible.has(source.id) || !['article', 'publication'].includes(source.kind)) continue;
    // In a market wrap the attributed comparison must name the requested company in the same sentence.
    const companyStory = source.scope === 'company' && newsCompanyMatches(packet, source.title);
    for (const sentence of sentences(source.text)) {
      const contributor = largerContributor(sentence);
      if (contributor && (newsCompanyMatches(packet, sentence) || (companyStory && /당사|자사|이\s*(?:회사|종목)/.test(sentence)))) supported.add(contributor);
    }
  }
  return claims.some(claim => !supported.has(claim));
}
