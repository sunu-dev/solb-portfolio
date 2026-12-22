import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';

// Same handler-level harness as joobiChatFlow.test.tsx, with a switchable account so guest and signed-in paths can be compared.
const h = vi.hoisted(() => ({ values: [] as unknown[], refs: [] as { current: unknown }[], cursor: 0, refCursor: 0, owner: 'guest',
  session: vi.fn(), refresh: vi.fn(), accept: vi.fn(), fetch: vi.fn(), copyDraft: vi.fn(), events: [] as string[], saved: vi.fn(), guestUsed: false, marked: vi.fn() }));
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
vi.mock('@/hooks/useAnalysisQuota', () => ({ useAnalysisQuota: () => ({ remaining: h.owner === 'guest' ? undefined : 3, status: h.owner === 'guest' ? 'signed-out' : 'ready', refresh: h.refresh, acceptResponse: h.accept }) }));
vi.mock('@/components/learning/PersonalLearningProvider', () => ({ usePersonalDictionary: () => ({ owner: h.owner, entries: [] }) }));
vi.mock('@/store/portfolioStore', () => ({ usePortfolioStore: (select: (s: unknown) => unknown) => select({ stocks: { investing: [], watching: [] } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: h.session } } }));
vi.mock('@/lib/joobiPendingQuestion', () => ({ savePendingQuestion: h.saved, takePendingQuestion: () => null, peekPendingQuestion: () => null }));
// 비로그인 질문 1개(2026-12-15): 오늘 이미 물었는지는 시험이 정한다.
vi.mock('@/lib/guestQuestion', () => ({ guestQuestionUsedToday: () => h.guestUsed, markGuestQuestionUsed: h.marked }));
import { FINANCIAL_TERMS, financialTerm } from '@/lib/financialTerms';
import { GENERAL_STARTERS, GUEST_STOCK_STARTER, STARTER_ROUTES, STOCK_STARTERS, guestFollowUps, guestOfflineAnswer, guestTermFromText, joobiStarters, termQuestion } from '@/lib/joobiGuestAnswer';
import AskJoobi from '@/components/learning/AskJoobi';
import GuestTermAnswer from '@/components/learning/GuestTermAnswer';
import JoobiAnswerBody from '@/components/learning/JoobiAnswerBody';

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
function render(props: { symbol?: string } = {}) {
  h.cursor = 0; h.refCursor = 0;
  return nodes(AskJoobi({ ...props, embedded: true }));
}
function tapStarter(label: string, props: { symbol?: string } = {}) {
  const group = render(props).find(node => node.props['aria-label'] === '질문 예시');
  const button = nodes(group?.props.children).find(node => node.type === 'button' && text(node.props.children) === label);
  expect(button, label).toBeDefined();
  (button!.props.onClick as () => void)();
}
function fill(question: string, props: { symbol?: string } = {}) {
  const input = render(props).find(node => node.type === 'textarea')!;
  (input.props.onChange as (event: unknown) => void)({ target: { value: question } });
}
function submit(props: { symbol?: string } = {}) { (render(props).find(node => node.type === 'form')!.props.onSubmit as (event: unknown) => void)({ preventDefault() {} }); }
const guestCards = (props: { symbol?: string } = {}) => render(props).filter(node => node.type === GuestTermAnswer);
const textarea = (props: { symbol?: string } = {}) => render(props).find(node => node.type === 'textarea')!;

beforeEach(() => {
  h.values = []; h.refs = []; h.cursor = 0; h.refCursor = 0; h.owner = 'guest'; h.events = []; h.guestUsed = false; h.marked.mockReset();
  h.saved.mockReset(); h.session.mockReset().mockResolvedValue({ data: { session: { user: { id: 'qa-owner' }, access_token: 'test-only-token' } } });
  h.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true, report: { currentStatus: '시험용 설명', keyAdvice: [], conclusion: { desc: '시험용 결론' } } }) });
  vi.stubGlobal('fetch', h.fetch);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
  // 이용 기록은 어떤 단계인지까지 본다(joobi-usage:learning_open). 다른 창 열기 신호는 이름만.
  vi.stubGlobal('window', { dispatchEvent: (event: Event) => { h.events.push(event.type === 'joobi-usage' ? `joobi-usage:${(event as CustomEvent).detail}` : event.type); return true; } });
  vi.stubGlobal('CustomEvent', class { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } });
});
afterEach(() => vi.unstubAllGlobals());

