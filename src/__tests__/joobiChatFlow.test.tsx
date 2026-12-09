import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';

// Handler-level harness, not a substitute for browser layout or React lifecycle tests.
const h = vi.hoisted(() => ({ values: [] as unknown[], refs: [] as { current: unknown }[], cursor: 0, refCursor: 0, remaining: 3,
  session: vi.fn(), refresh: vi.fn(), accept: vi.fn(), fetch: vi.fn(), copyDraft: vi.fn(), stocks: [] as { symbol: string; name: string; demo?: boolean }[] }));
vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, useId: () => 'qa-chat', useEffect: () => {}, useCallback: (callback: unknown) => callback,
    useState: (initial: unknown) => {
      const index = h.cursor++;
      if (!(index in h.values)) h.values[index] = typeof initial === 'function' ? initial() : initial;
      return [h.values[index], (next: unknown) => { h.values[index] = typeof next === 'function' ? next(h.values[index]) : next; }];
    },
    useRef: (initial: unknown) => h.refs[h.refCursor++] ?? (h.refs[h.refCursor - 1] = { current: initial }),
  };
});
vi.mock('@/components/learning/JoobiConversationProvider', async () => {
  const React = await import('react');
  return { useJoobiConversation: () => {
    const [question, setQuestion] = React.useState('');
    const [answers, setAnswers] = React.useState<unknown[]>([]);
    return { question, setQuestion, answers, setAnswers, copyDraftTo: h.copyDraft, clear: () => { setQuestion(''); setAnswers([]); } };
  } };
});
vi.mock('@/hooks/useAnalysisQuota', () => ({ useAnalysisQuota: () => ({ remaining: h.remaining, status: 'ready', refresh: h.refresh, acceptResponse: h.accept }) }));
vi.mock('@/components/learning/PersonalLearningProvider', () => ({ usePersonalDictionary: () => ({ owner: 'qa-owner', entries: [] }) }));
vi.mock('@/store/portfolioStore', () => ({ usePortfolioStore: (select: (s: unknown) => unknown) => select({ stocks: { investing: h.stocks, watching: [] } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: h.session } } }));
import { GENERAL_SUBJECT } from '@/lib/assistantQuestion';
import AskJoobi from '@/components/learning/AskJoobi';
import JoobiAnswerBody from '@/components/learning/JoobiAnswerBody';
import AnswerFeedback from '@/components/learning/AnswerFeedback';

type Node = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function nodes(tree: ReactNode): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as Node;
  return [node, ...nodes(node.props.children)];
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? text((node as Node).props.children) : '';
}
function render(props: { symbol?: string; name?: string } = { symbol: 'MU' }) {
  h.cursor = 0; h.refCursor = 0;
  return nodes(AskJoobi({ ...props, embedded: true }));
}
function latestReply() {
  const body = render().findLast(node => node.type === JoobiAnswerBody);
  return body ? renderToStaticMarkup(body) : '';
}
function fill(question: string) {
  const input = render().find(node => node.type === 'textarea')!;
  (input.props.onChange as (event: unknown) => void)({ target: { value: question } });
}
function submit() { (render().find(node => node.type === 'form')!.props.onSubmit as (event: unknown) => void)({ preventDefault() {} }); }
function click(label: string) {
  const button = render().find(node => node.type === 'button' && text(node.props.children) === label)!;
  expect(button).toBeDefined();
  if (button.props.disabled) return;
  if (button.props.type === 'submit') submit();
  else (button.props.onClick as (event: unknown) => void)({ preventDefault() {} });
}
function openOptions() {
  const trigger = render().find(node => node.type === 'button' && node.props['aria-label'] === '대화 설정')!;
  (trigger.props.onClick as () => void)();
}
function closeOptions() {
  const panel = render().find(node => node.props.title === '대화 대상과 기간')!;
  (panel.props.onClose as () => void)();
}
function chooseStock(symbol: string) {
  openOptions();
  const select = render().find(node => node.type === 'select' && node.props.id === 'qa-chat-stock')!;
  (select.props.onChange as (event: unknown) => void)({ target: { value: symbol } });
  closeOptions();
}
beforeEach(() => {
  h.values = []; h.refs = []; h.cursor = 0; h.refCursor = 0; h.remaining = 3;
  h.session.mockReset().mockResolvedValue({ data: { session: { user: { id: 'qa-owner' }, access_token: 'test-only-token' } } });
  h.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true, report: { currentStatus: '시험용 설명', keyAdvice: [], conclusion: { desc: '시험용 결론' } } }) });
  h.accept.mockClear(); h.refresh.mockClear(); h.copyDraft.mockClear(); h.stocks = [];
  vi.stubGlobal('fetch', h.fetch);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps a verified detail name for the initial chat only, including its scope, greeting and selector', () => {
  const entry = { symbol: '340810.KQ', name: '시선AI' };
  h.stocks = [{ symbol: '005930.KS', name: '삼성전자' }];
  const first = render(entry);
  expect(text(first.find(node => node.props.id === 'qa-chat-scope'))).toContain('시선AI');
  expect(text(first.find(node => node.type === 'h3'))).toContain('시선AI, 어떤 점이 궁금하세요?');
  const trigger = first.find(node => node.props['aria-label'] === '대화 설정')!;
  (trigger.props.onClick as () => void)();
  const options = render(entry);
  expect(text(options.find(node => node.type === 'option' && node.props.value === entry.symbol))).toContain('시선AI');
  const select = options.find(node => node.type === 'select' && node.props.id === 'qa-chat-stock')!;
  (select.props.onChange as (event: unknown) => void)({ target: { value: '005930.KS' } });
  const switched = render(entry);
  expect(text(switched.find(node => node.props.id === 'qa-chat-scope'))).toContain('삼성전자');
  expect(text(switched.find(node => node.type === 'h3'))).not.toContain('시선AI');
});

