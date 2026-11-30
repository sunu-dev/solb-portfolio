import { Fragment, type ReactNode } from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import FinancialText from '@/components/common/FinancialText';
import reading from '@/components/ui/ReadingUI.module.css';
import { answerParagraphs, answerSentences as sentences, withoutQuestionHeading } from '@/lib/answerParagraphs';
import type { AssistantEvidence, AssistantInsight } from '@/lib/assistantEvidence';
import { isOutlookDetailQuestion, isSectorOutlookText, mentionedIndustries } from '@/lib/assistantSectorOutlook';
import { outlookOpening, repeatsReportedShare, type OutlookSource } from '@/lib/joobiOutlookOpening';
import { answerReportedMoves, sourceDay, sourceUrl, type SavedReportedMove } from '@/lib/joobiCitation';
import { ASSISTANT_SOURCE_NOTE, type ConversationAnswer } from '@/lib/joobiConversation';
import type { JoobiPricePreview } from '@/lib/joobiProgress';
import PriceStrip from './JoobiPriceStrip';
import styles from './JoobiAnswerBody.module.css';

const sourceLabels: Record<AssistantEvidence['kind'], string> = {
  article: '근거 기사', headline: '기사 제목', publication: '공시 자료', price: '가격 자료', reference: '회사·상품 자료',
};

function claimSources(claim: AssistantInsight, sources: AssistantEvidence[]) {
  if (!Array.isArray(claim.evidenceIds) || !claim.evidenceIds.length || claim.evidenceIds.length > 3) return [];
  const matched: AssistantEvidence[] = [];
  for (const id of new Set(claim.evidenceIds)) {
    if (typeof id !== 'string' || !id.trim()) return [];
    const matches = sources.filter(source => source?.id === id);
    if (matches.length !== 1) return [];
    const [source] = matches;
    if (!Object.hasOwn(sourceLabels, source.kind) || !source.publisher || !source.title || !sourceUrl(source.url)) return [];
    matched.push(source);
  }
  return matched;
}

type CitedSource = Pick<AssistantEvidence, 'id' | 'kind' | 'publishedAt' | 'publisher' | 'url' | 'title'>;
function Citations({ sources, symbol, interpretation = false, quotation, rowDay, inline = false }: {
  sources: CitedSource[]; symbol?: string; interpretation?: boolean; quotation?: ReactNode; rowDay?: string;
  inline?: boolean;
}) {
  return sources.map(source => {
    const day = sourceDay(source.publishedAt, symbol);
    const published = day && <time dateTime={day}>{day.replaceAll('-', '.')}</time>;
    if (inline && (source.kind === 'article' || source.kind === 'publication')) {
      return <a key={source.id} href={sourceUrl(source.url)} target="_blank" rel="noopener noreferrer" className={styles.detailSource}>
        <span>{interpretation ? '해석에 참고한 자료' : source.kind === 'publication' ? '발표 원문' : '근거 기사'} · {source.publisher}
          {published && <> · {published}</>}<span className="sr-only"> · {source.title} (새 창)</span></span><ExternalLink size={13} aria-hidden="true" />
      </a>;
    }
    return <details key={source.id} className={styles.citation}>
      <summary className={reading.disclosure}><FileText size={15} aria-hidden="true" />{interpretation ? '해석에 참고한 자료' : sourceLabels[source.kind]}
        <span>{source.publisher}{published && day !== rowDay && <> · {published}</>}</span>
      </summary>
      {published && day === rowDay && <p className={styles.published}>기사 발행일 · {published}</p>}
      {quotation}
      <a href={sourceUrl(source.url)} target="_blank" rel="noopener noreferrer">{source.title}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (새 창)</span></a>
    </details>;
  });
}

type Claim = { kind: AssistantInsight['kind']; text: string; sources: CitedSource[] };
type Passage = { text: string; claim?: Claim };

function claimsByText(insights: AssistantInsight[], sources: AssistantEvidence[]) {
  const claims = new Map<string, Claim>();
  for (const insight of insights) {
    if (!insight || typeof insight.text !== 'string' || !insight.text.trim()) continue;
    const text = insight.text.trim();
    const linked = ['observation', 'interpretation'].includes(insight.kind) ? claimSources(insight, sources) : [];
    const previous = claims.get(text);
    if (!previous) claims.set(text, { kind: insight.kind === 'interpretation' ? 'interpretation' : 'observation', text, sources: linked });
    else {
      if (insight.kind === 'interpretation') previous.kind = insight.kind;
      previous.sources.push(...linked.filter(source => !previous.sources.some(existing => existing.id === source.id)));
    }
  }
  return claims;
}

