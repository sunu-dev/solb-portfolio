import { answerSentences, withoutQuestionHeading } from './answerParagraphs';
import { sourceDay, sourceUrl } from './joobiCitation';
import type { AssistantEvidencePacket, AssistantInsight } from './assistantEvidence';
import type { ConversationAnswer } from './joobiConversation';

export interface OutlookSource {
  kind: 'article' | 'publication';
  title: string;
  url: string;
  publisher: string;
  day?: string;
}
export interface OutlookOpening { text: string; sources: OutlookSource[] }

/** The visible opening may cite a source only if the complete first sentence carries that citation. */
export function outlookOpening(answer: ConversationAnswer): OutlookOpening | undefined {
  if (answer.local || answer.symbol !== 'GENERAL' || answer.pricePreview?.otherWindow) return;
  const first = answerSentences(withoutQuestionHeading(answer.currentStatus, answer.question))[0];
  if (!first) return;
  const packet = answer.assistantEvidence;
  if (!packet) return answer.savedOutlookOpening?.text === first ? answer.savedOutlookOpening : undefined;
  if (!packet.sectorOutlook || !packet.industryFocus?.length || packet.otherWindow || packet.latestPrice || packet.companyResearch
    || !Array.isArray(packet.evidence) || !Array.isArray(answer.assistantInsights)
    || !(answer.market === 'kr' ? ['^KS11', '^KQ11'] : answer.market === 'us' ? ['^GSPC', '^IXIC'] : []).includes(packet.symbol)) return;
  const matching = answer.assistantInsights.filter(claim => typeof claim?.text === 'string' && claim.text.trim() === first);
  if (matching.length !== 1 || matching[0].kind !== 'observation') return;
  const sources = outlookSources(packet, matching[0]);
  if (sources) return { text: first, sources };
}

function outlookSources(packet: AssistantEvidencePacket, insight: AssistantInsight): OutlookSource[] | undefined {
  const ids = insight.evidenceIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 3 || ids.some(id => typeof id !== 'string' || !id.trim())) return;
  const sources: OutlookSource[] = [];
  for (const id of new Set(ids)) {
    const hits = packet.evidence.filter(source => source?.id === id);
    const [source] = hits;
    if (hits.length !== 1 || typeof source.title !== 'string' || !source.title.trim()
      || typeof source.publisher !== 'string' || !source.publisher.trim() || (source.kind !== 'article' && source.kind !== 'publication')) return;
    const url = sourceUrl(source.url);
    if (!url) return;
    if (!sources.some(item => item.url === url && item.title === source.title)) {
      sources.push({ kind: source.kind, title: source.title, url, publisher: source.publisher, day: sourceDay(source.publishedAt, packet.symbol) });
    }
  }
  return sources;
}

/** Compare the whole reported share, including both values, periods, subject and direction. */
export function repeatsReportedShare(sentence: string, observation: string, publishers?: string[]) {
  const relayed = /^(.{1,40}?)(?:은|는)\s+(.+)다고\s+(?:전했어요|밝혔어요|보도했어요)\.$/.exec(observation);
  if (!relayed || (publishers && !publishers.includes(relayed[1]))) return false;
  const proposition = (text: string) => text
    .replace(/(\d{1,2}월까지)\s*누적\s*기준/g, '$1')
    .replace(/(\S+?)(?:은|는)\s+전체\s+([가-힣]+)의\s*(?=\d)/g, '$1 $2 비중 ')
    .replace(/비중(?:이|은)\s*(?=\d)/g, '비중 ')
    .replace(/(%)(?:에서|보다)\s*(?=커졌|작아졌|늘었|줄었)/g, '$1')
    .replace(/,\s+/g, ' ').replace(/어요\.$/, '').replace(/\s+/g, '');
  const key = proposition(sentence);
  return key.includes('비중') && (key.match(/\d+(?:\.\d+)?%/g) ?? []).length === 2 && key === proposition(relayed[2]);
}

/** Save citations only on the exact authored detail sentence the reading view shows. */
export function outlookDetailCitations(answer: ConversationAnswer): Array<{ text: string; observation: string; sources: OutlookSource[] }> {
  const packet = answer.assistantEvidence;
  if (!packet || !outlookOpening(answer)) return [];
  const insights = (answer.assistantInsights ?? []).filter(insight => insight?.kind === 'observation' && typeof insight.text === 'string');
  const cited = insights.flatMap(insight => {
    const sources = outlookSources(packet, insight);
    return sources ? [{ observation: insight.text.trim(), sources }] : [];
  });
  return answer.keyAdvice.flatMap(answerSentences).flatMap(text => {
    const matches = cited.filter(item => item.observation === text || repeatsReportedShare(text, item.observation, item.sources.map(source => source.publisher)));
    return matches.length === 1 ? [{ text, ...matches[0] }] : [];
  }).slice(0, 2);
}
