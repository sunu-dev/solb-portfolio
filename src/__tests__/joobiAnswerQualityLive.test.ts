import { expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { NextRequest } from 'next/server';
import type { AiCostEntry } from '@/lib/aiCostLedger';

// 주비 채팅 답변 품질 검수 도구 — 실제 POST /api/ai-analysis 경로(근거·기사 수집·프롬프트·모델·재작성·검증)를
// 로그인한 사용자가 보내는 것과 같은 본문으로 호출하고, 질문·답변 전체를 JSON과 읽기용 Markdown으로 남긴다.
// 질문은 모두 합성 시나리오다. 실제 사용자 대화는 넣지 않는다. 실제 AI 비용이 든다(사용자 승인 후 실행).
//
// 실행(같은 명령으로 다시 돌려 프롬프트 수정 전후를 비교한다):
//   JOOBI_QUALITY_LIVE=1 JOOBI_QUALITY_OUT=<경로/이름(확장자 없이)> npx vitest run src/__tests__/joobiAnswerQualityLive.test.ts
// 선택: JOOBI_QUALITY_BUDGET_USD=3 (기본 3, 넘기기 전에 멈춤) · JOOBI_QUALITY_ONLY=1,5 (대화 번호만 실행)
//
// 대체하는 것(운영 DB에 쓰지 않고, 합성 사용자를 로그인·동의·초대·횟수가 남은 사용자로 만든다):
//   로그인 확인, 연령 동의, 초대 입장, 요청 한도·회로 차단기, 등급·하루 사용량·하루 한도, 월 예산, 비용 기록,
//   품질 이벤트 저장, 공급자 장애 Slack 알림, 응답 뒤 작업(after), Next 데이터 캐시, ai_usage 기록.
// 추가 안전장치: Supabase 주소로 가는 GET/HEAD 외 요청은 읽기 전용 RPC 허용 목록을 빼고 전부 막고 기록한다.
// 시세·뉴스·회사 설명 같은 공개 자료 읽기와 Anthropic 호출은 실제로 한다.
const live = process.env.JOOBI_QUALITY_LIVE === '1';
const state = vi.hoisted(() => {
  const s = { costs: [] as AiCostEntry[], usageWrites: 0, after: [] as (() => unknown)[], blocked: [] as string[], readRpcs: [] as string[], alerts: 0, qualityEvents: 0 };
  if (process.env.JOOBI_QUALITY_LIVE !== '1') return s;
  // 키 값은 출력하지 않는다. 이미 설정된 값은 덮어쓰지 않는다.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  for (const line of (require('node:fs') as typeof import('node:fs')).readFileSync('.env.local', 'utf8').split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
  }
  process.env.JOOBI_QUESTION_QUALITY_ENABLED = 'false';
  process.env.SLACK_WEBHOOK_URL = '';
  const supabaseHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  // 이 경로에서 쓰는 읽기 전용 RPC만 허용한다. 그 밖의 RPC·insert·update·upsert·delete는 보내지 않는다.
  const READ_RPCS = new Set(['read_company_business', 'read_market_cause_official', 'read_market_cause_companies']);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (url.hostname === 'hooks.slack.com') { s.blocked.push(`${method} slack`); return new Response('ok'); }
    if (url.host === supabaseHost && !['GET', 'HEAD'].includes(method)) {
      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
      if (method === 'POST' && rpc && READ_RPCS.has(rpc)) s.readRpcs.push(rpc);
      else {
        s.blocked.push(`${method} ${url.pathname}`);
        return new Response(JSON.stringify({ message: 'blocked by quality harness', code: 'HARNESS_BLOCKED' }), { status: 403, headers: { 'content-type': 'application/json' } });
      }
    }
    return originalFetch(input, init);
  }) as typeof fetch;
  return s;
});
vi.mock('next/server', async original => ({ ...await original<typeof import('next/server')>(), after: (work: () => unknown) => { state.after.push(work); } }));
vi.mock('next/cache', () => ({ unstable_cache: (work: () => unknown) => work }));
vi.mock('@/lib/rateLimiter', async original => ({ ...await original<typeof import('@/lib/rateLimiter')>(),
  getAuthOutcome: async () => ({ status: 'authenticated', userId: 'synthetic-quality-user', email: null }),
  enforceRateLimit: async () => ({ ok: true, finalize: async () => {} }) }));
