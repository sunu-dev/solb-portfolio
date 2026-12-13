#!/usr/bin/env node
/**
 * 설명 이어 읽기 무작위 걷기 (2026-12-13 사용자 요청).
 * 종목 하나를 무작위로 골라 사용자가 하듯 상세 → 상품/회사 이해 → '다음' 질문을 끝까지 눌러 읽고, 화면 글 전체를 남긴다.
 * 자동 표시: 바로 앞 화면과 같은 문장, 지시형 금지 표현, 이미 읽은 질문을 다시 '다음'으로 띄움, 화면 오류.
 * 자동 표시는 보조일 뿐이다. 남긴 글을 사람이(또는 Claude가) 처음부터 읽고 어색한 문장을 찾는다.
 *
 *   node scripts/walk-explanations.cjs                 # 운영(joobi.kr)에서 무작위 1개
 *   node scripts/walk-explanations.cjs TSLL            # 지정
 *   BASE=http://localhost:3132/ node scripts/walk-explanations.cjs
 * 결과: artifacts/explanation-walks/YYYY-MM-DD-<종목>.txt (커밋하지 않는다)
 * 운영 부하를 줄이려고 한 번에 한 종목, 페이지 하나만 연다.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function loadPlaywright() {
  try { return require('playwright'); } catch { /* not a project dependency */ }
  const root = path.join(require('node:os').homedir(), '.npm', '_npx');
  for (const dir of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const candidate = path.join(root, dir, 'node_modules', 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  throw new Error('playwright를 찾지 못했어요. 먼저 `npx playwright --version`을 한 번 실행해 주세요.');
}

/** 앱 코드에서 걷기 후보를 읽는다: ETF 목록 전체와 산업 이야기에 등록된 회사. */
function candidates() {
  const code = `
    import { FUNDS } from './src/lib/fundExploration';
    import { SECTORS } from './src/lib/sectorExploration';
    import { explorationCompany } from './src/lib/contextExploration';
    const companies = [...new Set(SECTORS.flatMap(s => s.companies))].map(symbol => ({ symbol, name: explorationCompany(symbol)?.name ?? symbol, kind: 'company' }));
    console.log(JSON.stringify([...FUNDS.map(f => ({ symbol: f.symbol, name: f.symbol, kind: 'fund' })), ...companies]));`;
  const out = execFileSync('npx', ['--yes', 'tsx', '-e', code], { encoding: 'utf8', cwd: path.join(__dirname, '..'), maxBuffer: 8e6 });
  return JSON.parse(out.trim().split('\n').at(-1));
}

const BANNED = [/(나눠|나누어) ?(봐요|보세요|봐야|보고)/, /(나눠|나누어)요/, /먼저 볼까요/, /부터 (살펴보세요|살펴봐요|볼까요)/, /그 하루 변화/, /(\S{2,})[ \t]+\1(?=[ \t\n])/];
const sentences = text => text.split(/(?<=[.?!])\s+|\n+/).map(s => s.trim()).filter(s => s.length >= 20 && /요[.?]$/.test(s));

async function main() {
  const base = process.env.BASE || 'https://joobi.kr/';
  const pool = candidates();
  const wanted = process.argv[2];
  const pick = wanted ? pool.find(item => item.symbol.toUpperCase() === wanted.toUpperCase()) ?? { symbol: wanted, name: wanted, kind: 'company' }
    : pool[Math.floor(Math.random() * pool.length)];
  const query = /\.(KS|KQ)$/.test(pick.symbol) ? pick.name : pick.symbol;
  const screens = []; const issues = []; const errors = [];
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('solb_onboarded', '1'); } catch { /* storage blocked */ } });
    const page = await ctx.newPage();
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(3500);
    await page.getByRole('button', { name: /검색/ }).first().click(); await page.waitForTimeout(700);
    await page.keyboard.type(query, { delay: 40 }); await page.waitForTimeout(1800); await page.keyboard.press('Enter'); await page.waitForTimeout(5000);
    screens.push({ title: '시세 탭 소개 카드', text: await page.locator('[data-stock-introduction]').first().innerText().catch(() => '(없음)') });
    await page.locator('nav[aria-label="종목 상세 탐색"] button').filter({ hasText: /상품 이해|회사 이해/ }).first().click(); await page.waitForTimeout(3000);

    const walk = async (section, buttonSelector, label) => {
      const seen = new Set();
      for (let step = 1; step <= 14; step++) {
        const next = section.locator(buttonSelector).first();
        if (!(await next.isVisible().catch(() => false))) break;
        const title = (await next.getAttribute('aria-label')) || (await next.innerText()).split('\n')[0];
        if (seen.has(title)) { issues.push(`${label} ${step}단계: 이미 읽은 질문을 다시 '다음'으로 띄움 — ${title}`); break; }
        seen.add(title); await next.scrollIntoViewIfNeeded(); await next.click(); await page.waitForTimeout(1500);
        screens.push({ title: `${label} ${step}. ${title}`, text: await section.innerText() });
      }
    };
    const fund = page.locator('[data-fund-exploration]').first();
    if (await fund.count()) {
      screens.push({ title: '상품 이해 첫 화면', text: await fund.innerText() });
      await walk(fund, 'button[data-fund-question]:visible', '상품');
      const link = fund.locator('a, button').filter({ hasText: /사업 →$/ }).first();
      await fund.getByRole('button', { name: '상품 구조로' }).click().catch(() => {});
      await fund.locator('button[data-fund-question="target"]:visible').first().click().catch(() => {});
      await page.waitForTimeout(1200);
      if (await link.isVisible().catch(() => false)) {
        const text = await link.innerText(); await link.click(); await page.waitForTimeout(4000); screens.push({ title: `회사 링크: ${text}`, text: '(종목 상세로 이동)' });
        await page.locator('nav[aria-label="종목 상세 탐색"] button').filter({ hasText: /회사 이해/ }).first().click(); await page.waitForTimeout(3000);
      }
    }
    const overview = page.locator('[data-company-overview]').first();
    if (await overview.isVisible().catch(() => false)) {
      const summaries = overview.locator(':scope details > summary');
      for (let i = 0; i < await summaries.count(); i++) { const s = summaries.nth(i); if (!/비교|둘러보기|그림/.test(await s.innerText())) { await s.click().catch(() => {}); await page.waitForTimeout(500); } }
      screens.push({ title: '회사 한눈에', text: await overview.innerText() });
      const entry = overview.locator('[data-explanation-entry] > summary').first();
      if (await entry.isVisible().catch(() => false)) {
        await entry.scrollIntoViewIfNeeded(); await entry.click(); await page.waitForTimeout(2500);
        const reader = overview.locator('[data-exploration-content]').first();
        screens.push({ title: `산업 첫 화면 (${(await entry.innerText()).replace(/\s+/g, ' ')})`, text: await reader.innerText() });
        await walk(reader, '[aria-label="연결된 질문"] button', '산업');
      }
    }
  } finally { await browser.close(); }

  // 자동 표시: 매 화면에 되풀이되는 안내(조건 문구·회사 카드)는 화면 틀이라 빼고, 바로 앞 화면과 같은 문장만 본다.
  // 답 본문만 비교한다: 질문 제목 다음 줄부터 '이 설명에서 한 걸음 더' 같은 다음 질문 목록 전까지.
  // 앞 화면의 '다음' 버튼 글이 이번 화면 제목이 되는 것은 정상이므로 버튼·목록·해석 조건은 뺀다.
  const answer = text => {
    const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
    const end = lines.findIndex(line => /^(이 설명에서 한 걸음 더|이 회사를 이해하는 다음 질문|먼저 이 질문부터|읽었던 설명 다시 보기)$/.test(line));
    return (end >= 0 ? lines.slice(0, end) : lines).filter(line => !/^산업을 이해하기 위한 일반적인|투자 추천이 아니에요\.$/.test(line)).join('\n');
  };
  const perScreen = screens.map(screen => new Set(sentences(answer(screen.text)).filter(s => !s.endsWith('?'))));
  const frame = new Set([...new Set(perScreen.flatMap(set => [...set]))].filter(s => perScreen.filter(set => set.has(s)).length >= Math.max(3, perScreen.length / 2)));
  perScreen.forEach((set, i) => {
    if (i === 0 || screens[i - 1].title === '시세 탭 소개 카드') return; // 시세 탭 카드는 다른 탭이라 비교하지 않는다
    for (const s of set) if (!frame.has(s) && perScreen[i - 1].has(s)) issues.push(`${screens[i].title}: 앞 화면과 같은 문장 — ${s}`);
  });
  screens.forEach(screen => { for (const rule of BANNED) { const m = screen.text.match(rule); if (m) issues.push(`${screen.title}: 표현 확인 — ${m[0]}`); } });
  errors.forEach(error => issues.push(`화면 오류 — ${error}`));

  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const dir = path.join(__dirname, '..', 'artifacts', 'explanation-walks'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${day}-${pick.symbol.replace(/[^A-Za-z0-9.-]/g, '_')}.txt`);
  const report = [`종목: ${pick.name} (${pick.symbol}) · ${pick.kind} · ${base} · ${new Date().toISOString()}`, `화면 ${screens.length}개 · 자동 표시 ${issues.length}건`, ...issues.map(i => `- ${i}`), '',
    ...screens.map(screen => `===== ${screen.title}\n${screen.text.replace(/\n{2,}/g, '\n')}`)].join('\n');
  fs.writeFileSync(file, report);
  console.log(`${pick.name} (${pick.symbol}) · 화면 ${screens.length}개 · 자동 표시 ${issues.length}건 → ${path.relative(process.cwd(), file)}`);
  for (const issue of issues) console.log(`- ${issue}`);
}
main().catch(error => { console.error(error); process.exit(1); });