describe('built-in suggestion mapping', () => {
  const every = [...new Set([...joobiStarters(true, true), ...joobiStarters(true, false), ...joobiStarters(false, true), ...joobiStarters(false, false)])];

  it('routes every built-in suggestion explicitly, either to an existing dictionary term or to login', () => {
    for (const starter of every) {
      const route = STARTER_ROUTES[starter];
      expect(route, starter).toBeDefined();
      if (route.kind === 'term') {
        expect(financialTerm(route.termId), starter).toBeDefined();
        if (route.compareId) expect(financialTerm(route.compareId), starter).toBeDefined();
        expect(guestOfflineAnswer(starter)).toEqual({ termId: route.termId, compareId: route.compareId });
      } else {
        expect(guestOfflineAnswer(starter), starter).toBeNull();
      }
    }
    expect(Object.keys(STARTER_ROUTES).sort()).toEqual([...every].sort());
  });

  it('answers the concept suggestions from the dictionary and keeps live-data suggestions on login', () => {
    expect(STARTER_ROUTES['ETF는 주식과 뭐가 달라요?']).toEqual({ kind: 'term', termId: 'etf', compareId: 'stock' });
    expect(STARTER_ROUTES[GUEST_STOCK_STARTER]).toEqual({ kind: 'term', termId: 'market-cap', compareId: 'stock-price' });
    expect(STARTER_ROUTES['오늘 시장에 무슨 일이 있었어요?'].kind).toBe('login');
    expect(STARTER_ROUTES['최근 주가가 왜 움직였어요?'].kind).toBe('login');
    expect(STARTER_ROUTES['이 종목을 쉽게 설명해 주세요'].kind).toBe('login');
  });

  it('keeps the signed-in suggestions exactly as before and gives guests one instant question in a stock chat', () => {
    expect(joobiStarters(true, false)).toEqual(['오늘 시장에 무슨 일이 있었어요?', 'ETF는 주식과 뭐가 달라요?']);
    expect(joobiStarters(false, false)).toEqual(['최근 주가가 왜 움직였어요?', '이 종목을 쉽게 설명해 주세요']);
    expect(joobiStarters(true, true)).toEqual([...GENERAL_STARTERS]);
    expect(joobiStarters(false, true)).toEqual([...STOCK_STARTERS, GUEST_STOCK_STARTER]);
  });

  it('offers follow-ups that resolve back to existing dictionary terms', () => {
    for (const [question, route] of Object.entries(STARTER_ROUTES)) {
      if (route.kind !== 'term') continue;
      const followUps = guestFollowUps({ termId: route.termId, compareId: route.compareId });
      expect(followUps.length, question).toBeGreaterThan(0);
      for (const followUp of followUps) expect(financialTerm(guestTermFromText(followUp) ?? ''), followUp).toBeDefined();
    }
    expect(guestFollowUps({ termId: 'etf', compareId: 'stock' })).toEqual(['펀드는 뭐예요?', '주가지수는 뭐예요?', '레버리지는 뭐예요?']);
  });
});