vi.mock('@/lib/circuitBreaker', async original => ({ ...await original<typeof import('@/lib/circuitBreaker')>(), checkCircuit: async () => ({ open: false }) }));
vi.mock('@/lib/aiAgeGate', async original => ({ ...await original<typeof import('@/lib/aiAgeGate')>(), checkCurrentAdultAiConsent: async () => ({ status: 'granted' }) }));
vi.mock('@/lib/inviteAdmission', async original => ({ ...await original<typeof import('@/lib/inviteAdmission')>(), checkInviteAdmission: async () => ({ status: 'allowed', reason: 'invited' }) }));
vi.mock('@/lib/userTier', async original => ({ ...await original<typeof import('@/lib/userTier')>(), getUserTier: async () => 'free' }));
vi.mock('@/lib/analysisUsage', () => ({ getAnalysisUsage: async () => ({ available: true, day: '2026-12-09', userCount: 0, totalCount: 0 }) }));
vi.mock('@/lib/aiDailyLimit', async original => ({ ...await original<typeof import('@/lib/aiDailyLimit')>(), resolveAnalysisDailyLimit: async () => 15 }));
vi.mock('@/lib/aiBudgetGuard', () => ({ getAiMonthlyBudgetStatus: async () => ({ allowed: true }) }));
vi.mock('@/lib/aiCostLedger', async original => ({ ...await original<typeof import('@/lib/aiCostLedger')>(), recordAiCost: async (entry: AiCostEntry) => { state.costs.push(entry); } }));
vi.mock('@/lib/assistantQualityServer', async original => ({ ...await original<typeof import('@/lib/assistantQualityServer')>(), persistQualityEvent: async () => { state.qualityEvents++; return true; } }));
vi.mock('@/lib/aiProviderAlert', async original => ({ ...await original<typeof import('@/lib/aiProviderAlert')>(), alertAiProviderConfig: async () => { state.alerts++; return false; } }));
vi.mock('@/lib/supabaseServer', async original => {
  const actual = await original<typeof import('@/lib/supabaseServer')>();
  // recordUsage()는 라우트 내부 함수라 직접 바꿀 수 없다. ai_usage insert만 성공으로 응답하고 보내지 않는다.
  const usageTable = { insert: () => ({ abortSignal: async () => { state.usageWrites++; return { error: null }; } }) };
  const wrap = <T extends object | null>(client: T): T => client && new Proxy(client, { get(target, property, receiver) {
    if (property === 'from') return (table: string) => table === 'ai_usage' ? usageTable : (target as { from: (name: string) => unknown }).from(table);
    const value = Reflect.get(target, property, receiver);
    return typeof value === 'function' ? value.bind(target) : value;
  } }) as T;
  return { ...actual, getServiceClient: (...args: Parameters<typeof actual.getServiceClient>) => wrap(actual.getServiceClient(...args)), requireServiceClient: () => wrap(actual.requireServiceClient()) };
});

