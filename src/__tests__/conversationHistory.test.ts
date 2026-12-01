import { describe, expect, it, vi } from 'vitest';
import { createConversationStore, type ConversationAnswer } from '@/lib/joobiConversation';
import { createHistoryStore } from '@/lib/conversationHistoryStore';
import { historyAnswer, historyDayLabel, parseHistoryTurn, type HistoryTurn } from '@/lib/conversationHistory';
import type { HistoryAdapter } from '@/lib/conversationHistoryCloud';
const id = crypto.randomUUID();
const answer: ConversationAnswer = { historyId: id, createdAt: '2026-11-18T01:00:00Z', turnId: 1, question: 'ETF가 뭐야?', symbol: 'GENERAL', currentStatus: '주식처럼 거래하는 상품이에요.', keyAdvice: [], conclusion: { desc: '' } };
const row: HistoryTurn = { id, seq: 1, context: 'GENERAL:kr:1d', createdAt: answer.createdAt!, answer };
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { resolve, promise }; };
function fixture() {
  const adapter: HistoryAdapter = { latestContext: vi.fn().mockResolvedValue(row.context), read: vi.fn().mockResolvedValue({ rows: [row], cursor: null }), write: vi.fn().mockResolvedValue(true), remove: vi.fn().mockResolvedValue(undefined) };
  const conversations = createConversationStore(), history = createHistoryStore(adapter, conversations);
  return { adapter, conversations, history };
}
describe('personal history boundary', () => {
  it('opens a cold account in its latest saved context, with its newest question last', async () => {
    const { adapter, conversations, history } = fixture();
    const context = 'MU:us:5d';
    vi.mocked(adapter.latestContext).mockResolvedValue(context);
    const secondAnswer = { ...answer, historyId: crypto.randomUUID(), createdAt: '2026-11-19T01:00:00Z', question: '그다음은요?' };
    vi.mocked(adapter.read).mockResolvedValue({ rows: [{ ...row, context, seq: 2, answer: secondAnswer }, { ...row, context }], cursor: null });
    expect(await history.resume('GENERAL:kr:1d')).toBe(context);
    expect(adapter.read).toHaveBeenCalledWith(undefined, context);
    expect(conversations.get(context).answers.map(a => a.question)).toEqual([answer.question, secondAnswer.question]);
    expect(conversations.get('GENERAL:kr:1d').answers).toEqual([]);
    expect(adapter.write).not.toHaveBeenCalled();
  });
  it('keeps a stock launch on its symbol, and a pending login question on its intended default', async () => {
    const { adapter, history } = fixture();
    vi.mocked(adapter.latestContext).mockResolvedValue('MU:us:1m');
    expect(await history.resume('MU:us:1d', 'MU')).toBe('MU:us:1m');
    expect(adapter.latestContext).toHaveBeenCalledWith('MU');
    expect(await history.resume('005930.KS:kr:1d', '005930.KS')).toBe('005930.KS:kr:1d');
    vi.mocked(adapter.latestContext).mockClear();
    expect(await history.resume('GENERAL:kr:1d', undefined, true)).toBe('GENERAL:kr:1d');
    expect(adapter.latestContext).not.toHaveBeenCalled();
  });
  it('rechecks untouched cloud conversations and shows the welcome after the last turn was deleted elsewhere', async () => {
    const { adapter, conversations, history } = fixture();
    await history.resume(row.context);
    const secondAnswer = { ...answer, historyId: crypto.randomUUID(), question: '다른 기기에서 한 질문' };
    vi.mocked(adapter.read).mockResolvedValue({ rows: [{ ...row, id: secondAnswer.historyId, answer: secondAnswer }], cursor: null });
    await history.resume(row.context);
    expect(conversations.get(row.context).answers.map(a => a.question)).toEqual([secondAnswer.question]);
    vi.mocked(adapter.latestContext).mockResolvedValue(null);
    vi.mocked(adapter.read).mockClear();
    await history.resume(row.context); await history.restore(row.context);
    expect(adapter.read).not.toHaveBeenCalled(); expect(conversations.get(row.context).answers).toEqual([]);
  });
  it('keeps a freshly cleared conversation empty even if a previous read is still in flight', async () => {
    const { adapter, conversations, history } = fixture();
    const wait = deferred<{ rows: HistoryTurn[]; cursor: null }>();
    vi.mocked(adapter.read).mockReturnValue(wait.promise);
    const restoring = history.restore(row.context);
    conversations.clear(row.context);
    wait.resolve({ rows: [row], cursor: null }); await restoring;
    expect(await history.resume('GENERAL:us:5d')).toBe(row.context);
    expect(conversations.get(row.context).answers).toEqual([]);
    expect(adapter.latestContext).not.toHaveBeenCalled();
  });
  it('restores across reload without saving the restored records or losing a new draft', async () => {
    const { adapter, conversations, history } = fixture();
    conversations.update(row.context, () => ({ question: '다음 질문', answers: [] }));
    await history.restore(row.context);
    expect(conversations.get(row.context)).toEqual({ question: '다음 질문', answers: [answer] });
    expect(adapter.write).not.toHaveBeenCalled();
  });
  it('merges a slow restoration with a newly answered question instead of replacing it', async () => {
    const { adapter, conversations, history } = fixture(); const read = deferred<{ rows: HistoryTurn[]; cursor: null }>();
    vi.mocked(adapter.read).mockReturnValue(read.promise);
    const restoring = history.restore(row.context);
    const newer = { ...answer, historyId: 'new-id', createdAt: '2026-11-18T02:00:00Z' };
    conversations.update(row.context, () => ({ question: '', answers: [newer] }));
    read.resolve({ rows: [row], cursor: null }); await restoring;
    expect(conversations.get(row.context).answers).toEqual([answer, newer]);
  });
  it('shows a write failure and retries the same immutable id without another AI request', async () => {
    const { adapter, history } = fixture(); vi.mocked(adapter.write).mockRejectedValueOnce(new Error('offline'));
    history.save(row.context, answer);
    await vi.waitFor(() => expect(history.getSnapshot().error).toContain('저장하지 못했어요'));
    expect(history.getSnapshot().pending).toBe(1);
    await history.retry(); expect(history.getSnapshot().pending).toBe(0);
    expect(adapter.write).toHaveBeenCalledTimes(2);
    expect(vi.mocked(adapter.write).mock.calls.map(c => c[1].historyId)).toEqual([id,id]);
  });
  it('does not publish a read or queued write after logout', async () => {
    const { adapter, history } = fixture(); const read = deferred<{ rows: HistoryTurn[]; cursor: null }>();
    vi.mocked(adapter.read).mockReturnValue(read.promise);
    const loading = history.load(); history.save(row.context, answer); history.dispose();
    read.resolve({ rows: [row], cursor: null }); await loading; await Promise.resolve();
    expect(history.getSnapshot().rows).toEqual([]); expect(adapter.write).not.toHaveBeenCalled();
  });
  it('keeps records visible on failed deletion, then removes the record from both history and transcript', async () => {
    const { adapter, history, conversations } = fixture(); await history.load(); await history.restore(row.context);
    vi.mocked(adapter.remove).mockRejectedValueOnce(new Error('offline'));
    expect(await history.remove(id)).toBe(false); expect(history.getSnapshot().rows).toHaveLength(1);
    expect(await history.remove(id)).toBe(true); expect(history.getSnapshot().rows).toHaveLength(0);
    expect(conversations.get(row.context).answers).toHaveLength(0);
  });
  it('invalidates a restoration that started before deletion', async () => {
    const { adapter, history, conversations } = fixture(); const read = deferred<{ rows: HistoryTurn[]; cursor: null }>();
    vi.mocked(adapter.read).mockReturnValue(read.promise);
    const restoring = history.restore(row.context); await history.remove(); read.resolve({ rows: [row], cursor: null }); await restoring;
    expect(conversations.get(row.context).answers).toEqual([]);
  });
  it('does not resurrect a record deleted in another tab on retry', async () => {
    const { adapter, history, conversations } = fixture(); await history.restore(row.context);
    vi.mocked(adapter.write).mockResolvedValue(false); history.save(row.context, answer); await history.retry();
    expect(conversations.get(row.context).answers).toEqual([]);
  });
  it('paginates with the server cursor and distinguishes outages from no history', async () => {
    const { adapter, history } = fixture(); vi.mocked(adapter.read).mockResolvedValueOnce({ rows: [row], cursor: 1 });
    await history.load(); await history.load(true); expect(adapter.read).toHaveBeenLastCalledWith(1);
    expect(history.getSnapshot().rows).toHaveLength(1);
    vi.mocked(adapter.read).mockRejectedValueOnce(new Error('offline')); await history.load();
    expect(history.getSnapshot().rows).toHaveLength(1); expect(history.getSnapshot().error).toContain('불러오지 못했어요');
  });
});
describe('history payload and date presentation', () => {
  it('restores the original contextual questions in order with the conclusion intact', () => {
    const first = 'ETF 가격은 어떻게 정해져요?', second = '거래량은 어디에서 봐요?';
    const followUps = [`  ${first} `, first, '긴'.repeat(81), second, '다음에 볼 자료는요?'];
    const original = { ...answer, followUps, conclusion: { desc: '장중 가격은 기준가와 달라질 수 있어요.' } };
    const saved = historyAnswer(original);
    expect(saved.followUps).toEqual([first, second]);
    const dbRow = { id, seq: 1, context: row.context, created_at: row.createdAt, answer: saved };
    expect(parseHistoryTurn(dbRow)?.answer).toMatchObject({ followUps: [first, second], conclusion: original.conclusion });
    const dirty = [null, {}, '', 'A', `단어${String.fromCharCode(0)}`, '긴'.repeat(81), first, first, second, '세 번째 질문'];
    expect(parseHistoryTurn({ ...dbRow, answer: { ...saved, followUps: dirty } })?.answer.followUps).toEqual([first, second]);
  });
  it('reads older or malformed optional question fields without inventing suggestions or dropping the answer', () => {
    const dbRow = { id, seq: 1, context: row.context, created_at: row.createdAt };
    for (const field of [{}, { followUps: null }, { followUps: '질문' }, { followUps: [''] }]) {
      const restored = parseHistoryTurn({ ...dbRow, answer: { ...answer, ...field } })?.answer;
      expect(restored?.currentStatus).toBe(answer.currentStatus);
      expect(restored).not.toHaveProperty('followUps');
    }
    expect(historyAnswer(answer)).not.toHaveProperty('followUps');
  });
  it('stores matching article and metadata links once, and cleans old rows before the 20-source limit', () => {
    const url = 'https://example.org/story';
    const title = '시선AI의 계약';
    const info = { id: 'a', kind: 'article' as const, scope: 'company' as const, url, title, publisher: '금융신문', text: '', publishedAt: '', checkedAt: '' };
    const saved = historyAnswer({ ...answer,
      assistantEvidence: { version: 1, period: '1d', symbol: 'GENERAL', checkedAt: '', comparisons: [], evidence: [info], gaps: [] },
      _meta: { generatedAt: '', dataSources: [], sourceDetails: [{ url: 'https://EXAMPLE.ORG:443/story', name: title, provider: info.publisher, retrievedAt: '' }] },
    });
    expect(saved.savedSources).toEqual([{ title, url }]);
    const terms = Array.from({ length: 20 }, (_, index) => ({ title: `용어 ${index + 1}`, url }));
    const savedSources = [...Array(20).fill({ title, url }), ...terms];
    const oldRow = { id, seq: 1, context: row.context, created_at: row.createdAt, answer: { ...saved, savedSources } };
    expect(parseHistoryTurn(oldRow)?.answer.savedSources).toEqual([{ title, url }, ...terms.slice(0, 19)]);
  });
  it('does not store quality receipts, model metadata, or unsafe source URLs', () => {
    const saved = historyAnswer({ ...answer, qualityReceipt: 'sensitive', savedSources: [{ title:'bad',url:'javascript:alert(1)' },{title:'ok',url:'https://example.com/news'}] });
    expect(saved).not.toHaveProperty('qualityReceipt'); expect(saved.savedSources).toEqual([{title:'ok',url:'https://example.com/news'}]);
  });
  it('restores the verified sector, selected period and both price windows after saving the final response', () => {
    const week = { symbol: '091160.KS', label: 'KODEX 반도체', baselineDay: '2026-11-20', day: '2026-11-27',
      at: '2026-11-27T06:30:00Z', sessionState: 'closed' as const, currency: 'KRW', price: 9600, changePercent: -4 };
    const daily = { ...week, baselineDay: '2026-11-26', changePercent: 2 };
    const saved = historyAnswer({ ...answer, period: '5d', market: 'kr', industryFocus: ['semiconductors'],
      assistantEvidence: { version: 1, checkedAt: week.at, symbol: '^KS11', period: '5d', price: week, comparisons: [],
        otherWindow: { period: '1d', reference: 'latest', price: daily }, evidence: [], gaps: [] } });
    const databaseRow = { id, seq: 1, context: row.context, created_at: row.createdAt, answer: saved };
    const restored = parseHistoryTurn(databaseRow)?.answer;
    expect(restored).toMatchObject({ period: '5d', industryFocus: ['semiconductors'], pricePreview: {
      baselineDay: week.baselineDay, day: week.day, prices: [{ symbol: week.symbol, changePercent: -4 }],
      otherWindow: { symbol: daily.symbol, baselineDay: daily.baselineDay, day: daily.day, changePercent: 2 } } });
    expect(restored).not.toHaveProperty('assistantEvidence');
    expect(parseHistoryTurn({ ...databaseRow, answer: { ...saved, industryFocus: ['unknown'] } })?.answer.industryFocus).toBeUndefined();
  });
  it('rejects invalid restored answers instead of crashing the transcript', () => {
    const raw = { id, seq: 1, context:row.context, created_at: row.createdAt, answer };
    expect(parseHistoryTurn(raw)?.answer.question).toBe(answer.question);
    expect(parseHistoryTurn({ ...raw, answer: { ...answer, keyAdvice:[{}] } })).toBeNull();
    expect(parseHistoryTurn({ ...raw, created_at:'nonsense' })).toBeNull();
  });
  it('groups dates at Korean midnight rather than browser UTC', () => {
    const now = new Date('2026-11-18T15:10:00Z');
    expect(historyDayLabel('2026-11-18T15:01:00Z',now)).toBe('오늘');
    expect(historyDayLabel('2026-11-18T14:59:00Z',now)).toBe('어제');
    expect(historyDayLabel('2026-11-16T01:00:00Z',now)).toBe('2026-11-16');
  });
});