it('preserves a saved rating and reason while opening, closing and retrying the feedback editor', async () => {
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  const feedback = () => {
    h.cursor = 0;
    h.refCursor = 0;
    return nodes(AnswerFeedback({ receipt: 'fixture', question: '질문 원문', answer: '답변 원문' }));
  };
  const editor = () => feedback().find(node => node.props['data-feedback-editor'] !== undefined);
  const button = (label: string) => feedback().find(node => node.type === 'button' && text(node.props.children) === label);
  const press = (node?: Node) => {
    expect(node).toBeDefined();
    (node!.props.onClick as () => void)();
  };

  press(button('아쉬워요'));
  await vi.waitFor(() => expect(editor()?.props['aria-expanded']).toBe(false));
  expect(button('내용이 부족해요')).toBeUndefined();
  press(editor());
  h.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: '잠시 후 다시 시도해 주세요.' }) });
  press(button('내용이 부족해요'));
  await vi.waitFor(() => expect(feedback().some(node => node.props.role === 'alert')).toBe(true));
  expect(editor()?.props['aria-expanded']).toBe(true);
  press(button('내용이 부족해요'));
  await vi.waitFor(() => expect(text(editor()?.props.children)).toContain('내용이 부족해요'));
  expect(editor()?.props['aria-expanded']).toBe(false);
  press(editor());
  press(editor());
  press(editor());
  expect(button('내용이 부족해요')?.props['aria-pressed']).toBe(true);
  press(button('내용이 부족해요'));
  expect(editor()?.props['aria-expanded']).toBe(false);
  expect(h.fetch.mock.calls.map(call => JSON.parse(call[1].body))).toEqual(
    [null, 'insufficient', 'insufficient'].map(reason => ({ action: 'rating', receipt: 'fixture', rating: -1, reason })),
  );
});

it('sends the first question once from the form with visible transmission notice', async () => {
  fill('마이크론을 쉽게 설명해주세요');
  expect(render().some(node => node.type === 'p' && text(node.props.children).includes('버튼이나 Enter로 보내면'))).toBe(true);
  expect(render().find(node => node.type === 'textarea')!.props['aria-describedby']).toBe('qa-chat-consent');
  submit(); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  expect(h.fetch).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(h.fetch.mock.calls[0][1].body);
  expect(payload.questionConsent).toBe(true); expect(payload.symbol).toBe('MU');
  expect(payload.questionHistory).toEqual([]);
  expect(payload).not.toHaveProperty('holdings');
});

it('keeps the visible conversation and sends only three prior exchanges on follow-up', async () => {
  for (let index = 1; index <= 5; index++) {
    fill(`시험 질문 ${index}`); submit();
    await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(index));
  }
  const turns = render().filter(node => node.type === 'section' && String(node.props['aria-label']).endsWith('번째 질문과 답변'));
  expect(turns).toHaveLength(5);
  expect(turns.map(node => text(node.props.children).match(/시험 질문 \d/)?.[0])).toEqual(['시험 질문 1','시험 질문 2','시험 질문 3','시험 질문 4','시험 질문 5']);
  expect(render().filter(node => node.type === 'h3').map(node => text(node.props.children))).toEqual(
    ['1번째 주비 답변', '2번째 주비 답변', '3번째 주비 답변', '4번째 주비 답변', '5번째 주비 답변']);
  const payload = JSON.parse(h.fetch.mock.calls[4][1].body);
  expect(payload.questionHistory.map((item: { question: string }) => item.question)).toEqual(['시험 질문 2','시험 질문 3','시험 질문 4']);
});

it('starts with collapsed settings and requires a real send action after choosing an example', () => {
  const initial = render();
  expect(initial.filter(node => node.type === 'details').every(node => !node.props.open)).toBe(true);
  expect(initial.some(node => node.type === 'select')).toBe(false);
  openOptions();
  expect(render().find(node => node.type === 'select' && node.props.id === 'qa-chat-stock')!.props.value).toBe('MU');
  closeOptions();
  click('이 종목을 쉽게 설명해 주세요');
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('이 종목을 쉽게 설명해 주세요');
  expect(h.fetch).not.toHaveBeenCalled(); expect(h.session).not.toHaveBeenCalled();
});

