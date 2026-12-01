import { expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudHistory } from '@/lib/conversationHistoryCloud';
function client(user = 'alice') {
  const q = { abortSignal: vi.fn(), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: true, error: null }).then(resolve) };
  q.abortSignal.mockReturnValue(q);
  const rpc = vi.fn().mockReturnValue(q);
  return { rpc, db: { rpc, auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: user } } } }) } } as unknown as SupabaseClient };
}
it('rejects a changed session before any mutation', async () => {
  const { db, rpc } = client('bob');
  await expect(cloudHistory(db, 'alice').remove()).rejects.toThrow('history_owner_changed');
  expect(rpc).not.toHaveBeenCalled();
});
it('sends the expected owner for the server to reject a session change during a request', async () => {
  const { db, rpc } = client();
  await cloudHistory(db, 'alice').remove();
  expect(rpc).toHaveBeenCalledWith('delete_joobi_conversations', { p_owner:'alice', p_id:null });
});
it('reads only the newest live context for this owner and filters stock launches before the row limit', async () => {
  const { db } = client();
  const query = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), order: vi.fn(), limit: vi.fn(), in: vi.fn(), abortSignal: vi.fn() };
  for (const step of Object.values(query)) step.mockReturnValue(query);
  query.abortSignal.mockResolvedValue({ data: [{ context: 'MU:us:5d' }], error: null });
  db.from = vi.fn().mockReturnValue(query);
  const adapter = cloudHistory(db, 'alice');
  expect(await adapter.latestContext('MU')).toBe('MU:us:5d');
  expect(query.select).toHaveBeenCalledWith('context');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'alice');
  expect(query.is).toHaveBeenCalledWith('deleted_at', null);
  expect(query.order).toHaveBeenCalledWith('seq', { ascending: false });
  expect(query.limit).toHaveBeenCalledWith(1);
  expect(query.in).toHaveBeenCalledWith('context', ['MU:kr:1d', 'MU:us:1d', 'MU:kr:5d', 'MU:us:5d', 'MU:kr:1m', 'MU:us:1m']);
  query.in.mockClear(); query.abortSignal.mockResolvedValue({ data: [], error: null });
  expect(await adapter.latestContext()).toBeNull(); expect(query.in).not.toHaveBeenCalled();
});
