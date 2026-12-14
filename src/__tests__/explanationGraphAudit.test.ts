/**
 * 산업 설명 이어 읽기 전수 점검.
 * 종목 상세에서 여는 것과 같은 조건(산업·종목·industryOnly)으로 시작해, 화면에 보이는 '다음'·'함께' 버튼을 끝까지 모두 눌러 본다.
 * 무작위 걷기는 경로 하나만 보므로, 여기서는 가능한 경로 전체를 펼쳐 규칙으로 센다. 운영 서버에는 접속하지 않는다.
 *
 *   EXPLANATION_AUDIT=1 npx vitest run src/__tests__/explanationGraphAudit.test.ts
 * 결과: artifacts/explanation-walks/graph-audit-YYYY-MM-DD.txt (커밋하지 않는다)
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import ContextExploration from '@/components/explore/ContextExploration';
import { EXPLORATION_TOPICS, sectorForTopic, type ExplorationId } from '@/lib/contextExploration';
import { SECTORS, classifiedSectors, sectorById } from '@/lib/sectorExploration';

const MAX_DEPTH = Number(process.env.EXPLANATION_AUDIT_DEPTH ?? 7);
const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
const plain = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// 매 화면 아래 붙는 해석 조건 문구는 화면 틀이라 반복 검사에서 뺀다.
const squash = (s: string) => s.replace(/\s+/g, '');
const FRAME = new Set(EXPLORATION_TOPICS.flatMap(topic => topic.condition.split(/(?<=[.?!])\s+/).map(squash)));
const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(s => s.length >= 15 && !FRAME.has(squash(s)));
const words = (s: string) => new Set(s.replace(/[^가-힣A-Za-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 2).map(w => w.replace(/(은|는|이|가|을|를|과|와|도|에|의|로|으로|에서|까지|부터|이나|나|만|요|해요|어요|아요)$/, '')));
const jaccard = (a: Set<string>, b: Set<string>) => { const inter = [...a].filter(w => b.has(w)).length; return inter / (a.size + b.size - inter || 1); };

type Screen = { title: string; sectorId?: string; body: string; sources: string; buttons: { title: string; reason: string }[]; rest: string[] };
function parse(html: string): Screen {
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

describe.skipIf(!process.env.EXPLANATION_AUDIT)('산업 설명 이어 읽기 전수 점검', () => {
  it('모든 시작점에서 버튼으로 갈 수 있는 경로를 펼쳐 규칙 위반을 센다', () => {
    const found = new Map<string, { rule: string; detail: string; paths: number; example: string }>();
    const add = (rule: string, detail: string, path: string) => {
      const key = `${rule}\u0000${detail}`; const hit = found.get(key);
      if (hit) hit.paths++; else found.set(key, { rule, detail, paths: 1, example: path });
    };
    const reasonTargets = new Map<string, Set<string>>();
    let renders = 0; let paths = 0; let screens = 0; const starts: string[] = [];
    // 종목 상세는 종목이 분류된 첫 산업으로 연다(StockCompanyOverview). 종목마다 한 번만 시작한다.
    const symbols = [...new Set(SECTORS.flatMap(s => s.companies))];
    for (const symbol of symbols) {
      const sector = classifiedSectors(symbol).sectors[0] ?? SECTORS.find(s => s.companies.includes(symbol))!;
      starts.push(`${symbol}@${sector.id}`);
      const kr = /\.K[SQ]$/.test(symbol);
      const walk = (trail: ExplorationId[], history: Screen[], visitedSectors: string[]) => {
        const html = renderToStaticMarkup(createElement(ContextExploration, { symbol, context: sector.name, topics: [`sector:${sector.id}`], industryOnly: true,
          initialReadingState: { trail: trail.map(topic => ({ topic })), expanded: true, catalogDismissed: false } } as never));
        renders++; screens++;
        const screen = parse(html);
        const here = `${symbol}@${sector.id}: ${[history[0]?.title ?? screen.title, ...trail].join(' → ')}`;
        const readTitles = new Set([...history.map(h => h.title), screen.title]);
        if (trail.length === 0 && screen.sectorId) visitedSectors = [screen.sectorId];
        const allowed = new Set(visitedSectors.flatMap(near));
        // 규칙 1: 읽던 산업(시작 산업과 직접 들어간 산업)과 연결되지 않은 산업의 질문을 버튼으로 띄움
        for (const b of screen.buttons) {
          const ids = byTitle.get(b.title) ?? [];
          if (ids.length !== 1) { add('제목으로 질문을 찾을 수 없음(제목 중복)', b.title, here); continue; }
          const target = sectorOf(ids[0]);
          if (target && !allowed.has(target)) add('연결 안 된 산업 질문을 버튼으로 띄움', `${sector.name} 읽는 중 → ${b.title}`, here);
          if (readTitles.has(b.title)) add('읽은 질문을 버튼으로 다시 띄움', b.title, here);
          // 규칙 6: 이유 문장이 앞 화면을 단정함('…을 알았다면')인데 앞 화면이 그 내용이 아님
          if (/알았다면/.test(b.reason) && !/어떤 회사들이 있나요\?$|어떤 회사인가요\?$|HBM/.test(screen.title)) add('이유 문장이 지금 화면과 맞지 않음', `${screen.title} → ${b.title}: ${b.reason}`, here);
          if (b.reason) reasonTargets.set(b.reason, new Set([...(reasonTargets.get(b.reason) ?? []), b.title]));
        }
        // 규칙 2: 읽은 질문을 '더 보기'에 다시 둠
        for (const r of screen.rest) if (readTitles.has(r)) add("읽은 질문을 '더 보기'에 다시 둠", r, here);
        // 규칙 3: 바로 앞 화면과 같은 문장 / 거의 같은 문장, 같은 경로의 더 앞 화면과 같은 문장
        const prev = history.at(-1);
        if (prev && trail.length > 0) {
          const mine = sentences(screen.body); const theirs = sentences(prev.body);
          for (const s of mine) {
            if (theirs.includes(s)) add('바로 앞 화면과 같은 문장', s, here);
            else { const close = theirs.find(t => jaccard(words(s), words(t)) >= 0.5); if (close) add('바로 앞 화면과 거의 같은 문장', `${s} ≈ ${close}`, here); }
            const earlier = history.slice(0, -1).find(h => sentences(h.body).includes(s));
            if (earlier && trail.length > 0) add('같은 경로의 앞 화면과 같은 문장', s, here);
          }
        }
        // 규칙 4: 국내 종목인데 미국 기준 설명·근거
        if (kr) {
          const m = screen.body.match(US_ONLY); if (m) add('국내 종목에 미국 기준 설명', `${screen.title} — ${m[0]}`, here);
          if (/SEC/.test(screen.sources)) add('국내 종목에 미국 SEC 근거', screen.title, here);
        }
        if (screen.buttons.length === 0 && screen.rest.length === 0) add('(참고) 이어 읽을 질문을 다 읽은 끝 화면', screen.title, here);
        if (trail.length >= MAX_DEPTH || screen.buttons.length === 0) { paths++; return; }
        for (const b of screen.buttons) {
          const ids = byTitle.get(b.title); if (!ids || ids.length !== 1) continue;
          const target = sectorOf(ids[0]);
          walk([...trail, ids[0]], [...history, screen], target ? [...visitedSectors, target] : visitedSectors);
        }
      };
      walk([], [], [sector.id]);
    }
    // 규칙 5: 서로 다른 질문 여러 개에 똑같이 붙은 이유 문장(질문과 맞지 않을 가능성이 큼)
    // 산업별 '수요 → 실적' 질문(41개)은 모두 같은 모양이라 공통 이유가 맞는다(2026-12-14 검토). 새 공통 이유만 표시한다.
    const REVIEWED_SHARED = new Set(['기업의 제품과 고객을 알았다면, 수요와 비용이 실적에 닿는 과정을 봐요.', '수요와 비용이 실적에 닿는 과정을 봐요.']);
    for (const [reason, titles] of reasonTargets) if (titles.size >= 4 && !REVIEWED_SHARED.has(reason)) add('여러 질문에 똑같이 붙은 이유 문장', `${reason} (${titles.size}개 질문)`, '');

    const rules = [...new Set([...found.values()].map(f => f.rule))];
    const lines = [`산업 설명 이어 읽기 전수 점검 · ${new Date().toISOString()}`,
      `시작점 ${starts.length}곳(산업별 대표 기업) · 깊이 ${MAX_DEPTH} · 펼친 경로 ${paths}개 · 화면 ${screens}개`, '',
      '규칙별 (서로 다른 문제 수 / 그 문제가 나온 경로 수)',
      ...rules.map(rule => { const hits = [...found.values()].filter(f => f.rule === rule); return `- ${rule}: ${hits.length}건 / ${hits.reduce((n, h) => n + h.paths, 0)}경로`; }), ''];
    for (const rule of rules) {
      lines.push(`===== ${rule}`);
      for (const f of [...found.values()].filter(f => f.rule === rule).sort((a, b) => b.paths - a.paths)) lines.push(`- [${f.paths}] ${f.detail}${f.example ? `\n    예: ${f.example}` : ''}`);
      lines.push('');
    }
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    mkdirSync('artifacts/explanation-walks', { recursive: true });
    writeFileSync(`artifacts/explanation-walks/graph-audit-${day}.txt`, lines.join('\n'));
    console.log(lines.slice(0, 4 + rules.length).join('\n'));
    expect(renders).toBeGreaterThan(0);
  }, 900_000);
});
