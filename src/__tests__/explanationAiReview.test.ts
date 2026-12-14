/**
 * 설명 글 조각 AI 전수 읽기 (2026-12-14).
 * 규칙 점검(explanationGraphAudit·fundGraphAudit)은 구조 문제만 잡는다. 문장 속 사실, 질문과 답의 어긋남, 어색한 한국어는
 * 사람이 읽어야 보인다. 그래서 전수 점검이 펼친 화면 가운데 서로 다른 글만 모아 Claude가 모두 읽고 문제를 표시한다.
 *  - 산업 설명: 서로 다른 화면마다 1건(그 화면을 여는 산업·시장과 다음 질문·이유를 함께 보냄)
 *  - 상품 이해: ETF마다 1건(그 상품의 서로 다른 화면 전부)
 * 운영 앱의 AI 예산 원장에는 기록되지 않는다. 비용은 sessionary/api-credit-usage.md에 직접 적는다.
 *
 *   EXPLANATION_AI_REVIEW=dry npx vitest run src/__tests__/explanationAiReview.test.ts   # 요청 수·글자 수만 센다
 *   EXPLANATION_AI_REVIEW=1   npx vitest run src/__tests__/explanationAiReview.test.ts   # 실제로 읽힌다
 *   EXPLANATION_AI_REVIEW_ONLY=fund|industry, EXPLANATION_AI_REVIEW_MATCH=정규식, EXPLANATION_AI_REVIEW_LIMIT=5 로 범위를 줄일 수 있다.
 * 결과: artifacts/explanation-walks/ai-review-YYYY-MM-DD.json·.txt (커밋하지 않는다)
 */
import { describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { auditFunds, auditIndustry } from './explanationAuditShared';

const MODE = process.env.EXPLANATION_AI_REVIEW;
const MODEL = 'claude-opus-5-5';
const PRICE = { input: 4 / 1e6, output: 20 / 1e6 };

const SYSTEM = `당신은 한국 주식 초보자를 위한 서비스 '주비'의 설명 글을 검수하는 편집자다.
주비의 원칙: 초보자가 이해하도록 쉬운 한국어로, 사실만 서술한다(매수·매도 권유, 앞날 단정, 근거 없는 수치 금지). 용어의 뜻 → 사건 → 영향이 전달되는 과정 → 내 투자와의 관계 순서로 설명한다.
사용자는 한 화면을 읽고 '다음 질문' 버튼을 눌러 이어 읽는다. 버튼 아래 작은 글은 그 질문으로 넘어가는 이유다.

다음 문제만 표시한다. 취향 차이, 더 좋게 쓸 수 있는 정도의 다듬기는 표시하지 않는다.
- 사실 오류: 상품·회사·지수·제도에 대한 틀린 설명, 다른 상품과 섞인 설명.
- 질문과 답 불일치: 화면 제목(질문)에 답하지 않거나, 다음 질문의 이유 문장이 그 질문 또는 지금 화면과 맞지 않음.
- 맥락 불일치: 이 화면을 여는 산업·시장(국내/미국)에 맞지 않는 설명(예: 국내 종목 화면에 미국 기준만 설명).
- 부자연스러운 문장: 초보자가 읽다 멈출 만큼 어색하거나 뜻이 모호한 한국어, 틀린 조사, 번역투.
- 중복: 같은 화면 안이나 이어 읽는 화면끼리 같은 뜻을 되풀이.
- 투자 권유·단정: 사라/팔라는 뜻, 수익 보장, 앞날 단정.
quote에는 화면 글을 그대로 옮긴다(30자 안팎). 문제가 없으면 issues를 빈 배열로 둔다.`;

const SCHEMA = {
  type: 'object',
  properties: {
    issues: { type: 'array', items: { type: 'object', properties: {
      screen: { type: 'string', description: '문제가 있는 화면의 제목' },
      kind: { type: 'string', enum: ['사실 오류', '질문과 답 불일치', '맥락 불일치', '부자연스러운 문장', '중복', '투자 권유·단정'] },
      severity: { type: 'string', enum: ['high', 'medium', 'low'], description: 'high: 틀린 정보·권유, medium: 독자가 오해하거나 멈춤, low: 어색하지만 이해는 됨' },
      quote: { type: 'string' }, problem: { type: 'string' }, suggestion: { type: 'string', description: '바꿀 문장(짧게)' },
    }, required: ['screen', 'kind', 'severity', 'quote', 'problem', 'suggestion'], additionalProperties: false } },
  },
  required: ['issues'], additionalProperties: false,
} as const;

type Job = { id: string; group: 'industry' | 'fund'; prompt: string };
type Issue = { screen: string; kind: string; severity: string; quote: string; problem: string; suggestion: string };

function collectJobs(): Job[] {
  const jobs: Job[] = [];
  const only = process.env.EXPLANATION_AI_REVIEW_ONLY;
  if (only !== 'fund') {
    // 같은 화면(제목+본문)을 여는 산업·시장과, 그 화면에서 보이는 다음 질문·이유를 모은다.
    const screens = new Map<string, { title: string; body: string; contexts: Set<string>; next: Set<string> }>();
    auditIndustry((ctx, screen) => {
      const key = `${screen.title}\n${screen.body}`;
      const entry = screens.get(key) ?? { title: screen.title, body: screen.body, contexts: new Set<string>(), next: new Set<string>() };
      entry.contexts.add(`${ctx.kr ? '국내' : '미국'} 종목 · ${ctx.sectorName} 산업을 읽는 중`);
      for (const b of screen.buttons) entry.next.add(`${b.title}${b.reason ? ` — 이유: ${b.reason}` : ''}`);
      screens.set(key, entry);
    });
    let n = 0;
    for (const s of screens.values()) jobs.push({ id: `industry-${++n}`, group: 'industry', prompt:
      `[산업 설명 화면]\n제목(질문): ${s.title}\n본문: ${s.body}\n\n이 화면이 열리는 맥락(${s.contexts.size}가지): ${[...s.contexts].slice(0, 12).join(' / ')}${s.contexts.size > 12 ? ' …' : ''}\n\n이 화면에서 보이는 다음 질문 버튼:\n${[...s.next].map(x => `- ${x}`).join('\n') || '(없음)'}` });
  }
  if (only !== 'industry') {
    const funds = new Map<string, { facts: string; screens: Map<string, { body: string; next: Set<string> }> }>();
    auditFunds((fund, screen) => {
      const entry = funds.get(fund.symbol) ?? { facts: `${fund.symbol} · ${fund.name} · 종류 ${fund.kind} · 투자 대상 ${fund.target}${fund.multiple ? ` · 일일 ${fund.multiple}배` : ''}${fund.underlyingSymbol ? ` · 기준 종목 ${fund.underlyingSymbol}` : ''}`, screens: new Map() };
      const s = entry.screens.get(screen.title) ?? { body: screen.body + (screen.tables ? `\n[비교 표] ${screen.tables}` : ''), next: new Set<string>() };
      for (const x of screen.next) s.next.add(x.title);
      entry.screens.set(screen.title, s);
      funds.set(fund.symbol, entry);
    });
    for (const [symbol, f] of funds) jobs.push({ id: `fund-${symbol}`, group: 'fund', prompt:
      `[ETF 상품 이해 화면 묶음]\n상품 정보(주비 자료): ${f.facts}\n\n${[...f.screens].map(([title, s]) => `### ${title}\n${s.body}\n다음 질문 버튼: ${[...s.next].join(' / ') || '(없음)'}`).join('\n\n')}` });
  }
  // 고친 곳만 다시 읽힐 때: 요청 id나 본문에 맞는 정규식(예: 'fund-(VB|VO)$|LNG').
  const match = process.env.EXPLANATION_AI_REVIEW_MATCH ? new RegExp(process.env.EXPLANATION_AI_REVIEW_MATCH) : undefined;
  const picked = match ? jobs.filter(job => match.test(job.id) || match.test(job.prompt)) : jobs;
  const limit = Number(process.env.EXPLANATION_AI_REVIEW_LIMIT ?? 0);
  return limit ? picked.slice(0, limit) : picked;
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>) {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

describe.skipIf(!MODE)('설명 글 조각 AI 전수 읽기', () => {
  it('서로 다른 화면을 모두 읽고 문제를 표시한다', async () => {
    const jobs = collectJobs();
    const chars = jobs.reduce((n, j) => n + j.prompt.length, 0);
    console.log(`요청 ${jobs.length}건 (산업 ${jobs.filter(j => j.group === 'industry').length} · ETF ${jobs.filter(j => j.group === 'fund').length}) · 글자 ${chars.toLocaleString()}`);
    if (MODE === 'dry') { expect(jobs.length).toBeGreaterThan(0); return; }

    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const match = line.match(/^(ANTHROPIC_API_KEY)=(.*)$/);
      if (match) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
    }
    const client = new Anthropic({ maxRetries: 4 });
    let input = 0; let output = 0; let done = 0; const failed: string[] = [];
    const results = await pool(jobs, 12, async job => {
      try {
        const response = await client.messages.parse({
          model: MODEL, max_tokens: 16000, system: SYSTEM,
          messages: [{ role: 'user', content: job.prompt }],
          output_config: { format: jsonSchemaOutputFormat(SCHEMA), effort: 'medium' },
        } as never) as unknown as { parsed_output: { issues: Issue[] } | null; usage: { input_tokens: number; output_tokens: number }; stop_reason: string };
        input += response.usage.input_tokens; output += response.usage.output_tokens;
        if (++done % 25 === 0) console.log(`${done}/${jobs.length} · 약 $${(input * PRICE.input + output * PRICE.output).toFixed(2)}`);
        if (!response.parsed_output) { failed.push(`${job.id}: ${response.stop_reason}`); return { job, issues: [] as Issue[] }; }
        return { job, issues: response.parsed_output.issues };
      } catch (error) { failed.push(`${job.id}: ${String(error).slice(0, 200)}`); return { job, issues: [] as Issue[] }; }
    });
    const cost = input * PRICE.input + output * PRICE.output;
    const issues: (Issue & { id: string })[] = results.flatMap(r => r.issues.map(issue => ({ id: r.job.id, ...issue })));
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    mkdirSync('artifacts/explanation-walks', { recursive: true });
    const suffix = process.env.EXPLANATION_AI_REVIEW_MATCH ? '-recheck' : '';
    writeFileSync(`artifacts/explanation-walks/ai-review-${day}${suffix}.json`, JSON.stringify({ model: MODEL, jobs: jobs.length, failed, input, output, cost, issues }, null, 2));
    const order = { high: 0, medium: 1, low: 2 } as Record<string, number>;
    const lines = [`설명 글 AI 전수 읽기 · ${MODEL} · 요청 ${jobs.length}건 · 실패 ${failed.length}건 · 입력 ${input.toLocaleString()} · 출력 ${output.toLocaleString()} 토큰 · 약 $${cost.toFixed(2)}`,
      ...['high', 'medium', 'low'].map(sev => `- ${sev}: ${issues.filter(i => i.severity === sev).length}건`), '',
      // 같은 틀에서 나온 문장은 여러 상품에 똑같이 나오므로 인용문으로 묶어 한 번만 보여 준다.
      ...[...Map.groupBy(issues, i => `${i.kind}\u0000${i.quote.replace(/\s+/g, '')}`).values()]
        .sort((a, b) => order[a[0].severity] - order[b[0].severity] || b.length - a.length)
        .map(group => { const i = group[0]; return `[${i.severity}] ${i.kind} · ${group.length}곳 (${group.slice(0, 6).map(g => g.id).join(', ')}${group.length > 6 ? ' …' : ''}) · ${i.screen}\n  “${i.quote}”\n  문제: ${i.problem}\n  제안: ${i.suggestion}`; }),
      ...(failed.length ? ['', '실패:', ...failed] : [])];
    writeFileSync(`artifacts/explanation-walks/ai-review-${day}${suffix}.txt`, lines.join('\n'));
    console.log(lines.slice(0, 4).join('\n'));
    expect(failed.length).toBeLessThan(jobs.length);
  }, 3_600_000);
});
