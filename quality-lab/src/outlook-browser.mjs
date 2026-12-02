// Replay a captured two-turn server response through the real chat UI, without using a model.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const [inputFile, target = 'http://127.0.0.1:3087', directory] = process.argv.slice(2);
if (!inputFile) throw new Error('실제 전망·후속 답변이 담긴 JSON 경로가 필요합니다.');
const base = new URL(target);
if (!['localhost', '127.0.0.1'].includes(base.hostname) || base.protocol !== 'http:') throw new Error('로컬 검수 서버만 사용할 수 있습니다.');
const output = directory || path.join(path.dirname(inputFile), 'browser');
const turns = JSON.parse(await fs.readFile(inputFile, 'utf8'));
assert.equal(turns.length, 2);
assert.ok(turns.every(turn => turn.status === 200 && turn.report?.currentStatus));
assert.equal(turns[0].report.followUps[0], turns[1].question);
await fs.mkdir(output, { recursive: true });

const user = { id: '11111111-1111-4111-8111-111111111111', role: 'authenticated', aud: 'authenticated',
  email: 'fixture@example.invalid', app_metadata: {}, user_metadata: {}, created_at: turns[0].report.assistantEvidence.checkedAt };
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const session = { access_token: [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: user.id, role: user.role, exp: expiresAt }), 'fixture'].join('.'),
  refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user };