it('ignores form submission when no questions remain, including keyboard submission', () => {
  h.remaining = 0; fill('시험 질문'); submit();
  expect(h.fetch).not.toHaveBeenCalled(); expect(h.session).not.toHaveBeenCalled();
  expect(render().find(node => node.type === 'button' && text(node.props.children) === '물어보기')!.props.disabled).toBe(true);
  click('물어보기'); expect(h.fetch).not.toHaveBeenCalled();
});

it('keeps Korean composition and Shift+Enter out of the send shortcut', () => {
  const keydown = render().find(node => node.type === 'textarea')!.props.onKeyDown as (event: unknown) => void;
  const requestSubmit = vi.fn();
  const event = (shiftKey: boolean, isComposing: boolean, keyCode = 13) => ({ key: 'Enter', shiftKey, nativeEvent: { isComposing, keyCode }, preventDefault: vi.fn(), currentTarget: { form: { requestSubmit } } });
  keydown(event(false, true)); keydown(event(false, false, 229)); keydown(event(true, false));
  expect(requestSubmit).not.toHaveBeenCalled();
  keydown(event(false, false)); expect(requestSubmit).toHaveBeenCalledOnce();
});

it('keeps the sent bubble separate from the next draft and does not erase that draft on reply', async () => {
  let finish!: (value: unknown) => void;
  h.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fill('마이크론은 어떤 회사예요?'); submit();
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  fill('그러면 주요 고객은 누구예요?'); submit();
  expect(h.fetch).toHaveBeenCalledOnce();
  expect(render().some(node => node.type === 'p' && text(node.props.children) === '보낸 질문: 마이크론은 어떤 회사예요?')).toBe(true);
  finish({ ok: true, json: async () => ({ success: true, report: { currentStatus: '시험용 답변', keyAdvice: [], conclusion: { desc: '' } } }) });
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('그러면 주요 고객은 누구예요?');
});

it('ignores a late answer after stopping and restores the question for editing', async () => {
  let finish!: (value: unknown) => void;
  h.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fill('마이크론은 어떤 회사예요?'); submit();
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  click('중단');
  expect(h.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('마이크론은 어떤 회사예요?');
  finish({ ok: true, json: async () => ({ success: true, report: { currentStatus: '늦게 온 답변', keyAdvice: [], conclusion: { desc: '' } } }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(h.accept).not.toHaveBeenCalled();
  expect(render().some(node => text(node.props.children).includes('늦게 온 답변'))).toBe(false);
});

it('selects a registered ticker without typing it and sends only that ticker with the question', async () => {
  h.stocks = [{ symbol: 'MU', name: '마이크론' }, { symbol: 'SOXL', name: 'SOXL' }, { symbol: 'DEMO', name: '샘플', demo: true }];
  fill('왜 떨어졌어?');
  chooseStock('SOXL');
  expect(h.copyDraft).toHaveBeenCalledWith('SOXL:us:1d');
  expect(h.fetch).not.toHaveBeenCalled();
  expect(render().some(node => node.type === 'button' && text(node.props.children).includes('샘플'))).toBe(false);
  click('물어보기');
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  const body = JSON.parse(h.fetch.mock.calls[0][1].body);
  expect(body.symbol).toBe('SOXL'); expect(body.questionText).toBe('왜 떨어졌어?');
  expect(body).not.toHaveProperty('stocks'); expect(body).not.toHaveProperty('holdings');
});

it('shows authentication failure at the composer and preserves the draft', async () => {
  h.session.mockResolvedValueOnce({ data: { session: null } });
  fill('시험 질문'); click('물어보기');
  await vi.waitFor(() => expect(render().some(node => node.props.role === 'alert' && text(node.props.children).includes('로그인한 뒤'))).toBe(true));
  expect(h.fetch).not.toHaveBeenCalled();
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('시험 질문');
});


it('restores the draft and refreshes usage after an unreadable server response', async () => {
  h.fetch.mockResolvedValueOnce({ ok: false, status: 504, json: async () => { throw new SyntaxError('HTML gateway response'); } });
  fill('마이크론 왜떨어져?'); click('물어보기');
  await vi.waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(1));
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('마이크론 왜떨어져?');
  const alert = render().find(node => node.props.role === 'alert')!;
  expect(text(alert.props.children)).toContain('답변 서버');
  expect(text(alert.props.children)).not.toContain('남은 횟수');
});

it('reports session lookup failure without implying the model rejected the question', async () => {
  h.session.mockRejectedValueOnce(new Error('session unavailable'));
  fill('마이크론 왜떨어져?'); click('물어보기');
  await vi.waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(1));
  expect(h.fetch).not.toHaveBeenCalled();
  expect(text(render().find(node => node.props.role === 'alert')!.props.children)).toContain('로그인 상태');
});

it('does not offer the rewrite the reader just asked for again', async () => {
  fill('시험 질문'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  fill('예를 들어 설명해 줘'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  const labels = render().filter(node => node.type === 'button').map(node => text(node.props.children));
  expect(labels).toContain('더 쉽게 설명해 줘');
  expect(labels).not.toContain('예를 들어 설명해 줘');
});

it('shows the next question while available and keeps the answer readable when the allowance runs out', async () => {
 fill('시험 질문'); submit();
 await vi.waitFor(()=>expect(h.accept).toHaveBeenCalledOnce());
 const choices = render().find(node => node.props['aria-labelledby'] === 'qa-chat-followup-title')!;
 const more = nodes(choices.props.children).find(node => node.type === 'details')!;
 expect(more.props.open).toBeFalsy();
 expect(nodes(more.props.children).filter(node => node.type === 'button').map(node => text(node.props.children))).toEqual(['예를 들어 설명해 줘']);
 h.remaining=0;
 const tree=render();
 expect(tree.some(node => node.props['aria-labelledby'] === 'qa-chat-followup-title')).toBe(false);
 expect(tree.some(node=>node.props.role==='region'&&String(node.props['aria-label']).includes('스크롤'))).toBe(true);
 expect(tree.some(node=>node.type==='section'&&String(node.props['aria-label']).endsWith('번째 질문과 답변'))).toBe(true);
});


it('shows the daily limit once while preserving the unanswered draft', async () => {
 h.accept.mockImplementationOnce(() => { h.remaining = 0; });
 h.fetch.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ success: false, code: 'daily_user_limit', remaining: 0, error: '오늘 질문을 모두 사용했어요. 내일 다시 물어볼 수 있어요.' }) });
 fill('다시 물어볼 질문'); click('물어보기');
 await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
 const tree = render();
 expect(tree.find(node => node.type === 'textarea')!.props.value).toBe('다시 물어볼 질문');
 expect(tree.filter(node => node.props.role === 'alert')).toHaveLength(0);
 expect(tree.filter(node => node.type === 'p' && text(node.props.children) === '오늘 질문을 모두 사용했어요. 내일 다시 물어볼 수 있어요.')).toHaveLength(1);
});