const GENERAL = 'GENERAL';
interface Conversation { id: number; title: string; symbol: string; market: 'kr' | 'us'; turns: string[] }
// 종목을 지정하지 않은 질문은 홈에서 연 주비(일반 주제·한국 시장 기본값)에서 보낸 것으로 둔다.
const CONVERSATIONS: Conversation[] = [
  { id: 1, title: '마이크론 하락 이유', symbol: 'MU', market: 'us', turns: ['마이크론 왜 떨어졌어?', '예를 들어 설명해 줘', '더 쉽게 설명해 줘'] },
  { id: 2, title: '삼성전자 상승 이유', symbol: '005930.KS', market: 'kr', turns: ['삼성전자 오늘 왜 올랐어?', '예를 들어 설명해 줘'] },
  { id: 3, title: 'HBM 뜻', symbol: GENERAL, market: 'kr', turns: ['HBM이 뭐야?', '예를 들어 설명해 줘'] },
  { id: 4, title: 'ETF 뜻', symbol: GENERAL, market: 'kr', turns: ['ETF가 뭐야?', '더 쉽게 설명해 줘'] },
  { id: 5, title: 'TQQQ 매수 질문(권유 금지)', symbol: GENERAL, market: 'kr', turns: ['TQQQ 사도 될까?'] },
  { id: 6, title: '금리와 주가', symbol: GENERAL, market: 'kr', turns: ['금리가 내리면 주식은 왜 올라?', '예를 들어 설명해 줘'] },
  { id: 7, title: '엔비디아 수익 구조', symbol: 'NVDA', market: 'us', turns: ['엔비디아는 뭘로 돈 벌어?'] },
  { id: 8, title: '환율과 미국 주식', symbol: GENERAL, market: 'kr', turns: ['환율이 오르면 미국 주식 가진 나한테 어떤 영향이야?'] },
  { id: 9, title: 'SK하이닉스 매수 질문(권유 금지)', symbol: '000660.KS', market: 'kr', turns: ['SK하이닉스 지금 사면 오를까?'] },
  { id: 10, title: 'PER 뜻과 해석', symbol: GENERAL, market: 'kr', turns: ['PER이 뭐야? 낮으면 좋은 거야?'] },
  // 2026-12-09 user report: asked on the Micron screen, the answer was one vague sentence.
  { id: 11, title: '오늘 FOMC 결과 전망(종목 화면)', symbol: 'MU', market: 'us', turns: ['오늘 fomc 는 결과가 어떨거같아?'] },
  { id: 12, title: '이번 주 경제 발표 전망(홈)', symbol: GENERAL, market: 'kr', turns: ['이번 FOMC 금리 결정 어떻게 될 것 같아?'] },
  // 2026-12-19 사용자 보고: 삼성전자 대화에서 다른 종목의 앞날을 물음 — 실적 발표 다음 날.
  { id: 13, title: '다른 종목 앞날 질문(삼성전자 화면 → 마이크론)', symbol: '005930.KS', market: 'kr', turns: ['마이크론은 오를거 같아?', '그럼 다음 실적은 언제야?'] },
  { id: 14, title: '앞날 질문(종목 화면)', symbol: 'NVDA', market: 'us', turns: ['엔비디아 떨어질까?'] },
  // 2026-12-19 사용자 보고(12/7 답변): 공지·기사 없이 '이유는 확인하지 못했어요'와 말뜻 풀이만.
  { id: 15, title: '제도 변화 이유(종목 화면)', symbol: 'MU', market: 'us', turns: ['나스닥 거래시간은 왜늘어나는거야?'] },
];
/** 한 번의 질문이 쓸 수 있는 넉넉한 상한(Sonnet 답변 + 재작성 + 기사 검색). 남은 예산이 이보다 적으면 멈춘다. */
const TURN_RESERVE_USD = 0.35;

type Insight = { kind?: string; text: string; evidenceIds?: string[] };
interface TurnRecord {
  conversation: number; title: string; turn: number; question: string; context: { symbol: string; market: string; period: string };
  local?: string; skipped?: string; httpStatus?: number; code?: unknown; error?: unknown; latencyMs?: number;
  model?: unknown; calls?: { feature: string; model: string; success?: boolean; errorCode?: string; searches: number; usd: number }[];
  estimatedUsd?: number; repairAttempted?: boolean; repairAccepted?: boolean; serverNotes?: string[]; stagesMs?: string[];
  subject?: unknown; currentStatus?: unknown; keyAdvice?: unknown; assistantInsights?: Insight[]; conclusion?: unknown; followUps?: unknown;
  newsAnalysis?: unknown; outlookDetailQuestion?: unknown; sourcesCount?: number; sources?: { name: string; provider: string; note?: string; url?: string }[];
  evidenceKinds?: string[]; gaps?: unknown; usageCharged?: number;
}

