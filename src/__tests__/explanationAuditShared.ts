/** 설명 이어 읽기 전수 점검의 화면 펼치기·규칙·보고서 (explanationGraphAudit·fundGraphAudit·explanationAiReview가 함께 쓴다). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { EXPLORATION_TOPICS } from '@/lib/contextExploration';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ContextExploration from '@/components/explore/ContextExploration';
import FundExploration from '@/components/explore/FundExploration';
import { sectorForTopic, type ExplorationId } from '@/lib/contextExploration';
import { SECTORS, classifiedSectors, sectorById } from '@/lib/sectorExploration';
import { FUNDS, type FundProfile, type FundQuestionId } from '@/lib/fundExploration';

export const MAX_DEPTH = Number(process.env.EXPLANATION_AUDIT_DEPTH ?? 7);
export const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
// 용어 버튼·강조처럼 글 안에 끼는 태그는 붙여 읽고(분배금은), 표의 항목명·값은 '항목: 값.'으로 읽는다.
// 비교 카드 제목·카드 사이·강조 글과 설명 사이는 끊어 읽어야 AI가 두 상품을 섞어 읽지 않는다.
export const plain = (html: string) => decode(html.replace(/<\/dt>/g, ': ').replace(/<\/dd>/g, '. ').replace(/<\/h4>/g, ': ').replace(/<\/article>/g, ' | ').replace(/<\/(?:strong|small)>/g, ' ').replace(/<\/?(?:button|span|strong|em|small|a|abbr|b|i|sup)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([.,?!·)])/g, '$1').replace(/([(·]) /g, '$1').trim();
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
  '국내 종목에 미국 SEC 근거: 같은 업종 회사들의 실적은 어떻게 나란히 볼까요?',
  '국내 종목에 미국 SEC 근거: 매출이 늘었는데 왜 주가는 내릴까요?',
  '국내 종목에 미국 SEC 근거: 대장주는 어떤 기준으로 판단하나요?',
  '국내 종목에 미국 기준 설명: 물가 발표를 주식 투자자가 보는 이유는? — 연준',
]);


// ───────────── 산업 설명 ─────────────
export type Screen = { title: string; sectorId?: string; body: string; sources: string; buttons: { title: string; reason: string }[]; rest: string[] };
export function parse(html: string): Screen {
  const title = decode(html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1].replace(/<[^>]+>/g, '') ?? '');
  const sectorId = html.match(/data-sector-id="([^"]+)"/)?.[1];
  const afterTitle = html.split(/<\/h3>/)[1] ?? '';
  const bodyHtml = afterTitle.split(/<details class="[^"]*_sources|<div class="[^"]*_nextReading|<div class="[^"]*_companies/)[0];
  const sources = plain(html.match(/<details class="[^"]*_sources[\s\S]*?<\/details>/)?.[0] ?? '');
  const buttons = [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*><span[^>]*aria-hidden="true">(?:다음|함께)<\/span><span[^>]*><strong>[\s\S]*?<\/strong>(?:<small>([\s\S]*?)<\/small>)?/g)]
    .map(m => ({ title: decode(m[1]), reason: plain(m[2] ?? '') }));
  const restBlock = html.match(/연결된 질문 더 보기[\s\S]*?<div class="[^"]*_sectorLinks[^"]*">([\s\S]*?)<\/div><\/details>/)?.[1] ?? '';
  const rest = [...restBlock.matchAll(/<button type="button">([\s\S]*?) →<\/button>/g)].map(m => decode(m[1].replace(/<[^>]+>/g, '')));
  return { title, sectorId, body: plain(bodyHtml), sources, buttons, rest };
}
const byTitle = new Map<string, ExplorationId[]>();
for (const topic of EXPLORATION_TOPICS) byTitle.set(topic.title, [...(byTitle.get(topic.title) ?? []), topic.id]);
const near = (id: string) => { const s = sectorById(id as never); return s ? [s.id, ...(s.parent ? [s.parent] : []), ...s.connections, ...SECTORS.filter(x => x.parent === s.id).map(x => x.id)] : [id]; };
const sectorOf = (id: ExplorationId) => id === 'ai' ? 'semiconductors' : sectorForTopic(id)?.id;
const US_ONLY = /연준|FOMC|\bCPI\b|\bPCE\b|미국 주식|나스닥|S&P|원·달러/;

export type IndustryVisit = (ctx: { symbol: string; kr: boolean; sectorName: string }, screen: Screen) => void;
export function auditIndustry(visit?: IndustryVisit) {
  const f = new Findings();
  const reasonTargets = new Map<string, Set<string>>();
  let paths = 0; let screens = 0;
  // 종목 상세는 종목이 분류된 첫 산업으로 연다(StockCompanyOverview). 종목마다 한 번만 시작한다.
  const symbols = [...new Set(SECTORS.flatMap(s => s.companies))];
  for (const symbol of symbols) {
    const sector = classifiedSectors(symbol).sectors[0] ?? SECTORS.find(s => s.companies.includes(symbol))!;
    const kr = /\.K[SQ]$/.test(symbol);
    const walk = (trail: ExplorationId[], history: Screen[], visitedSectors: string[]) => {
      const html = renderToStaticMarkup(createElement(ContextExploration, { symbol, context: sector.name, topics: [`sector:${sector.id}`], industryOnly: true,
        initialReadingState: { trail: trail.map(topic => ({ topic })), expanded: true, catalogDismissed: false } } as never));
      screens++;
      const screen = parse(html);
      visit?.({ symbol, kr, sectorName: sector.name }, screen);
      const here = `${symbol}: ${[history[0]?.title ?? screen.title, ...trail].join(' → ')}`;
      const readTitles = new Set([...history.map(h => h.title), screen.title]);
      if (trail.length === 0 && screen.sectorId) visitedSectors = [screen.sectorId];
      const allowed = new Set(visitedSectors.flatMap(near));
      for (const b of screen.buttons) {
        const ids = byTitle.get(b.title) ?? [];
        if (ids.length !== 1) { f.add('제목으로 질문을 찾을 수 없음(제목 중복)', b.title, here); continue; }
        const target = sectorOf(ids[0]);
        if (target && !allowed.has(target)) f.add('연결 안 된 산업 질문을 버튼으로 띄움', `${sector.name} 읽는 중 → ${b.title}`, here);
        if (readTitles.has(b.title)) f.add('읽은 질문을 버튼으로 다시 띄움', b.title, here);
        if (/알았다면/.test(b.reason) && !/어떤 회사들이 있나요\?$|어떤 회사인가요\?$|HBM/.test(screen.title)) f.add('이유 문장이 지금 화면과 맞지 않음', `${screen.title} → ${b.title}: ${b.reason}`, here);
        if (b.reason) reasonTargets.set(b.reason, new Set([...(reasonTargets.get(b.reason) ?? []), b.title]));
      }
      for (const r of screen.rest) if (readTitles.has(r)) f.add("읽은 질문을 '더 보기'에 다시 둠", r, here);
      if (trail.length > 0) f.repeats(screen.body, history.map(h => h.body), here);
      if (kr) {
        const m = screen.body.match(US_ONLY); if (m) f.add('국내 종목에 미국 기준 설명', `${screen.title} — ${m[0]}`, here);
        if (/SEC/.test(screen.sources)) f.add('국내 종목에 미국 SEC 근거', screen.title, here);
      }
      if (screen.buttons.length === 0 && screen.rest.length === 0) f.add('(참고) 이어 읽을 질문을 다 읽은 끝 화면', screen.title, here);
      if (trail.length >= MAX_DEPTH || screen.buttons.length === 0) { paths++; return; }
      for (const b of screen.buttons) {
        const ids = byTitle.get(b.title); if (!ids || ids.length !== 1) continue;
        const target = sectorOf(ids[0]);
        walk([...trail, ids[0]], [...history, screen], target ? [...visitedSectors, target] : visitedSectors);
      }
    };
    walk([], [], [sector.id]);
  }
  // 산업별 '수요 → 실적' 질문(41개)은 모두 같은 모양이라 공통 이유가 맞는다(2026-12-14 검토). 새 공통 이유만 표시한다.
  const REVIEWED_SHARED = new Set(['기업의 제품과 고객을 알았다면, 수요와 비용이 실적에 닿는 과정을 봐요.', '수요와 비용이 실적에 닿는 과정을 봐요.']);
  for (const [reason, titles] of reasonTargets) if (titles.size >= 4 && !REVIEWED_SHARED.has(reason)) f.add('여러 질문에 똑같이 붙은 이유 문장', `${reason} (${titles.size}개 질문)`, '');
  return { f, header: `시작점 ${symbols.length}곳 · 깊이 ${MAX_DEPTH} · 펼친 경로 ${paths}개 · 화면 ${screens}개` };
}


// ───────────── 상품 이해(ETF) ─────────────
export type FundScreen = { title: string; body: string; tables: string; next: { id: FundQuestionId; title: string }[]; more: string[] };
export function parseFund(html: string): FundScreen {
  const title = decode(html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1].replace(/<[^>]+>/g, '') ?? '');
  const afterTitle = html.split(/<\/h3>/)[1] ?? '';
  const [bodyHtml, tail = ''] = afterTitle.split(/<h4>(?:이 설명에서 한 걸음 더|읽었던 설명 다시 보기|먼저 이 질문부터)<\/h4>/);
  const nextHtml = tail.split('data-fund-more')[0];
  const next = [...nextHtml.matchAll(/<button data-fund-question="([a-z]+)"[^>]*><strong>([\s\S]*?)<\/strong>/g)].map(m => ({ id: m[1] as FundQuestionId, title: plain(m[2]) }));
  const moreHtml = tail.split('data-fund-more')[1]?.split('</details>')[0] ?? '';
  const more = [...moreHtml.matchAll(/<button data-fund-question="[a-z]+"[^>]*>([\s\S]*?) →<\/button>/g)].map(m => plain(m[1]));
  // 다른 ETF 목록·자료 링크는 화면 틀이라 본문에서 뺀다.
  // 비교 표(dl)는 이 상품의 사실을 다른 상품 옆에 다시 놓는 틀이라 반복 검사 본문에서 빼고 따로 둔다(AI 읽기에는 함께 보낸다).
  const main = bodyHtml.split(/<details class="[^"]*_sources/)[0];
  return { title, body: plain(main.replace(/<dl>[\s\S]*?<\/dl>/g, ' ')), tables: [...main.matchAll(/<dl>[\s\S]*?<\/dl>/g)].map(m => plain(m[0])).join(' / '), next, more };
}
// 티커 뒤 조사는 글자로 읽을지 낱말로 읽을지 알 수 없어 틀리기 쉽다(HACK와).
const TICKER_JOSA = /\b[A-Z]{2,5}(?:와|과|이|가|을|를|은|는|으로|로)(?=[\s,.)])/g;

export type FundVisit = (fund: FundProfile, screen: FundScreen) => void;
export function auditFunds(visit?: FundVisit) {
  const f = new Findings();
  let paths = 0; let screens = 0;
  for (const fund of FUNDS) {
    // 화면은 지금 질문과 읽은 질문 묶음으로 정해진다(fundNextQuestions는 순서를 보지 않는다). 같은 화면은 한 번만 그린다.
    const drawn = new Map<string, FundScreen>();
    const walk = (trail: FundQuestionId[], history: FundScreen[]) => {
      const key = `${trail.at(-1) ?? ''}|${[...trail].sort().join(',')}`;
      let screen = drawn.get(key);
      if (!screen) { screen = parseFund(renderToStaticMarkup(createElement(FundExploration, { fund, symbol: fund.symbol, initialReading: { trail } }))); drawn.set(key, screen); }
      screens++;
      visit?.(fund, screen);
      const here = `${fund.symbol}: ${['한눈에', ...trail].join(' → ')}`;
      const readTitles = new Set([...history.map(h => h.title), screen.title]);
      for (const n of screen.next) if (readTitles.has(n.title)) f.add('읽은 질문을 버튼으로 다시 띄움', `${fund.symbol} · ${n.title}`, here);
      if (trail.length > 0) f.repeats(screen.body, history.map(h => h.body), here);
      // 대부분은 알파벳 이름으로 읽어 맞지만(SPY는), 낱말로 읽히는 티커(HACK)는 사람이 확인한다.
      for (const m of `${screen.title} ${screen.body}`.matchAll(TICKER_JOSA)) f.add('(참고) 티커 바로 뒤 조사', m[0], here);
      // 비교 화면은 다른 상품(지수·배수 상품)과 견주는 글이라 아래 두 규칙에서 뺀다.
      const own = trail.at(-1) === 'compare' ? '' : screen.body;
      if (fund.underlyingSymbol && /지수/.test(own.replace(/여러 회사를 묶은 지수|지수보다|지수가 아니라/g, ''))) f.add('한 회사 주가를 따르는 상품에 지수 표현', `${fund.symbol} · ${screen.title}`, here);
      if (!fund.multiple && /배수 변경|일일 [0-9]배/.test(own)) f.add('배수가 없는 상품에 배수 표현', `${fund.symbol} · ${screen.title}`, here);
      if (screen.next.length === 0) { paths++; return; }
      for (const n of screen.next) walk([...trail, n.id], [...history, screen!]);
    };
    walk([], []);
  }
  return { f, header: `ETF ${FUNDS.length}개 · 펼친 경로 ${paths}개 · 화면 ${screens}개` };
}

