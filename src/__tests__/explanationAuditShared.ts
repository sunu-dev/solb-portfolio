/** 설명 이어 읽기 전수 점검의 공통 규칙·보고서 (explanationGraphAudit·fundGraphAudit 시험이 함께 쓴다). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { EXPLORATION_TOPICS } from '@/lib/contextExploration';

export const MAX_DEPTH = Number(process.env.EXPLANATION_AUDIT_DEPTH ?? 7);
export const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
export const plain = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([.,?!·)])/g, '$1').replace(/([(·]) /g, '$1').trim();
// 매 화면 아래 붙는 해석 조건 문구는 화면 틀이라 반복 검사에서 뺀다.
export const squash = (s: string) => s.replace(/\s+/g, '');
export const FRAME = new Set(EXPLORATION_TOPICS.flatMap(topic => topic.condition.split(/(?<=[.?!])\s+/).map(squash)));
// 같은 화면 글을 수만 번 다시 나누지 않도록 결과를 기억해 둔다.
export const memo = <T,>(fn: (text: string) => T) => { const cache = new Map<string, T>(); return (text: string) => { let v = cache.get(text); if (v === undefined) { v = fn(text); cache.set(text, v); } return v; }; };
export const sentences = memo((text: string) => text.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(s => s.length >= 15 && !FRAME.has(squash(s))));
export const words = memo((s: string) => new Set(s.replace(/[^가-힣A-Za-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 2).map(w => w.replace(/(은|는|이|가|을|를|과|와|도|에|의|로|으로|에서|까지|부터|이나|나|만|요|해요|어요|아요)$/, ''))));
export const jaccard = (a: Set<string>, b: Set<string>) => { const inter = [...a].filter(w => b.has(w)).length; return inter / (a.size + b.size - inter || 1); };

/** 규칙 위반을 '서로 다른 문제' 단위로 모은다. 같은 문제가 여러 경로에서 나오면 경로 수만 늘린다. */
export class Findings {
  readonly found = new Map<string, { rule: string; detail: string; paths: number; example: string }>();
  add(rule: string, detail: string, path: string) {
    const key = `${rule}\u0000${detail}`; const hit = this.found.get(key);
    if (hit) hit.paths++; else this.found.set(key, { rule, detail, paths: 1, example: path });
  }
  /** 바로 앞 화면과 같은 문장·거의 같은 문장, 같은 경로의 더 앞 화면과 같은 문장. */
  repeats(body: string, history: string[], here: string) {
    const prev = history.at(-1); if (prev === undefined) return;
    const theirs = sentences(prev);
    for (const s of sentences(body)) {
      if (theirs.includes(s)) this.add('바로 앞 화면과 같은 문장', s, here);
      else { const close = theirs.find(t => jaccard(words(s), words(t)) >= 0.5); if (close) this.add('바로 앞 화면과 거의 같은 문장', `${s} ≈ ${close}`, here); }
      if (history.slice(0, -1).some(h => sentences(h).includes(s))) this.add('같은 경로의 앞 화면과 같은 문장', s, here);
    }
  }
  report(name: string, header: string) {
    const rules = [...new Set([...this.found.values()].map(f => f.rule))];
    const lines = [`${name} · ${new Date().toISOString()}`, header, '', '규칙별 (서로 다른 문제 수 / 그 문제가 나온 경로 수)',
      ...rules.map(rule => { const hits = [...this.found.values()].filter(f => f.rule === rule); return `- ${rule}: ${hits.length}건 / ${hits.reduce((n, h) => n + h.paths, 0)}경로`; }), ''];
    for (const rule of rules) {
      lines.push(`===== ${rule}`);
      for (const f of [...this.found.values()].filter(f => f.rule === rule).sort((a, b) => b.paths - a.paths)) lines.push(`- [${f.paths}] ${f.detail}${f.example ? `\n    예: ${f.example}` : ''}`);
      lines.push('');
    }
    return lines;
  }
  /** 막아야 하는 위반: 참고 규칙과 결정 대기 목록(BASELINE)을 뺀 나머지. */
  blocking() { return [...this.found.values()].filter(f => !f.rule.startsWith('(참고)') && !BASELINE.has(`${f.rule}: ${f.detail}`)).map(f => `${f.rule}: ${f.detail}\n    예: ${f.example}`); }
}
export function save(file: string, lines: string[]) {
  if (!process.env.EXPLANATION_AUDIT) return;
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  mkdirSync('artifacts/explanation-walks', { recursive: true });
  writeFileSync(`artifacts/explanation-walks/${file}-${day}.txt`, lines.join('\n'));
  console.log(lines.slice(0, lines.indexOf('', 4)).join('\n'));
}

// 결정을 기다리는 기존 위반(2026-12-14). 새 위반만 막고, 결정이 나면 여기서 지운다.
export const BASELINE = new Set<string>([
  '국내 종목에 미국 SEC 근거: 관련 회사들은 어떤 기준으로 비교할까요?',
  '국내 종목에 미국 SEC 근거: 매출이 늘었는데 왜 주가는 내릴까요?',
  '국내 종목에 미국 SEC 근거: 대장주는 어떤 기준으로 판단하나요?',
  '국내 종목에 미국 기준 설명: 물가 발표를 주식 투자자가 보는 이유는? — 연준',
]);