it('refreshes uncertain usage after a structured server failure without automatically resending', async () => {
  h.fetch.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ success: false, code: 'usage_record_failed', error: '이용 횟수 기록을 확인하지 못했어요.' }) });
  fill('마이크론 왜 떨어져?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  expect(h.refresh).toHaveBeenCalledOnce();
  expect(h.fetch).toHaveBeenCalledOnce();
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('마이크론 왜 떨어져?');
});

it('keeps a failed question available for explicit retry without erasing the next draft', async () => {
  let finish!: (value: unknown) => void;
  h.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fill('마이크론은 왜 떨어져?'); click('물어보기');
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  fill('그럼 반도체 전체는 어때?');
  finish({ ok: false, status: 502, json: async () => ({ success: false, error: '답변을 확인하지 못했어요.' }) });
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('그럼 반도체 전체는 어때?');
  expect(render().some(node => node.type === 'p' && text(node.props.children).includes('마이크론은 왜 떨어져?'))).toBe(true);
  click('이 질문 다시 보내기');
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(2));
  expect(JSON.parse(h.fetch.mock.calls[1][1].body).questionText).toBe('마이크론은 왜 떨어져?');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('그럼 반도체 전체는 어때?');
});


it('does not repeat a failed retry on double click or after the daily allowance is exhausted', async () => {
  h.fetch.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ success: false, error: '시험 실패' }) });
  fill('마이크론 왜 떨어져?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  h.remaining = 0;
  click('이 질문 다시 보내기');
  expect(h.fetch).toHaveBeenCalledOnce();
  h.remaining = 2;
  let finish!: (value: unknown) => void;
  h.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const retry = render().find(node => node.type === 'button' && text(node.props.children) === '이 질문 다시 보내기')!;
  (retry.props.onClick as () => void)(); (retry.props.onClick as () => void)();
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(2));
  finish({ ok: true, json: async () => ({ success: true, report: { currentStatus: '시험 답변', keyAdvice: [], conclusion: { desc: '' } } }) });
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
});

it('clears a failed question when switching the conversation subject', async () => {
  h.stocks = [{ symbol:'MU', name:'마이크론' }, { symbol:'SOXL', name:'SOXL' }];
  h.fetch.mockResolvedValueOnce({ ok:false, status:502, json:async()=>({ success:false,error:'시험 실패' }) });
  fill('마이크론 왜 떨어져?'); click('물어보기');
  await vi.waitFor(()=>expect(h.accept).toHaveBeenCalledOnce());
  chooseStock('SOXL');
  expect(render().some(node=>node.type==='button'&&text(node.props.children)==='이 질문 다시 보내기')).toBe(false);
});

it('switches scope and period without granting consent or sending a draft', () => {
  fill('보내지 않은 질문');
  openOptions();
  const select = render().find(node => node.type === 'select' && node.props.id === 'qa-chat-stock')!;
  (select.props.onChange as (e: unknown) => void)({ target: { value: GENERAL_SUBJECT } });
  closeOptions();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.session).not.toHaveBeenCalled();
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('보내지 않은 질문');
});