/** Compare the entire proposition. Keep changed dates, numbers, negation and qualified reporting. */
function repeatsQuotation(sentence: string, quoted: string) {
  if (sentence === quoted) return true;
  const relayed = /^(?:보도|기사)는 (.+)고 (?:전했어요|보도했어요)\.$/.exec(sentence);
  const subject = (text: string) => text.replace(/ 주가(?:는|가) /, ' 주가 ');
  return !!relayed && subject(relayed[1]) === subject(quoted.replace(/\.$/, ''));
}

// Only move a limit when the sentence names one displayed session and describes its price move.
// In particular, a Friday close is never “yesterday” in a Monday answer.
function uncertaintyDay(sentence: string, days: string[], preview?: JoobiPricePreview) {
  const answerDay = preview?.answerDay;
  const prefix = /^(?:(\d{4}-\d{2}-\d{2})|(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일|(오늘|어제))(?:은|는|의|에)?\s+/.exec(sentence);
  if (!prefix) return;
  const rest = sentence.slice(prefix[0].length);
  if (!/^(?:(?:장중|마감|주가|가격)\s+)*(?:급등|급락|하락|상승|반등|내린|오른|떨어진|움직임)/.test(rest)
    || /어제|오늘|전날|전일|\d월|\d{4}-/.test(rest)
    || !/이유|원인|설명|계기/.test(rest) || !/못했어요|어려워요|수 없어요|않았어요|없었어요/.test(rest)) return;
  const [, iso, year, month, date, relative] = prefix;
  const matches = days.filter(day => relative
    ? !!answerDay && Date.parse(answerDay) - Date.parse(day) === (relative === '오늘' ? 0 : 86_400_000)
    : iso ? day === iso : (!year || day.startsWith(year + '-')) && Number(day.slice(5, 7)) === Number(month) && Number(day.slice(8)) === Number(date));
  if (matches.length !== 1) return;
  const [day] = matches;
  const rate = preview?.day === day ? preview.prices[0]?.changePercent : preview?.otherWindow?.day === day ? preview.otherWindow.changePercent : undefined;
  if (rate !== undefined && ((rate >= 0 && /하락|급락|내린|떨어진/.test(rest)) || (rate <= 0 && /상승|급등|오른|반등/.test(rest)))) return;
  return day;
}

function answerPassages(answer: ConversationAnswer, claims: Map<string, Claim>, excerpts: SavedReportedMove[], days: string[]) {
  const passages: Passage[] = [];
  const remaining = new Map(claims);
  const seen = new Set<string>();
  const reportedLeads = new Map<string, string>();
  const limits = new Map<string, Passage[]>();
  const matchingQuote = (text: string, claim?: Claim) => {
    const matches = excerpts.filter(note => repeatsQuotation(text, note.passage)
      && (!claim || claim.kind === 'observation' && claim.sources.every(source => source.id === note.sourceId)));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const place = (text: string, claim?: Claim) => {
    const note = matchingQuote(text, claim);
    if (note) {
      if (text !== note.passage) reportedLeads.set(note.day, text);
      return true;
    }
    const day = days.length && uncertaintyDay(text, days, answer.pricePreview);
    if (!day) return false;
    const row = limits.get(day) ?? [];
    row.push({ text, claim });
    limits.set(day, row);
    return true;
  };
  const status = answer.local ? answer.currentStatus : withoutQuestionHeading(answer.currentStatus, answer.question);
  // Old history flattened model observations into advice after the authored explanation.
  const archived = answer.savedOutlookOpening && !answer.assistantEvidence && !answer.savedOutlookDetails?.length
    ? answer.keyAdvice.flatMap(sentences) : [];
  const collect = (paragraph: string, detail = false) => {
    let pending: string[] = [];
    const flush = () => { if (pending.length) passages.push({ text: pending.join(' ') }); pending = []; };
    const units = claims.has(paragraph.trim()) ? [paragraph.trim()] : sentences(paragraph);
    for (const [index, sentence] of units.entries()) {
      if (detail && archived.length && [...seen].some(original => repeatsReportedShare(original, sentence)
        && archived.filter(candidate => repeatsReportedShare(original, candidate)).length === 1)) continue;
      // A repeated sentence later in a paragraph can describe the subject just introduced.
      if (index === 0 && seen.has(sentence)) continue;
      seen.add(sentence);
      let claim = remaining.get(sentence);
      if (!claim && detail && answer.assistantEvidence?.sectorOutlook) {
        const matches = [...remaining.values()].filter(item => item.kind === 'observation' && item.sources.length
          && repeatsReportedShare(sentence, item.text, item.sources.map(source => source.publisher)));
        if (matches.length === 1) claim = matches[0];
      }
      if (claim) remaining.delete(claim.text);
      if (place(sentence, claim)) continue;
      if (claim?.sources.length) {
        flush();
        passages.push({ text: sentence, claim });
      } else if (!passages.length && !pending.length) {
        passages.push({ text: sentence });
      } else pending.push(sentence);
    }
    flush();
  };
  answerParagraphs(status).forEach(paragraph => collect(paragraph));
  const openingCount = passages.length;
  answer.keyAdvice.flatMap(answerParagraphs).forEach(paragraph => collect(paragraph, true));
  const otherClaims = [...remaining.values()].filter(claim => !(claim.sources.length === 0 && sentences(claim.text).every(sentence => seen.has(sentence)))
    && !place(claim.text, claim));
  for (const claim of otherClaims) {
    seen.add(claim.text);
    for (const sentence of sentences(claim.text)) seen.add(sentence);
  }
  const conclusion = answer.local || seen.has(answer.conclusion.desc.trim()) ? '' : sentences(answer.conclusion.desc)
    .filter(sentence => sentence !== ASSISTANT_SOURCE_NOTE && !seen.has(sentence) && !place(sentence)).join(' ');
  return { passages, openingCount, reportedLeads, limits, otherClaims, conclusion };
}

function PriceNotes({ answer }: { answer: ConversationAnswer }) {
  const packet = answer.assistantEvidence;
  const price = packet?.price;
  if (!price) return null;
  const comparisons = packet.comparisons ?? [];
  const low = price.intradayLowChangePercent;
  return <details className={styles.secondary}>
    <summary className={reading.disclosure}>같은 기간의 가격 비교</summary>
    <p>{price.baselineDay} 종가 대비 · {price.day} 마지막 가격</p><dl className={styles.comparisons}>
      {[price, ...comparisons].map(item => <div key={item.symbol}><dt>{item.label}</dt><dd>{item.changePercent > 0 ? '+' : ''}{item.changePercent.toFixed(2)}%</dd></div>)}
    </dl>
    {low !== undefined && <p><FinancialText>{(low === 0 ? '장중 최저가는 전일 종가와 같았어요.' : `장중 최저가는 전일 종가보다 ${Math.abs(low).toFixed(2)}% ${low < 0 ? '낮았어요' : '높았어요'}.`) + ' 표시한 등락률은 마지막으로 받은 가격 기준이에요.'}</FinancialText></p>}
    <p>{comparisons.length > 0 && '함께 움직였더라도 같은 이유 때문이라고 단정할 수는 없어요. '}배당금은 포함하지 않았어요.</p>
  </details>;
}

function AnswerNotes({ answer, background, readingView = false, footnotes = [], direct = [], detailQuestion }: {
  answer: ConversationAnswer; background?: ReactNode; readingView?: boolean; footnotes?: Claim[];
  direct?: OutlookSource[]; detailQuestion?: string;
}) {
  const packet = answer.assistantEvidence;
  const checked = packet?.checkedAt ? Date.parse(packet.checkedAt) : NaN;
  const details = answer._meta?.sourceDetails;
  const entries = details?.length ? details.map(item => ({ title: item.name, url: sourceUrl(item.url), provider: item.provider, note: item.note }))
    : (answer.savedSources ?? packet?.evidence ?? []).map(item => ({ title: item.title, url: sourceUrl(item.url, true), provider: undefined, note: undefined }));
  type SourceRow = { title: string; url?: string; providers: string[]; notes: string[]; references: { number: number; label: string; day?: string }[] };
  const sources: SourceRow[] = [];
  for (const entry of entries) {
    const existing = entry.url ? sources.find(row => row.title === entry.title && row.url === entry.url) : undefined;
    const row: SourceRow = existing ?? { title: entry.title, url: entry.url, providers: [], notes: [], references: [] };
    if (!existing) sources.push(row);
    if (entry.provider && entry.provider !== row.title && !row.providers.includes(entry.provider)) row.providers.push(entry.provider);
    if (entry.note && !row.notes.includes(entry.note)) row.notes.push(entry.note);
  }
  for (const [index, claim] of footnotes.entries()) {
    for (const source of claim.sources) {
      const url = sourceUrl(source.url);
      let row = sources.find(item => item.url === url && item.title === source.title);
      if (!row) {
        row = { title: source.title, url, providers: [], notes: [], references: [] };
        sources.push(row);
      }
      if (!row.providers.includes(source.publisher)) row.providers.push(source.publisher);
      const label = claim.kind === 'interpretation' ? '해석에 참고한 자료' : sourceLabels[source.kind];
      row.references.push({ number: index + 1, label, day: sourceDay(source.publishedAt, packet?.symbol) });
    }
  }
  const directSource = (row: SourceRow) => direct.find(item => item.url === row.url && item.title === row.title);
  const notedSources = sources.filter(row => {
    const linked = directSource(row);
    return !linked || row.references.length > 0 || row.notes.length > 0 || row.providers.some(name => name !== linked.publisher);
  });
  const hasMetadata = Number.isFinite(checked) || !!packet?.gaps?.length;
  if (!notedSources.length && !hasMetadata && !background) return direct.length ? null : <p className={styles.sourceStatus}>이 답변에는 연결된 원문이 없어요.</p>;
  let summary = notedSources.length ? `참고 자료 ${notedSources.length}개` : '자료 확인 범위';
  if (background) {
    if (readingView) summary = sources.length ? '설명과 자료 보기' : '설명 더 보기';
    else summary = sources.length ? '배경과 참고 자료' : '움직임의 배경';
  }
  // The overview names the bibliography. Only a claim's own citation identifies its evidence.
  const publishers = readingView ? [...new Set(packet?.evidence?.filter(item =>
    (item.kind === 'article' || item.kind === 'publication') && item.publisher &&
    sources.some(row => row.url && row.url === sourceUrl(item.url) && row.title === item.title)
  ).map(item => item.publisher))] : [];
  const byline = publishers.slice(0, 2).join(' · ') + (publishers.length > 2 ? ' 등' : '');
  const rows = (items: SourceRow[]) => items.length > 0 && <ul>{items.map((source, index) => <li key={index}>
    {source.references.map((ref, i) => <small key={i} className={styles.reference}>
      <span className={styles.footnote}><span className="sr-only">참고 자료 </span>{ref.number}</span>
      {ref.label}{ref.day && <> · <time dateTime={ref.day}>{ref.day.replaceAll('-', '.')}</time></>}
    </small>)}
    {source.url && !directSource(source) ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}<span className="sr-only"> (새 창)</span></a> : source.title}
    {source.providers.length > 0 && <> · {source.providers.join(' · ')}</>}
    {source.notes.map(note => <small key={note}>{note}</small>)}
  </li>)}</ul>;
  const otherSources = notedSources.filter(row => !row.references.length);
  return <details className={styles.notes} data-answer-background={readingView || undefined}>
    <summary className={reading.disclosure}>{detailQuestion ?? summary}
      {readingView && !detailQuestion && !direct.length && (byline || (background && sources.length > 0)) && <span className={styles.byline}>
        {byline || `참고 자료 ${sources.length}개`}
      </span>}
    </summary>
    {rows(sources.filter(row => row.references.length))}
    {background}
    {background && otherSources.length > 0 && <h4>참고 자료 {otherSources.length}개</h4>}
    {rows(otherSources)}
    {!sources.length && !direct.length && <p className={styles.sourceStatus}>이 답변에는 연결된 원문이 없어요.</p>}
    {packet?.gaps?.map((gap, index) => <p className={styles.sourceStatus} key={index}>{gap}</p>)}
    {Number.isFinite(checked) && <p className={styles.sourceStatus}>자료를 받은 시각 · {new Date(checked).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} (한국시간)</p>}
  </details>;
}

function ReportedPassage({ note, lead, dated }: { note: SavedReportedMove; lead?: string; dated?: boolean }) {
  // Only an already matched past-tense quotation is eligible for this attribution.
  const displayLead = dated ? lead?.replace(/^(?:보도|기사)는 (.+[했됐았었졌랐렸났섰였]다)고 (?:전했어요|보도했어요)\.$/, '$1는 보도가 있었어요.') : lead;
  const quotation = <blockquote cite={note.url} className={styles.quotation}>
    <p className={styles.excerptText}><span aria-hidden="true" className={styles.openQuote}>“</span>{note.passage}<span aria-hidden="true">”</span></p>
  </blockquote>;
  return <div className={styles.reported}>
    {displayLead ? <p className={styles.lead}><FinancialText>{displayLead}</FinancialText></p> : quotation}
    <Citations sources={[{ ...note, id: note.sourceId, kind: 'article', publishedAt: note.day }]} quotation={lead ? quotation : undefined} rowDay={dated ? note.day : undefined} />
  </div>;
}

function PassageText({ passage, symbol, lead, footnote, inline }: { passage: Passage; symbol?: string; lead?: boolean; footnote?: number; inline?: boolean }) {
  return <>
    <p className={lead ? styles.lead : styles.paragraph}><FinancialText>{passage.text}</FinancialText>
      {footnote && <sup className={styles.footnote}><span className="sr-only">참고 자료 </span>{footnote}</sup>}
    </p>
    {!footnote && passage.claim && <Citations sources={passage.claim.sources} symbol={symbol} interpretation={passage.claim.kind === 'interpretation'} inline={inline} />}
  </>;
}

function tradingDays(preview?: JoobiPricePreview) {
  const other = preview?.otherWindow;
  if (!preview || preview.period !== '1d' || other?.period !== '1d'
    || other.symbol !== preview.prices[0]?.symbol || other.day === preview.day) return [];
  return [preview.day, other.day];
}

export default function JoobiAnswerBody({ answer }: { answer: ConversationAnswer }) {
  const packet = answer.assistantEvidence;
  const matchesSubject = (symbol?: string) => !!symbol && (symbol === answer.symbol || (answer.symbol === 'GENERAL'
    && (answer.market === 'kr' && ['^KS11', '^KQ11'].includes(symbol)
      || answer.market === 'us' && ['^GSPC', '^IXIC'].includes(symbol))));
  const sources = packet && matchesSubject(packet.symbol) && Array.isArray(packet.evidence) ? packet.evidence : [];
  const claims = claimsByText(!answer.local && Array.isArray(answer.assistantInsights) ? answer.assistantInsights : [], sources);
  if (!packet && !answer.local) for (const saved of answer.savedOutlookDetails ?? []) {
    claims.set(saved.text, { text: saved.text, kind: 'observation',
      sources: saved.sources.map(source => ({ ...source, id: source.url, publishedAt: source.day ?? '' })) });
  }
  const preview = answer.pricePreview;
  const days = !answer.local && matchesSubject(preview?.prices[0]?.symbol) ? tradingDays(preview) : [];
  const paired = days.length === 2;
  const excerpts = answerReportedMoves(answer).filter(note => paired ? days.includes(note.day) : note.day === (packet?.price?.day ?? preview?.day));
  const [excerpt] = excerpts;
  const otherDay = preview?.otherWindow?.day ?? packet?.otherWindow?.price.day ?? packet?.latestPrice?.day;
  const laterDay = !paired && excerpt && otherDay && otherDay > excerpt.day ? otherDay : undefined;
  const { passages, openingCount, reportedLeads, limits, otherClaims, conclusion } = answerPassages(answer, claims, excerpts, paired ? days : laterDay ? [laterDay] : []);

  const annotations: Record<string, ReactNode> = {};
  for (const day of days) {
    const note = excerpts.find(item => item.day === day);
    const dated = limits.get(day);
    if (note || dated) annotations[day] = <>
      {note && <ReportedPassage note={note} lead={reportedLeads.get(day)} dated />}
      {dated?.map((passage, i) => <PassageText key={i} passage={passage} symbol={packet?.symbol} />)}
    </>;
  }
  const hasDatedText = Object.keys(annotations).length > 0;
  const foldBackground = paired && days.every(day => annotations[day]) && passages.length > 0 && excerpts.length > 0;
  const paragraph = (passage: Passage, i: number) => <PassageText key={i} passage={passage} symbol={packet?.symbol}
    lead={!i && !answer.local && !excerpt && !hasDatedText} inline={packet?.sectorOutlook || !!answer.savedOutlookDetails?.length} />;
  const price = preview && <PriceStrip preview={preview} annotations={hasDatedText ? annotations : undefined} explainBasis
    intradayLowChangePercent={packet?.price?.day === preview.day && packet.price.symbol === preview.prices[0]?.symbol ? packet.price.intradayLowChangePercent : undefined} />;
  const supplementary = <>
    {(['observation', 'interpretation'] as const).map(kind => {
      const group = otherClaims.filter(claim => claim.kind === kind);
      return group.length > 0 && <section key={kind} className={styles.insight}>
        <h4>{kind === 'interpretation' ? '이런 영향으로 이어질 수 있어요' : '자료에서 살펴본 내용'}</h4>
        {group.map(claim => <Fragment key={claim.text}><p><FinancialText>{claim.text}</FinancialText></p>
          <Citations sources={claim.sources} symbol={packet?.symbol} interpretation={kind === 'interpretation'} inline={packet?.sectorOutlook} />
        </Fragment>)}
      </section>;
    })}
    {conclusion && <p className={styles.paragraph}><FinancialText>{conclusion}</FinancialText></p>}
  </>;
  const supportingCount = passages.length - openingCount + otherClaims.length + Number(!!conclusion);
  const outlook = answer.symbol === 'GENERAL' && !packet?.companyResearch && isSectorOutlookText(answer.question)
    && (answer.industryFocus ?? packet?.industryFocus ?? mentionedIndustries(answer.question)).length > 0;
  // Keep an authored answer and its qualifications together. Prior turns use the same
  // status/advice boundary, even if they predate the stored industry selection.
  const readingView = !answer.local && !excerpt && !otherDay && openingCount > 0
    && (outlook || (!preview && !packet?.price && supportingCount >= 3));
  if (readingView) {
    const opening = passages.slice(0, openingCount);
    const primary = outlook ? outlookOpening(answer) : undefined;
    const direct = primary?.text === opening[0].text ? primary.sources : [];
    const footnotes = opening.flatMap((passage, i) => passage.claim && (i > 0 || !direct.length) ? [passage.claim] : []);
    const detailQuestion = outlook && passages.length > openingCount && isOutlookDetailQuestion(answer.outlookDetailQuestion)
      ? answer.outlookDetailQuestion : undefined;
    const more = supportingCount > 0 || preview || packet?.price;
    return <div className={styles.body}>
      <div className={styles.opening} data-answer-opening>{opening.map((passage, i) => {
        if (i === 0 && direct.length) return <PassageText key={i} passage={{ text: passage.text }} lead />;
        return <PassageText key={i} passage={passage} lead={i === 0} footnote={passage.claim && footnotes.indexOf(passage.claim) + 1} />;
      })}</div>
      {direct.map(source => <a key={source.url + source.title} href={source.url} target="_blank" rel="noopener noreferrer"
        data-answer-source className={styles.openingSource}>
        <span>{source.kind === 'publication' ? '발표 원문' : '근거 기사'}<span className="sr-only"> · {source.title}</span></span>
        <span className={styles.sourceCredit}><span>{source.publisher}{source.day && <> · <time dateTime={source.day}>{source.day.replaceAll('-', '.')}</time></>}</span>
          <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (새 창)</span></span>
      </a>)}
      <AnswerNotes answer={answer} footnotes={footnotes} direct={direct} detailQuestion={detailQuestion} readingView background={more ? <>
        {passages.slice(openingCount).map((passage, i) => paragraph(passage, openingCount + i))}
        {supplementary}
        {price ?? <PriceNotes answer={answer} />}
      </> : undefined} />
    </div>;
  }
  return <div className={styles.body}>
    {!answer.local && !excerpt && !passages.length && !otherClaims.length && !conclusion && !hasDatedText
      && <p className={styles.paragraph}>이 답변에는 질문에 대한 설명이 없어요.</p>}
    {!paired && excerpt && <ReportedPassage note={excerpt} lead={reportedLeads.get(excerpt.day)} />}
    {(hasDatedText || excerpt || !passages.length) && price}
    {laterDay && limits.get(laterDay)?.map((passage, i) => <PassageText key={i} passage={passage} symbol={packet?.symbol} />)}
    {!foldBackground && passages.map((passage, i) => <Fragment key={i}>
      {paragraph(passage, i)}
      {!i && !excerpt && !hasDatedText && price}
    </Fragment>)}
    {supplementary}
    {!answer.local && <>{!preview && <PriceNotes answer={answer} />}
      <AnswerNotes answer={answer} background={foldBackground ? passages.map(paragraph) : undefined} /></>}
  </div>;
}