describe('free-typed alias matching', () => {
  it.each([
    ['ETF', 'etf'], ['etf가 뭐예요?', 'etf'], ['ETF 뜻', 'etf'], ['공매도란?', 'short-sale'], ['PER의 뜻이 뭐예요', 'concept:PER'],
    ['시가총액이 무슨 뜻이에요?', 'market-cap'], ['주식분할이 뭐야', 'stock-split'], ['주가지수는 뭐예요?', 'index'], ['VI가 뭐예요', 'vi'],
    ['상장지수펀드 알려 주세요', 'etf'], ['주식이 뭐예요?', 'stock'],
  ])('answers %s from the dictionary', (question, termId) => {
    expect(guestTermFromText(question)).toBe(termId);
  });

  it.each([
    'ETF 사도 돼요?', 'ETF는 왜 올랐어요?', '삼성전자 어때요?', 'VIX가 뭐예요?', '오늘 금리 발표 결과는요?', '주식사전 어디 있어요?',
    'ETFs', '매출채권이 뭐예요?', '', '뭐예요?',
  ])('keeps %s on the login flow', question => {
    expect(guestTermFromText(question)).toBeNull();
    expect(guestOfflineAnswer(question)).toBeNull();
  });

  it('reads every dictionary title back to its own term', () => {
    for (const term of FINANCIAL_TERMS) {
      const question = termQuestion(term.id);
      expect(question, term.id).toBeTruthy();
      expect(financialTerm(guestTermFromText(question!) ?? '')?.aliases, question!).toContain(term.aliases[0]);
    }
  });
});

