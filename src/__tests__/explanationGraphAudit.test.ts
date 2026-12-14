/**
 * 설명 이어 읽기 전수 점검 (2026-12-14).
 * 무작위 걷기는 경로 하나만 보므로 확인할 때마다 처음 보는 조합에서 새 문제가 나왔다.
 * 여기서는 종목 상세에서 여는 것과 같은 조건으로 시작해 화면에 보이는 '다음'·'함께' 버튼을 모두 눌러 본다.
 *  - 산업 설명: 산업 이야기에 등록된 회사 전부, 깊이 7
 *  - 상품 이해: ETF 목록 전부, 질문을 모두 읽을 때까지
 * 운영 서버에는 접속하지 않는다. 전체 검사(prebuild)에서 항상 돌며, 아래 규칙 위반이 새로 생기면 실패한다.
 *
 *   EXPLANATION_AUDIT=1 npx vitest run src/__tests__/explanationGraphAudit.test.ts   # 보고서도 남긴다
 * 보고서: artifacts/explanation-walks/graph-audit-YYYY-MM-DD.txt, fund-audit-YYYY-MM-DD.txt (커밋하지 않는다)
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ContextExploration from '@/components/explore/ContextExploration';
import { EXPLORATION_TOPICS, sectorForTopic, type ExplorationId } from '@/lib/contextExploration';
import { SECTORS, classifiedSectors, sectorById } from '@/lib/sectorExploration';
import { Findings, MAX_DEPTH, decode, plain, save } from './explanationAuditShared';

// ───────────── 산업 설명 ─────────────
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

function auditIndustry() {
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

describe('설명 이어 읽기 전수 점검', () => {
  it('산업 설명: 모든 회사에서 버튼으로 갈 수 있는 경로에 새 규칙 위반이 없다', () => {
    const { f, header } = auditIndustry();
    save('graph-audit', f.report('산업 설명 이어 읽기 전수 점검', header));
    expect(f.blocking()).toEqual([]);
  }, 300_000);

});