async function run(browser, width, theme) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: theme, locale: 'ko-KR',
    timezoneId: 'Asia/Seoul', bypassCSP: true, serviceWorkers: 'block' });
  const history = [];
  const requests = [];
  const errors = [];
  const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  try {
    await context.addInitScript(value => {
      localStorage.setItem('sb-qa-auth-token', JSON.stringify(value));
      localStorage.setItem('solb_onboarded', 'true');
    }, session);
    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === 'https://qa.invalid') {
        if (url.pathname.startsWith('/auth/')) return json(route, user);
        if (url.pathname.endsWith('/rpc/save_joobi_conversation')) {
          const row = req.postDataJSON();
          history.push({ id: row.p_id, seq: history.length + 1, context: row.p_context, answer: row.p_answer, created_at: new Date().toISOString() });
          return json(route, true);
        }
        if (url.pathname.endsWith('/joobi_conversation_history')) return json(route, history.slice().reverse());
        if (url.pathname.endsWith('/user_consents')) return json(route, ['age_18_plus:v2', 'terms:v5', 'privacy:v5'].map(item => {
          const [consent_type, version] = item.split(':'); return { consent_type, version };
        }));
        if (url.pathname.endsWith('/user_portfolios')) return json(route, [{ user_id: user.id, invited_by_code: 'fixture',
          portfolio_history: [], daily_snapshots: [], stocks: { investing: [], watching: [], sold: [] }, updated_at: user.created_at }]);
        return json(route, []);
      }
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname === '/api/config') return json(route, { config: { service_mode: 'beta', invite_required: 'true' } });
      if (url.pathname === '/api/me/admin') return json(route, { isAdmin: false });
      if (url.pathname === '/api/me/access') return json(route, { access: 'allowed' });
      if (url.pathname === '/api/ai-analysis') {
        if (req.method() !== 'POST') return json(route, { success: true, remaining: 3 - requests.length, dailyLimit: 3 });
        const turn = turns[requests.length];
        requests.push(req.postDataJSON());
        if (!turn || requests.at(-1).questionText !== turn.question) {
          errors.push('unexpected question'); return route.abort();
        }
        const events = [];
        if (turn.preview) events.push({ type: 'preview', preview: turn.preview });
        events.push({ type: 'result', status: 200, body: { success: true, report: turn.report, subject: turn.subject,
          dailyLimit: 3, remaining: 3 - requests.length, day: new Date().toISOString().slice(0, 10), tier: 'free' } });
        return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify(event)).join('\n') + '\n' });
      }
      if (url.pathname.startsWith('/api/')) return json(route, { success: true, items: [] });
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const openChat = () => page.getByRole('button', { name: '주비에게 물어보기', exact: true }).first().click();
    await page.goto(base.href);
    await openChat();
    if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
    const chat = page.getByRole('dialog', { name: '주비에게 물어보기', exact: true });
    const capture = state => chat.screenshot({ path: path.join(output, width + '-' + state + '.png'), animations: 'disabled' });
    await chat.getByText('오늘 3회 남음', { exact: true }).waitFor();
    await chat.locator('textarea').fill(turns[0].question);
    await chat.locator('textarea').press('Enter');
    const article = chat.locator('article').first();
    const source = article.locator('a[data-answer-source]').first();
    await source.waitFor({ timeout: 15000 });
    const sourceUrl = await source.getAttribute('href');
    const cited = turns[0].report.assistantInsights.find(claim => claim.kind === 'observation' && turns[0].report.currentStatus.startsWith(claim.text));
    assert.ok(turns[0].report.assistantEvidence.evidence.some(item => cited?.evidenceIds.includes(item.id) && item.url === sourceUrl));
    assert.ok((await source.boundingBox()).height >= 44);
    const detail = article.locator('[data-answer-background]');
    const summary = detail.locator(':scope > summary');
    const detailTitle = turns[0].report.outlookDetailQuestion;
    assert.ok(detailTitle && (await summary.innerText()).includes(detailTitle));
    assert.equal(await detail.getAttribute('open'), null);
    const detailSentences = Array.from(new Intl.Segmenter('ko', { granularity: 'sentence' })
      .segment(turns[0].report.keyAdvice[0]), segment => segment.segment.trim().replace(/\s+/g, ' '));
    const checkDetail = async container => {
      const displayed = (await container.innerText()).replace(/\s+/g, ' ');
      let from = 0;
      for (const sentence of detailSentences) {
        const index = displayed.indexOf(sentence, from);
        assert.ok(index >= from, '상세 설명에서 누락되거나 순서가 달라진 문장: ' + sentence);
        from = index + sentence.length;
      }
    };
    await capture('closed');
    const [openedSource, sourceRequest] = await Promise.all([
      page.waitForEvent('popup'),
      context.waitForEvent('request', req => req.url() === sourceUrl && req.isNavigationRequest()),
      source.click(),
    ]);
    assert.equal(sourceRequest.url(), sourceUrl);
    await openedSource.close();
    await summary.press('Enter');
    assert.ok(await detail.evaluate(element => element.open));
    await checkDetail(detail);
    const detailSourceUrls = [...new Set(turns[0].report.assistantInsights.filter(claim => claim !== cited)
      .flatMap(claim => claim.evidenceIds)
      .map(id => turns[0].report.assistantEvidence.evidence.find(item => item.id === id))
      .filter(item => ['article', 'publication'].includes(item?.kind)).map(item => item.url))];
    const checkDetailLinks = async container => {
      const visibleUrls = await container.locator('a:visible').evaluateAll(links => links.map(link => link.href));
      for (const url of detailSourceUrls) assert.ok(visibleUrls.includes(url), '상세 설명에서 출처를 열 수 없습니다: ' + url);
    };
    await checkDetailLinks(detail);
    await capture('open');
    await summary.press('Space');
    assert.equal(await detail.getAttribute('open'), null);
    assert.equal(requests.length, 1);

    await chat.getByRole('button', { name: turns[1].question, exact: true }).click();
    const second = chat.locator('article').nth(1);
    const price = turns[1].report.assistantEvidence.price;
    await second.locator('[data-price-day="' + price.day + '"]').first().waitFor();
    assert.ok((await second.innerText()).includes(price.label));
    assert.deepEqual(requests[1].questionHistory.at(-1).industryFocus, turns[0].subject.industryFocus);
    await capture('follow-up');
    assert.ok(await chat.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.reload();
    await openChat();
    await chat.getByRole('button', { name: '이전 대화', exact: true }).click();
    const archive = page.getByRole('dialog', { name: '이전 대화', exact: true });
    await archive.locator('summary').filter({ hasText: turns[0].question }).click();
    assert.equal(await archive.locator('a[data-answer-source]').first().getAttribute('href'), sourceUrl);
    await archive.locator('[data-answer-background] > summary').first().click();
    const savedDetail = archive.locator('[data-answer-background][open]').first();
    await checkDetail(savedDetail);
    await checkDetailLinks(savedDetail);
    assert.equal(requests.length, 2);
    assert.deepEqual(errors, []);
    return { width, theme, sent: requests.length, sourceUrl, detailTitle, priceSymbol: price.symbol, priceDay: price.day, restored: true };
  } finally { await context.close(); }
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const results = [];
  for (const [width, theme] of [[390, 'light'], [320, 'dark'], [1280, 'light']]) results.push(await run(browser, width, theme));
  await fs.writeFile(path.join(output, 'checks.json'), JSON.stringify(results, null, 2));
  console.table(results.map(({ width, theme, sent, restored }) => ({ width, theme, sent, restored })));
} finally { await browser.close(); }
