import type { AssistantEvidence, AssistantInsight } from './assistantEvidence';

const sentences = (text: string) => text.trim().split(/(?<=[.!?。])\s+|\n+/).map(s => s.trim());
const unknownFact = /^(.{2,70}?)(?:은|는|이|가)\s*(?:아직\s*)?(확인되|공개되|알려지)지\s*않았(?:어요|다고\s*(?:함께\s*)?(?:밝혔어요|전했어요))\.?$/;
const updateReminder = /^(.+?)(?:이|가)\s*(?:새로\s*)?(?:나오|발표되|공개되)는지\s*(?:함께\s*)?(?:살펴보|확인하|지켜보)는\s*(?:것이|게)\s*좋아요\.?$/;
const causalPreface = /^원인을\s*하나로\s*단정하기보다\s*/;
const singleCause = /유일한\s*원인|유일한\s*이유|원인(?:을|으로)\s*(?:하나로\s*)?단정/;
const timeQualifier = /[\d%]|오늘|어제|전날|전일|작년|올해|지난|이번|다음|최근|이전|종전|장중|마감|발표\s*전|발표\s*후/;
const upward = /상승|급등|강세|올랐|호재/;
const downward = /하락|급락|약세|내렸|부담/;

function terms(text: string) {
  return text.split(/\s+/).map(word => word.replace(/(?:으로|에서|이나|은|는|을|를|의|에|로|과|와|나)$/, '')).filter(Boolean);
}

function coveredBy(claim: string[], detail: string[]) {
  return claim.length > 0 && claim.every(term => detail.includes(term));
}

/** An exact conjunction of unchecked facts survives word order changes without merging scopes. */
function unknownSubjects(subjects: string) {
  return subjects.split(/(?:과|와)\s+/).map(part => part.trim()).sort().join('|');
}

export function repeatedAssistantDetails(currentStatus: string, sources: Map<string, AssistantEvidence>) {
  const main = sentences(currentStatus);
  const unknowns = main.flatMap(sentence => sentence.split(/[,，]/).map(clause => clause.trim().match(unknownFact)))
    .filter((match): match is RegExpMatchArray => match !== null);

  function repeatedAdvice(text: string, otherCaveats: string) {
    if (main.includes(text)) return true;
    if (causalPreface.test(text) && !singleCause.test(otherCaveats)) return false;
    const reminder = text.replace(causalPreface, '').match(updateReminder);
    if (!reminder || timeQualifier.test(reminder[1])) return false;
    // Keep any new dataset, geography, source or concrete next check.
    const requested = terms(reminder[1].replace(/\s+자료$/, ''));
    return requested.length >= 2 && unknowns.some(prior => coveredBy(requested, terms(prior[1])));
  }

  function repeatedInsight(insight: AssistantInsight) {
    if (insight.evidenceIds.length !== 1) return false;
    if (main.includes(insight.text)) return true;
    if (sentences(insight.text).length !== 1) return false;
    const clauses = insight.text.split(/[,，]\s*/);
    const caveat = clauses.length === 2 && clauses[1].match(unknownFact);
    if (!caveat || !unknowns.some(prior => unknownSubjects(prior[1]) === unknownSubjects(caveat[1]) && prior[2] === caveat[2])) return false;
    const source = sources.get(insight.evidenceIds[0]);
    if (source?.kind !== 'article' || !source.publisher || timeQualifier.test(clauses[0])) return false;
    if ([...sources.values()].some(other => other.kind === 'article' && other.id !== source.id && other.publisher === source.publisher)) return false;
    // Only drop an attribution when all substantive words in it belong both to the cited
    // headline and the displayed explanation. Extra facts, qualifiers and numbers stay intact.
    const intro = clauses[0].replace(/^(?:해당\s*)?(?:보도|기사)(?:는|가|에서는)\s+/, '')
      .replace(/\s+(?:연결했|들었|꼽았|다뤘|전했)지만$/, '').replace(/\s+(?:배경|요인|원인)으로\s+/g, ' ');
    const up = upward.test(intro), down = downward.test(intro);
    if (up === down) return false;
    const direction = up ? upward : downward;
    const opposite = up ? downward : upward;
    const topic = terms(intro).filter(term => !direction.test(term));
    if (topic.length < 2 || !direction.test(source.title) || opposite.test(source.title)
      || !topic.every(term => source.title.includes(term) && currentStatus.includes(term))) return false;
    return main.some(sentence => sentence.includes(source.publisher) && direction.test(sentence)
      && !opposite.test(sentence) && !/(?:않았|아니|없었|반박|부인)/.test(sentence) && topic.filter(term => sentence.includes(term)).length >= 2);
  }
  return { repeatedAdvice, repeatedInsight };
}