it('answers a greeting or thanks on screen without consent, a request, or a used question', async () => {
  fill('안녕!'); submit();
  expect(h.fetch).not.toHaveBeenCalled(); expect(h.session).not.toHaveBeenCalled(); expect(h.accept).not.toHaveBeenCalled();
  let turns = render().filter(node => node.type === 'section' && String(node.props['aria-label']).endsWith('번째 질문과 답변'));
  expect(turns).toHaveLength(1);
  expect(latestReply()).toContain('안녕하세요, 주비예요.');
  expect(text(turns[0].props.children)).toContain('질문 횟수는 쓰지 않았어요');
  expect(latestReply()).not.toContain('참고 자료');
  expect(latestReply()).not.toContain('연결된 원문');
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('');
  // The first real question still needs the explicit consent button.
  expect(render().some(node => node.type === 'button' && text(node.props.children) === '물어보기')).toBe(true);

  fill('마이크론을 쉽게 설명해주세요'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  fill('ㅇㅇ 알겠어 고마워'); submit();
  fill('그럼 메모리는 뭐야?'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  expect(h.fetch).toHaveBeenCalledTimes(2);
  // Local turns stay visible but are never sent as conversation history.
  const payload = JSON.parse(h.fetch.mock.calls[1][1].body);
  expect(payload.questionHistory.map((item: { question: string }) => item.question)).toEqual(['마이크론을 쉽게 설명해주세요']);
  turns = render().filter(node => node.type === 'section' && String(node.props['aria-label']).endsWith('번째 질문과 답변'));
  expect(turns).toHaveLength(4);
});

it('sends a one-word reply to the server when Joobi has just asked something, instead of a canned reply', async () => {
  h.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, report: { currentStatus: '더 사면 한 종목에 묶이는 돈이 늘어요. 이 돈을 1년 안에 써야 하나요?', keyAdvice: [], conclusion: { desc: '' } } }) });
  fill('지금 더 사도 될까요?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  // "네" is the answer to Joobi's question: one character is enough here, and it is a real turn with history.
  fill('네');
  expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(false);
  submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  const payload = JSON.parse(h.fetch.mock.calls[1][1].body);
  expect(payload.questionText).toBe('네');
  expect(payload.questionHistory.map((item: { question: string }) => item.question)).toEqual(['지금 더 사도 될까요?']);
  // After an answer that asks nothing, the same word is small talk again and costs nothing.
  fill('네'); submit();
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(latestReply()).toContain('더 궁금한 점이 생기면');
  // A puzzled "네?" is not an acknowledgement.
  fill('네?'); submit();
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(3));
});

it('keeps an acknowledgement free and local even when Joobi has just asked something', async () => {
  const asking = { ok: true, json: async () => ({ success: true, report: { currentStatus: '더 사면 한 종목에 묶이는 돈이 늘어요.\n이 돈을 1년 안에 써야 하나요?', keyAdvice: ['다음 실적을 확인해 보세요.'], conclusion: { desc: '' } } }) };
  h.fetch.mockResolvedValue(asking);
  fill('지금 더 사도 될까요?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  // 2026-11-12 재검토: 주비가 되물은 뒤에는 "알겠어요"까지 서버로 가 횟수가 차감됐다.
  for (const word of ['알겠어요', '아하', '그렇구나', '좋아요']) { fill(word); submit(); }
  expect(h.fetch).toHaveBeenCalledTimes(1);
  // A single character that is not a yes or no cannot be sent.
  fill('ㅋ');
  expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(true);
  submit();
  expect(h.fetch).toHaveBeenCalledTimes(1);
});

it('answers 네 on screen when no questions are left, instead of doing nothing', async () => {
  h.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, report: { currentStatus: '이 돈을 1년 안에 써야 하나요?', keyAdvice: [], conclusion: { desc: '' } } }) });
  fill('지금 더 사도 될까요?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  h.remaining = 0;
  fill('네'); submit();
  expect(h.fetch).toHaveBeenCalledTimes(1);
  expect(latestReply()).toContain('더 궁금한 점이 생기면');
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('');
});

it('treats a greeting followed by a real question as a question', async () => {
  fill('안녕! 주식 처음인데 뭐부터 하면 돼?'); submit();
  expect(render().filter(node => node.type === 'section')).toHaveLength(0);
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  expect(JSON.parse(h.fetch.mock.calls[0][1].body).questionText).toBe('안녕! 주식 처음인데 뭐부터 하면 돼?');
});