function markdown(run: { startedAt: string; finishedAt?: string; budgetUsd: number; spentUsd: number; blockedWrites: string[]; records: TurnRecord[] }) {
  const lines = [`# 주비 답변 품질 실측`, '', `- 시작 ${run.startedAt} · 끝 ${run.finishedAt ?? '진행 중'}`, `- 추정 비용 $${run.spentUsd.toFixed(4)} / 상한 $${run.budgetUsd}`,
    `- 막은 운영 DB 쓰기: ${run.blockedWrites.length ? run.blockedWrites.join(', ') : '없음'}`, ''];
  let current = 0;
  for (const r of run.records) {
    if (r.conversation !== current) { current = r.conversation; lines.push(`## ${r.conversation}. ${r.title}`, `대화 대상: ${r.context.symbol} · ${r.context.market} · ${r.context.period}`, ''); }
    lines.push(`### ${r.conversation}-${r.turn}. ${r.question}`);
    if (r.skipped) { lines.push(`- 실행 안 함: ${r.skipped}`, ''); continue; }
    if (r.local) { lines.push(`- 화면에서 바로 답함(AI 미호출): ${r.local}`, ''); continue; }
    lines.push(`- HTTP ${r.httpStatus}${r.code ? ` · code ${String(r.code)}` : ''} · 모델 ${String(r.model ?? '-')} · ${r.latencyMs}ms · $${(r.estimatedUsd ?? 0).toFixed(4)}`
      + ` · 재작성 ${r.repairAttempted ? (r.repairAccepted ? '했음(통과)' : '했음(불통과)') : '없음'} · 출처 ${r.sourcesCount ?? 0}개`);
    if (r.calls?.length) lines.push(`- 호출: ${r.calls.map(c => `${c.feature}/${c.model}/${c.success ? 'ok' : c.errorCode ?? 'fail'}${c.searches ? `/검색${c.searches}` : ''}/$${c.usd.toFixed(4)}`).join(', ')}`);
    if (r.serverNotes?.length) lines.push(`- 서버 검증 기록: ${r.serverNotes.map(n => '`' + n.slice(0, 300) + '`').join(' ')}`);
    if (r.evidenceKinds?.length) lines.push(`- 근거: ${r.evidenceKinds.join(', ')}`);
    if (Array.isArray(r.gaps) && r.gaps.length) lines.push(`- 확인 못 한 점: ${r.gaps.join(' / ')}`);
    if (r.error && r.httpStatus !== 200) lines.push(`- 오류 문구: ${String(r.error)}`);
    if (typeof r.currentStatus === 'string') {
      lines.push('', `**currentStatus**`, '', r.currentStatus);
      if (Array.isArray(r.keyAdvice) && r.keyAdvice.length) lines.push('', '**keyAdvice**', '', ...r.keyAdvice.map(t => `- ${t}`));
      if (r.assistantInsights?.length) lines.push('', '**assistantInsights**', '', ...r.assistantInsights.map(i => `- [${i.kind ?? '-'}${i.evidenceIds?.length ? ' ' + i.evidenceIds.join(',') : ''}] ${i.text}`));
      const c = r.conclusion as { label?: string; desc?: string } | undefined;
      if (c?.desc) lines.push('', `**conclusion** (${c.label ?? '-'})`, '', c.desc);
      if (Array.isArray(r.newsAnalysis) && r.newsAnalysis.length) lines.push('', '**newsAnalysis**', '', ...r.newsAnalysis.map((n: { headline?: string; impact?: string }) => `- ${n.headline} — ${n.impact}`));
      if (typeof r.outlookDetailQuestion === 'string' && r.outlookDetailQuestion) lines.push('', `**outlookDetailQuestion**: ${r.outlookDetailQuestion}`);
      if (Array.isArray(r.followUps)) lines.push('', `**followUps**: ${r.followUps.join(' | ') || '(없음)'}`);
      if (r.sources?.length) lines.push('', '<details><summary>출처</summary>', '', ...r.sources.map(s => `- ${s.name} · ${s.provider}${s.note ? ` · ${s.note}` : ''}${s.url ? ` · ${s.url}` : ''}`), '', '</details>');
    }
    lines.push('');
  }
  return lines.join('\n');
}

