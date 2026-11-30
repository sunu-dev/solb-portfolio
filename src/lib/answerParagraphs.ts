function headingText(value: string) {
  return value.normalize('NFC').trim()
    .replace(/^#{1,6}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^(?:내 질문|사용자 질문|질문|주비의 답변)\s*[:：]\s*|^Q[.:]\s+/i, '')
    .replace(/[?？!！]+$/, '').replace(/\s+/g, ' ').trim();
}

/** Remove a copied question only at the start of a reply. Keep quotations and the rest of the answer intact. */
export function withoutQuestionHeading(text: string, question: string): string {
  const original = headingText(question);
  if (!original) return text;
  let rest = text.trimStart();
  while (rest) {
    const lineEnd = rest.search(/[\r\n]/);
    const firstLine = lineEnd < 0 ? rest : rest.slice(0, lineEnd);
    if (headingText(firstLine) === original) {
      rest = rest.slice(firstLine.length).trimStart();
      continue;
    }
    // An echoed question can also end with a question mark on the same line as the answer.
    const end = Array.from(firstLine.matchAll(/[?？]+(?=\s)/g)).find(match =>
      headingText(firstLine.slice(0, match.index + match[0].length)) === original);
    if (!end) break;
    rest = rest.slice(end.index + end[0].length).trimStart();
  }
  return rest === text.trimStart() ? text : rest;
}

/** Break a long explanation into readable paragraphs without rewriting its words or facts. */
export function answerParagraphs(text: string): string[] {
  return text.split(/\n\s*\n/).flatMap(block => {
    if (block.length < 240 || typeof Intl.Segmenter === 'undefined') return [block];
    const sentences = [...new Intl.Segmenter('ko', { granularity: 'sentence' }).segment(block)].map(item => item.segment);
    const paragraphs: string[] = [];
    let current = '';
    for (const sentence of sentences) {
      if (current.length >= 120) { paragraphs.push(current); current = ''; }
      current += sentence;
    }
    if (current) paragraphs.push(current);
    return paragraphs;
  }).filter(paragraph => paragraph.trim().length > 0);
}

const sentenceBreaks = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko', { granularity: 'sentence' }) : null;
export function answerSentences(text: string) {
  return sentenceBreaks ? Array.from(sentenceBreaks.segment(text), part => part.segment.trim()).filter(Boolean) : [text.trim()];
}