it('keeps the price move it showed while waiting with the answer, and does not repeat it on the next turn', async () => {
  const preview = { day: '2026-11-10', baselineDay: '2026-11-03', sessionState: 'closed', prices: [{ symbol: 'MU', label: '마이크론', changePercent: -3.2 }, { symbol: '^GSPC', label: '미국 대형주 시장(S&P 500)', changePercent: -0.4 }] };
  const stream = () => new Response([{ type: 'stage', stage: 'sources' }, { type: 'preview', preview }, { type: 'result', status: 200, body: { success: true, report: { currentStatus: '시험용 설명', keyAdvice: [], conclusion: { desc: '시험용 결론' } } } }]
    .map(line => JSON.stringify(line)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
  h.fetch.mockImplementation(async () => stream());
  fill('마이크론은 왜 떨어졌어요?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  const strips = () => render().filter(node => node.type === JoobiAnswerBody && renderToStaticMarkup(node).includes('aria-label="마이크론 주가"'));
  expect(strips()).toHaveLength(1);
  // The same numbers are already visible in the answer above.
  fill('그게 왜 중요해요?'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  expect(strips()).toHaveLength(1);
});

it('shows the company name in the stock selector and selected subject', () => {
  h.stocks = [{ symbol: '005930.KS', name: '005930.KS' }, { symbol: 'UNKNOWN', name: '새 회사' }];
  openOptions();
  expect(text(render().find(node => node.type === 'option' && node.props.value === '005930.KS'))).toBe('삼성전자 (005930.KS)');
  expect(text(render().find(node => node.type === 'option' && node.props.value === 'UNKNOWN'))).toBe('새 회사 (UNKNOWN)');
});

it('asks for a choice locally, even with no quota, and sends the explicit choice with the original context', async () => {
  h.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, report: {
    currentStatus: '이미 가진 주식이 있고 더 사려는 건가요, 아니면 처음 사려는 건가요?', keyAdvice: [], conclusion: { desc: '' },
  } }) });
  fill('지금 사도 될까요?'); click('물어보기');
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  h.remaining = 0;
  for (const reply of ['네', '네', '아니요']) {
    fill(reply);
    expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(false);
    submit();
    expect(latestReply()).toContain('두 가지 중 어느 쪽인지 말씀해 주세요.');
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.accept).toHaveBeenCalledTimes(1);
  }
  h.remaining = 2;
  fill('처음 사려는 거예요'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  const payload = JSON.parse(h.fetch.mock.calls[1][1].body);
  expect(payload.questionText).toBe('처음 사려는 거예요');
  expect(payload.questionHistory).toHaveLength(1);
  expect(payload.questionHistory[0].answer).toContain('아니면 처음 사려는 건가요?');
});