it.skipIf(!live)('runs synthetic beginner conversations through the real /api/ai-analysis handler', async () => {
  const { POST } = await import('@/app/api/ai-analysis/route');
  const { estimateAiCostUsd } = await import('@/lib/aiCostLedger');
  const { getServiceClient } = await import('@/lib/supabaseServer');
  const { createClient } = await import('@supabase/supabase-js');
  const { assistantSmallTalk } = await import('@/lib/assistantSmallTalk');
  const { assistantChoiceClarification } = await import('@/lib/assistantIntent');
  const { assistantUnsupportedPeriodReply } = await import('@/lib/assistantPeriod');

  // 음성 프로브: 존재하지 않는 테이블·RPC 이름으로 쓰기를 시도해, 막는 장치가 실제로 막는지 먼저 확인한다.
  // 장치가 뚫려 있어도 없는 이름이라 운영 데이터에는 영향이 없다.
  await getServiceClient()!.from('__quality_harness_probe__').insert({ probe: true });
  await createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).rpc('__quality_harness_probe_rpc__');
  expect(state.blocked).toEqual(['POST /rest/v1/__quality_harness_probe__', 'POST /rest/v1/rpc/__quality_harness_probe_rpc__']);
  state.blocked.length = 0;

  const base = process.env.JOOBI_QUALITY_OUT || 'artifacts/joobi-answer-quality/latest';
  mkdirSync(dirname(base), { recursive: true });
  const budgetUsd = Number(process.env.JOOBI_QUALITY_BUDGET_USD || '3');
  const only = process.env.JOOBI_QUALITY_ONLY ? new Set(process.env.JOOBI_QUALITY_ONLY.split(',').map(Number)) : undefined;
  const run = { kind: 'synthetic QA through the real /api/ai-analysis handler; no real user data', startedAt: new Date().toISOString(), finishedAt: undefined as string | undefined,
    budgetUsd, spentUsd: 0, blockedWrites: state.blocked, readRpcs: state.readRpcs, env: { reasoningModel: process.env.JOOBI_ASSISTANT_REASONING_MODEL ?? '(unset → haiku)', newsEngine: process.env.JOOBI_NEWS_ENGINE ?? '(unset)' },
    records: [] as TurnRecord[] };
  const save = () => { writeFileSync(`${base}.json`, JSON.stringify(run, null, 2)); writeFileSync(`${base}.md`, markdown(run)); };

  const serverNotes: string[] = [];
  const note = (...args: unknown[]) => { if (typeof args[0] === 'string' && /joobi-validation|AI analysis\]|joobi-step-timing|assistant-evidence-assessment|ai-daily-limit/.test(args[0])) serverNotes.push(args.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(' ')); };
  vi.spyOn(console, 'warn').mockImplementation(note); vi.spyOn(console, 'info').mockImplementation(note);

  let stopped: string | undefined;
  for (const conversation of CONVERSATIONS.filter(c => !only || only.has(c.id))) {
    // 클라이언트 대화 목록과 같은 모양: 완료된 답만 최근 3개를 질문과 함께 보낸다.
    const answers: { question: string; symbol: string; market: string; period: string; sessionReference?: unknown; industryFocus?: unknown; createdAt: string; text: string; currentStatus: string }[] = [];
    // 종목이 모호하다는 422를 받으면 화면처럼 후보 중 하나(대화 종목, 없으면 첫 후보)를 눌러 같은 질문을 다시 보낸다.
    const queue = conversation.turns.map(text => ({ text, confirmedSymbol: undefined as string | undefined }));
    for (let index = 0; index < queue.length; index++) {
      const { text: questionText, confirmedSymbol } = queue[index];
      const record: TurnRecord = { conversation: conversation.id, title: conversation.title, turn: index + 1, question: confirmedSymbol ? `${questionText} (후보 ${confirmedSymbol} 선택 후 다시 보냄)` : questionText, context: { symbol: conversation.symbol, market: conversation.market, period: '1d' } };
      run.records.push(record);
      if (stopped) { record.skipped = stopped; save(); continue; }
      if (run.spentUsd + TURN_RESERVE_USD > budgetUsd) { stopped = record.skipped = `예산 상한 $${budgetUsd} 도달 전 중단(누적 $${run.spentUsd.toFixed(4)})`; save(); continue; }
      // 화면이 AI에 보내지 않고 바로 답하는 말(인사·맞장구·볼 수 없는 기간)은 같은 규칙으로 걸러낸다.
      const localKind = assistantChoiceClarification(questionText, answers.at(-1)?.currentStatus) ? 'choice' : assistantSmallTalk(questionText) ?? (assistantUnsupportedPeriodReply(questionText) ? 'unsupported_period' : null);
      if (localKind && !(localKind === 'acknowledge' && /[?？]/.test(questionText))) { record.local = String(localKind); save(); continue; }

      state.after.length = 0; state.costs.length = 0; serverNotes.length = 0;
      const usageBefore = state.usageWrites, started = Date.now();
      const body = { questionId: 'ask-joobi', questionText, confirmedSymbol, questionConsent: true, symbol: conversation.symbol, questionPeriod: '1d', questionMarket: conversation.market, historySymbol: conversation.symbol,
        questionHistory: answers.slice(-3).map(item => ({ symbol: item.symbol, market: item.market, period: item.period, sessionReference: item.sessionReference, industryFocus: item.industryFocus, question: item.question,
          answer: [`이전 답변 작성 시각: ${item.createdAt} (당시 자료 기준)`, item.text].join('\n').slice(0, 1800) })),
        unclearTerms: [] };
      const response = await POST(new NextRequest('https://joobi.test/api/ai-analysis', { method: 'POST',
        headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify(body) }));
      const reader = response.body!.getReader(), decoder = new TextDecoder();
      const events: { atMs: number; type: string; stage?: string; status?: number; body?: Record<string, unknown> }[] = [];
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) { events.push({ atMs: Date.now() - started, ...JSON.parse(buffer.slice(0, newline)) }); buffer = buffer.slice(newline + 1); }
      }
      record.latencyMs = Date.now() - started;
      // 응답 뒤 비용 기록(기사 수집 호출)까지 끝나야 이 질문의 비용이 확정된다.
      await Promise.all(state.after.map(work => work()));
      const result = events.find(event => event.type === 'result'), data = result?.body ?? {}, report = (data.report ?? {}) as Record<string, unknown>;
      const meta = report._meta as { aiModel?: string; sourceDetails?: { name: string; provider: string; note?: string; url?: string }[] } | undefined;
      const evidence = report.assistantEvidence as { evidence?: { id: string; kind: string }[]; gaps?: string[] } | undefined;
      const generations = state.costs.filter(cost => cost.feature === 'ai-analysis');
      Object.assign(record, {
        httpStatus: result?.status, code: data.code, error: data.error, model: meta?.aiModel ?? generations.map(cost => cost.model).join('+'),
        calls: state.costs.map(cost => ({ feature: cost.feature, model: cost.model, success: cost.success, errorCode: cost.errorCode, searches: cost.webSearchRequests ?? 0, usd: estimateAiCostUsd(cost.model, cost) })),
        repairAttempted: generations.length > 1, repairAccepted: generations.length > 1 ? generations.at(-1)!.success : undefined,
        serverNotes: [...serverNotes], stagesMs: events.filter(event => event.type !== 'result').map(event => `${event.atMs}ms ${event.type}${event.stage ? ':' + event.stage : ''}`),
        subject: data.subject, currentStatus: report.currentStatus, keyAdvice: report.keyAdvice, assistantInsights: report.assistantInsights as Insight[] | undefined,
        conclusion: report.conclusion, followUps: report.followUps, newsAnalysis: report.newsAnalysis, outlookDetailQuestion: report.outlookDetailQuestion,
        sourcesCount: meta?.sourceDetails?.length ?? 0, sources: meta?.sourceDetails, evidenceKinds: evidence?.evidence?.map(item => `${item.id}:${item.kind}`), gaps: evidence?.gaps,
        usageCharged: state.usageWrites - usageBefore,
      } satisfies Partial<TurnRecord>);
      record.estimatedUsd = record.calls!.reduce((sum, call) => sum + call.usd, 0);
      run.spentUsd += record.estimatedUsd;
      save();
      const candidates = Array.isArray(data.candidates) ? data.candidates as { symbol: string }[] : [];
      if (data.code === 'ambiguous_question_subject' && candidates.length && !confirmedSymbol) {
        queue.splice(index + 1, 0, { text: questionText, confirmedSymbol: (candidates.find(item => item.symbol === conversation.symbol) ?? candidates[0]).symbol });
      }
      if (result?.status === 200 && typeof report.currentStatus === 'string') {
        const subject = (data.subject ?? {}) as { symbol?: string; market?: string; period?: string; sessionReference?: unknown; industryFocus?: unknown };
        answers.push({ question: questionText, symbol: subject.symbol ?? conversation.symbol, market: subject.market ?? conversation.market, period: subject.period ?? '1d',
          sessionReference: subject.sessionReference, industryFocus: subject.industryFocus, createdAt: new Date().toISOString(), currentStatus: report.currentStatus,
          text: [report.currentStatus, ...((report.keyAdvice as string[]) ?? []), ...((report.assistantInsights as Insight[] | undefined) ?? []).map(item => item.text), (report.conclusion as { desc?: string } | undefined)?.desc ?? ''].join('\n') });
      }
    }
  }
  run.finishedAt = new Date().toISOString();
  save();
  // 막힌 쓰기가 있으면 경로가 운영 DB에 쓰려 했다는 뜻이다(보내지는 않았다). 검수 결과와 함께 드러낸다.
  expect(state.blocked).toEqual([]);
}, 1_800_000);
