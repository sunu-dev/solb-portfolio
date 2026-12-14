/**
 * 설명 이어 읽기 전수 점검 (2026-12-14).
 * 무작위 걷기는 경로 하나만 보므로 확인할 때마다 처음 보는 조합에서 새 문제가 나왔다.
 * 여기서는 종목 상세에서 여는 것과 같은 조건으로 시작해 화면에 보이는 '다음'·'함께' 버튼을 모두 눌러 본다.
 *  - 산업 설명: 산업 이야기에 등록된 회사 전부, 깊이 7
 *  - 상품 이해: ETF 목록 전부, 질문을 모두 읽을 때까지
 * 운영 서버에는 접속하지 않는다. 전체 검사(prebuild)에서 항상 돌며, 아래 규칙 위반이 새로 생기면 실패한다.
 *
 *   EXPLANATION_AUDIT=1 npx vitest run src/__tests__/fundGraphAudit.test.ts   # 보고서도 남긴다
 * 보고서: artifacts/explanation-walks/graph-audit-YYYY-MM-DD.txt, fund-audit-YYYY-MM-DD.txt (커밋하지 않는다)
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import FundExploration from '@/components/explore/FundExploration';
import { FUNDS, type FundQuestionId } from '@/lib/fundExploration';
import { Findings, decode, plain, save } from './explanationAuditShared';

// ───────────── 상품 이해(ETF) ─────────────
type FundScreen = { title: string; body: string; next: { id: FundQuestionId; title: string }[]; more: string[] };
function parseFund(html: string): FundScreen {
  const title = decode(html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1].replace(/<[^>]+>/g, '') ?? '');
  const afterTitle = html.split(/<\/h3>/)[1] ?? '';
  const [bodyHtml, tail = ''] = afterTitle.split(/<h4>(?:이 설명에서 한 걸음 더|읽었던 설명 다시 보기|먼저 이 질문부터)<\/h4>/);
  const nextHtml = tail.split('data-fund-more')[0];
  const next = [...nextHtml.matchAll(/<button data-fund-question="([a-z]+)"[^>]*><strong>([\s\S]*?)<\/strong>/g)].map(m => ({ id: m[1] as FundQuestionId, title: plain(m[2]) }));
  const moreHtml = tail.split('data-fund-more')[1]?.split('</details>')[0] ?? '';
  const more = [...moreHtml.matchAll(/<button data-fund-question="[a-z]+"[^>]*>([\s\S]*?) →<\/button>/g)].map(m => plain(m[1]));
  // 다른 ETF 목록·자료 링크는 화면 틀이라 본문에서 뺀다.
  return { title, body: plain(bodyHtml.split(/<details class="[^"]*_sources/)[0]), next, more };
}
// 티커 뒤 조사는 글자로 읽을지 낱말로 읽을지 알 수 없어 틀리기 쉽다(HACK와).
const TICKER_JOSA = /\b[A-Z]{2,5}(?:와|과|이|가|을|를|은|는|으로|로)(?=[\s,.)])/g;

function auditFunds() {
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

describe('설명 이어 읽기 전수 점검', () => {
  it('상품 이해: 모든 ETF에서 버튼으로 갈 수 있는 경로에 새 규칙 위반이 없다', () => {
    const { f, header } = auditFunds();
    save('fund-audit', f.report('상품 이해(ETF) 이어 읽기 전수 점검', header));
    expect(f.blocking()).toEqual([]);
  }, 300_000);
});