it('cancels the stop click default action and allows a corrected question after a late response', async () => {
  let finish!: (value: unknown) => void;
  h.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fill('잘못 적은 질문'); submit();
  await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
  const stop = render().find(node => node.type === 'button' && text(node.props.children) === '중단')!;
  const preventDefault = vi.fn();
  (stop.props.onClick as (event: unknown) => void)({ preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(render().some(node => node.type === 'button' && text(node.props.children) === '중단')).toBe(false);
  expect(render().some(node => node.props.role === 'status' && text(node.props.children).includes('멈췄어요'))).toBe(true);
  fill('고쳐 적은 질문'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledOnce());
  finish({ ok: true, json: async () => ({ success: true, report: { currentStatus: '폐기할 답변', keyAdvice: [], conclusion: { desc: '' } } }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(h.accept).toHaveBeenCalledOnce();
  expect(render().some(node => node.type === 'p' && text(node.props.children).includes('폐기할 답변'))).toBe(false);
});

it('sends a labelled follow-up once with the previous exchange and keeps a typed draft intact', async () => {
  const followUp = '계약 규모는 공개됐나요?';
  const second = '계약 기간은 얼마나 되나요?';
  h.fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, report: {
    currentStatus: '공급 계약 관련 보도가 있어요.', keyAdvice: [], conclusion: { desc: '' }, followUps: [followUp, second],
  } }) });
  fill('시선AI가 왜 올랐어?'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  fill('내가 작성 중인 질문');
  click(followUp);
  expect(h.fetch).toHaveBeenCalledTimes(1);
  expect(render().find(node => node.type === 'textarea')!.props.value).toBe('내가 작성 중인 질문');
  fill('');
  expect(render().some(node => node.type === 'p' && text(node.props.children).includes('질문 1회를 사용해요'))).toBe(true);
  const group = render().find(node => node.props['aria-labelledby'] === 'qa-chat-followup-title')!;
  const choices = nodes(group.props.children);
  const disclosure = choices.find(node => node.type === 'details')!;
  expect(disclosure.props.open).toBeFalsy();
  expect(nodes(disclosure.props.children).filter(node => node.type === 'button').map(node => text(node.props.children)))
    .toEqual([second, '더 쉽게 설명해 줘', '예를 들어 설명해 줘']);
  const chooseFirst = choices.find(node => node.type === 'button' && text(node.props.children) === followUp)!.props.onClick as () => void;
  chooseFirst(); chooseFirst();
  expect(render().some(node => node.props['aria-labelledby'] === 'qa-chat-followup-title')).toBe(false);
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  expect(h.fetch).toHaveBeenCalledTimes(2);
  const payload = JSON.parse(h.fetch.mock.calls[1][1].body);
  expect(payload.questionText).toBe(followUp);
  expect(payload.questionHistory).toHaveLength(1);
  expect(payload).not.toHaveProperty('confirmedSymbol');
});

it('lets an exhausted member send a free greeting and clearly labels the exhausted composer', () => {
  h.remaining = 0;
  expect(render().some(node => node.props['aria-label'] === '질문 예시')).toBe(false);
  expect(render().find(node => node.type === 'textarea')!.props.placeholder).toContain('내일');
  fill('안녕하세요');
  expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(false);
  submit();
  expect(h.session).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
});

it('anchors a completed two-day follow-up to the final evidence even without a streamed price preview', async () => {
  const price = { symbol: 'MU', label: '마이크론', currency: 'USD', day: '2026-11-24', baselineDay: '2026-11-23',
    price: 105, changePercent: 5, sessionState: 'closed', at: '2026-11-24T21:00:00Z' };
  const report = { currentStatus: '11월 25일 하락 이유는 알 수 없어요.', keyAdvice: [], conclusion: { desc: '' },
    assistantEvidence: { version: 1, symbol: 'MU', period: '1d', price, checkedAt: '2026-11-25T18:01:00Z', comparisons: [], evidence: [], gaps: [],
      otherWindow: { reference: 'latest', period: '1d', price: { ...price, day: '2026-11-25', baselineDay: price.day,
        sessionState: 'intraday', at: '2026-11-25T18:00:00Z', changePercent: -2, price: 102.9 } } } };
  h.fetch.mockImplementation(async () => new Response(JSON.stringify({ success: true, report }), { headers: { 'Content-Type': 'application/json' } }));
  for (const [index, question] of ['어제랑 오늘 왜 움직였어요?', '그 두 날 움직인 이유를 쉽게 설명해줘요.'].entries()) {
    fill(question); submit();
    await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(index + 1));
    const page = latestReply();
    expect(page).toContain('오늘 장중');
    expect(page).toContain('11월 25일 오후 1시 가격은 11월 24일 종가보다 2.00% 낮았어요.');
    expect(page.replace(/<[^>]*>/g, '').split('11월 25일 하락 이유는 알 수 없어요.')).toHaveLength(2);
  }
  expect(h.fetch).toHaveBeenCalledTimes(2);
});

it('answers a day or span it cannot price on screen, offers supported periods, and sends only the chosen one', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-12-02T01:00:00Z'));
  try {
    for (const [question, opening] of [
      ['삼성전자 그저께 왜 떨어졌어?', '그저께 하루만 따로 떼어 보는 건 아직 못 해요.'],
      ['이틀 전에 왜 떨어졌어?', '이틀 전 하루만 따로 떼어 보는 건 아직 못 해요.'],
      ['지난 금요일에 왜 떨어졌어?', '지난 금요일 하루만 따로 떼어 보는 건 아직 못 해요.'],
      ['11월 27일에 왜 떨어졌어?', '11월 27일 하루만 따로 떼어 보는 건 아직 못 해요.'],
      ['11/27 왜 떨어졌어?', '11월 27일 하루만 따로 떼어 보는 건 아직 못 해요.'],
      ['2주 동안 왜 빠졌어?', '2주 전체 흐름을 한 번에 보는 건 아직 못 해요.'],
      ['3개월 동안 어땠어?', '3개월 전체 흐름을 한 번에 보는 건 아직 못 해요.'],
      ['올해 얼마나 올랐어?', '올해 전체 흐름을 한 번에 보는 건 아직 못 해요.'],
    ]) {
      fill(question); submit();
      const shown = latestReply().replace(/<[^>]*>/g, '');
      expect(shown).toContain(opening);
      expect(shown).toContain('주비는 오늘, 어제, 최근 5거래일, 지난주, 최근 한 달의 주가 움직임을 설명할 수 있어요.');
    }
    expect(h.fetch).not.toHaveBeenCalled(); expect(h.session).not.toHaveBeenCalled(); expect(h.accept).not.toHaveBeenCalled();
    const turns = render().filter(node => node.type === 'section' && String(node.props['aria-label']).endsWith('번째 질문과 답변'));
    expect(turns).toHaveLength(8);
    expect(text(turns.at(-1)!.props.children)).toContain('질문 횟수는 쓰지 않았어요');
    // Before consent the choice only fills the composer; the supported question is then sent as usual.
    click('최근 한 달 동안 얼마나 올랐어?');
    expect(h.fetch).not.toHaveBeenCalled();
    expect(render().find(node => node.type === 'textarea')!.props.value).toBe('최근 한 달 동안 얼마나 올랐어?');
    submit();
    await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
    const payload = JSON.parse(h.fetch.mock.calls[0][1].body);
    expect(payload.questionText).toBe('최근 한 달 동안 얼마나 올랐어?');
    expect(payload.questionHistory).toEqual([]);
  } finally { vi.useRealTimers(); }
});

it('still answers an unsupported period with no questions left, and keeps 지난주 for the next turn', async () => {
  h.remaining = 0;
  fill('그저께 왜 떨어졌어?');
  expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(false);
  submit();
  expect(latestReply()).toContain('하루만 따로 떼어 보는 건 아직 못 해요.');
  expect(h.fetch).not.toHaveBeenCalled(); expect(h.session).not.toHaveBeenCalled();
  h.remaining = 3;
  h.fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, subject: { symbol: '005930.KS', market: 'kr', period: '5d', sessionReference: 'lastWeek' },
    report: { currentStatus: '11월 20일 종가와 11월 27일 종가를 비교하면 지난주에는 내렸어요.', keyAdvice: [], conclusion: { desc: '' } } }) });
  fill('삼성전자 지난주에 왜 떨어졌어?'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
  expect(JSON.parse(h.fetch.mock.calls[0][1].body).questionText).toBe('삼성전자 지난주에 왜 떨어졌어?');
  fill('그럼 왜 그렇게 된 거야?'); submit();
  await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(2));
  expect(JSON.parse(h.fetch.mock.calls[1][1].body).questionHistory).toMatchObject([{ question: '삼성전자 지난주에 왜 떨어졌어?', period: '5d', sessionReference: 'lastWeek' }]);
});