describe('guest chat', () => {
  it('answers a concept suggestion immediately without login, AI or a quota', () => {
    tapStarter('ETF는 주식과 뭐가 달라요?');
    const [card] = guestCards();
    expect(card.props).toEqual({ termId: 'etf', compareId: 'stock' });
    expect(h.events).toEqual(['joobi-usage:learning_open']);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.session).not.toHaveBeenCalled();
    expect(h.saved).not.toHaveBeenCalled();
    expect(render().some(node => node.type === JoobiAnswerBody)).toBe(false);
    expect(render().some(node => text(node.props.children) === '주식사전에서 바로 찾은 설명이에요.')).toBe(true);
    expect(textarea().props.value).toBe('');
  });

  it('shows meaning, example, comparison, source, the dictionary action and the login line', () => {
    const markup = renderToStaticMarkup(<GuestTermAnswer termId="etf" compareId="stock" />);
    const etf = financialTerm('etf')!;
    expect(markup).toContain('ETF');
    expect(markup).toContain('예시');
    expect(markup).toContain(etf.example!);
    expect(markup).toContain('주식은');
    expect(markup).toContain(etf.source);
    expect(markup).toContain('사전에서 자세히 보기');
    expect(markup).toContain('로그인하면 내 종목과 연결해 더 물어볼 수 있어요.');
    expect(markup).toContain('로그인하고 이어서 묻기');
  });

  it('opens the dictionary on that term and starts the existing login', () => {
    const card = nodes(GuestTermAnswer({ termId: 'market-cap', compareId: 'stock-price' }));
    const button = (label: string) => card.find(node => node.type === 'button' && text(node.props.children).includes(label))!;
    const dispatched: Event[] = [];
    vi.stubGlobal('window', { dispatchEvent: (event: Event) => { dispatched.push(event); return true; } });
    (button('사전에서 자세히 보기').props.onClick as () => void)();
    (button('로그인하고 이어서 묻기').props.onClick as () => void)();
    expect(dispatched.map(event => event.type)).toEqual(['open-stock-dictionary', 'open-login']);
    expect((dispatched[0] as CustomEvent).detail).toEqual({ termId: 'market-cap' });
  });

  it('answers the guest stock-chat concept question and leaves the stock questions in the composer', () => {
    tapStarter('최근 주가가 왜 움직였어요?', { symbol: 'MU' });
    expect(guestCards({ symbol: 'MU' })).toHaveLength(0);
    expect(textarea({ symbol: 'MU' }).props.value).toBe('최근 주가가 왜 움직였어요?');
    // 오늘 비로그인 질문을 이미 썼으면 로그인으로 이어진다(처음이면 만 18세 확인 — 아래 시험).
    h.guestUsed = true;
    submit({ symbol: 'MU' });
    expect(h.events).toEqual(['joobi-usage:guest_limit', 'open-login']);
    expect(h.saved).toHaveBeenCalledWith('최근 주가가 왜 움직였어요?', 'MU');

    h.values = []; h.refs = []; h.events = [];
    tapStarter(GUEST_STOCK_STARTER, { symbol: 'MU' });
    expect(guestCards({ symbol: 'MU' })[0].props).toEqual({ termId: 'market-cap', compareId: 'stock-price' });
    expect(h.events).toEqual(['joobi-usage:learning_open']);
  });

  it('answers a typed dictionary word offline and sends anything else to login', () => {
    fill('공매도란?');
    const send = render().find(node => node.type === 'button' && node.props.type === 'submit')!;
    expect(send.props['aria-label']).toBe('질문 보내기');
    submit();
    expect(guestCards()[0].props).toEqual({ termId: 'short-sale', compareId: undefined });
    expect(h.events).toEqual(['joobi-usage:learning_open']);

    h.guestUsed = true;
    fill('공매도 지금 해도 돼요?');
    expect(render().find(node => node.type === 'button' && node.props.type === 'submit')!.props['aria-label']).toBe('로그인하고 질문하기');
    submit();
    expect(h.events).toEqual(['joobi-usage:learning_open', 'joobi-usage:guest_limit', 'open-login']);
    expect(h.saved).toHaveBeenCalledWith('공매도 지금 해도 돼요?', undefined);
    expect(guestCards()).toHaveLength(1);
  });

  it('처음 묻는 비로그인 질문은 만 18세를 확인한 뒤 로그인 없이 보내고, 미성년이면 보내지 않는다', async () => {
    fill('공매도 지금 해도 돼요?');
    expect(render().find(node => node.type === 'button' && node.props.type === 'submit')!.props['aria-label']).toBe('질문 보내기');
    submit();
    expect(h.events).toEqual([]); expect(h.fetch).not.toHaveBeenCalled();
    const birth = () => render().find(node => node.type === 'input' && node.props.type === 'date')!;
    const confirm = () => render().find(node => node.type === 'button' && text(node.props.children) === '확인하고 보내기')!;
    (birth().props.onChange as (event: unknown) => void)({ target: { value: '2015-01-01' } });
    (confirm().props.onClick as () => void)();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(render().some(node => node.props.role === 'alert' && text(node.props.children).includes('만 18세 이상'))).toBe(true);
    (birth().props.onChange as (event: unknown) => void)({ target: { value: '1990-01-01' } });
    (confirm().props.onClick as () => void)();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
    const [, init] = h.fetch.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(init.body as string)).toMatchObject({ questionText: '공매도 지금 해도 돼요?', guestAdultConfirmed: true });
    expect(h.session).not.toHaveBeenCalled();
  });

  it('answers dictionary follow-ups right away and says so', () => {
    tapStarter('ETF는 주식과 뭐가 달라요?');
    const group = render().find(node => node.props.role === 'group' && node.props['aria-labelledby'] === 'qa-chat-followup-title')!;
    expect(text(group.props.children)).toContain('누르면 주식사전 설명을 바로 보여드려요.');
    const next = nodes(group.props.children).find(node => node.type === 'button' && text(node.props.children) === '펀드는 뭐예요?')!;
    (next.props.onClick as () => void)();
    expect(guestCards().map(card => card.props.termId)).toEqual(['etf', 'fund']);
  });
});

describe('signed-in chat is unchanged', () => {
  it('fills the composer from a concept suggestion and sends it to the AI, never to the dictionary card', async () => {
    h.owner = 'qa-owner';
    tapStarter('ETF는 주식과 뭐가 달라요?');
    expect(guestCards()).toHaveLength(0);
    expect(textarea().props.value).toBe('ETF는 주식과 뭐가 달라요?');
    submit();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse(h.fetch.mock.calls[0][1].body).questionText).toBe('ETF는 주식과 뭐가 달라요?');
    await vi.waitFor(() => expect(render().some(node => node.type === JoobiAnswerBody)).toBe(true));
    expect(guestCards()).toHaveLength(0);
    expect(h.events).not.toContain('joobi-usage:learning_open');
    expect(h.events).toContain('joobi-usage:ask_sent');
  });

  it('sends a typed dictionary word to the AI as before', async () => {
    h.owner = 'qa-owner';
    fill('ETF가 뭐예요?');
    submit();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(1));
    expect(guestCards()).toHaveLength(0);
    expect(render({}).filter(node => node.type === 'button' && text(node.props.children) === '시가총액은 주가와 뭐가 달라요?')).toHaveLength(0);
  });
});