it('sends purchase-date, business, macro and future-event questions to the server instead of answering them on screen', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-12-02T03:00:00Z'));
  try {
    const questions = ['3개월 전에 샀는데 왜 떨어졌어?', '두 달 전에 샀는데 왜 계속 빠져?', '1년 전에 샀는데 왜 이래?', '작년 12월에 샀는데 왜 떨어졌어?',
      '작년에 1000원에 샀는데 왜 떨어졌어?', '올해 초에 샀는데 왜 떨어졌어?', '작년 4분기 실적 왜 나빴어?', '올해 상반기 매출 왜 줄었어?',
      '작년 대비 올해 매출이 왜 줄었어?', '올해 FOMC에서 금리 내렸는데 왜 떨어졌어?', '6개월 보호예수 해제 때문에 떨어졌어?', '3개월 만기 국채 금리 왜 올랐어?',
      '3개월물 금리 왜 올랐어?', '12개월 선행 PER 왜 올랐어?', '6개월 만에 최고가 왜 올랐어?', '1년 최고가 대비 얼마나 빠졌어?', '2년 연속 적자인데 왜 올랐어?',
      '25일에 실적 발표하는데 왜 올랐어?', '수요일에 실적 발표하는데 왜 올랐어?', '1/2 토막 났는데 왜 그래?'];
    for (const [index, question] of questions.entries()) {
      fill(question);
      expect(render().find(node => node.type === 'button' && node.props['aria-label'] === '질문 보내기')!.props.disabled).toBe(false);
      submit();
      await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(index + 1));
      const payload = JSON.parse(h.fetch.mock.calls[index][1].body);
      expect(payload.questionText).toBe(question);
      expect(payload.questionPeriod).toBe('1d');
      expect(latestReply()).not.toContain('하루만 따로 떼어 보는 건');
      expect(latestReply()).not.toContain('전체 흐름을 한 번에 보는 건');
    }
    expect(h.fetch).toHaveBeenCalledTimes(questions.length);
  } finally { vi.useRealTimers(); }
});

it('sends holding, other-buyer, scheduled-date, since and streak questions, and answers only directly framed periods on screen', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-12-02T03:00:00Z'));
  try {
    const sent = ['산 지 3개월 됐는데 왜 계속 떨어져?', '매수한 지 3개월 됐는데 왜 떨어졌어?', '3개월째 보유 중인데 왜 계속 떨어져?', '1년째 물려 있는데 왜 안 올라?',
      '3개월 전에 물렸는데 왜 안 올라?', '작년 말부터 들고 있는데 왜 이렇게 떨어졌어?', '작년에 투자 시작했는데 왜 계속 떨어져?', '6개월 동안 들고 있었는데 왜 떨어졌어?',
      '지난주에 외국인이 많이 샀는데 왜 떨어졌어?', '지난주에 기관이 매수했는데 왜 떨어졌어?', '지난달 자사주 매입 발표했는데 왜 떨어졌어?',
      '15일에 FOMC 있는데 왜 떨어졌어?', '12월 10일에 FOMC 있는데 왜 떨어져?', '15일에 배당락인데 왜 떨어졌어?', '25일에 실적 공개하는데 왜 올랐어?',
      '1월 15일에 실적 발표인데 왜 올랐어?', '1월 8일에 CES 하는데 왜 올라?', '지난주부터 왜 계속 떨어져?', '지난달부터 계속 떨어지는데 왜 그래?',
      '월요일부터 계속 떨어지는데 왜?', '3일 연속 떨어졌는데 왜 그래?', '이틀 연속 떨어졌는데 왜?', '올해 최고가 대비 얼마나 떨어졌어?', '작년 최고가 대비 얼마나 빠졌어?',
      '올해 들어 처음으로 반등했는데 왜?', '금요일에 휴장인데 왜 떨어져?', '1/4 빠졌어 왜?', '11월에 왜 떨어졌어?'];
    for (const [index, question] of sent.entries()) {
      fill(question); submit();
      await vi.waitFor(() => expect(h.accept).toHaveBeenCalledTimes(index + 1));
      expect(JSON.parse(h.fetch.mock.calls[index][1].body).questionText).toBe(question);
    }
    for (const question of ['삼성전자 3개월 동안 왜 떨어졌어?', '올해 주가 왜 이렇게 빠졌어?', '그저께 왜 올랐어?', '11월 27일에 왜 떨어졌어?']) {
      fill(question); submit();
      expect(latestReply().replace(/<[^>]*>/g, '')).toContain('주비는 오늘, 어제, 최근 5거래일, 지난주, 최근 한 달의 주가 움직임을 설명할 수 있어요.');
    }
    expect(h.fetch).toHaveBeenCalledTimes(sent.length);
  } finally { vi.useRealTimers(); }
}, 30_000); // ~2s alone; exceeded 5s once during a loaded full run (2026-12-09)
