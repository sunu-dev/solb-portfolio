import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { countAgain, stopCounting, visitorId, visitsOff } from '@/lib/visitsOff';
import { aggregateFunnel, aggregateUsage, countedRows, kstDay, parseUsagePayload, type UsageRow } from '@/lib/usageMetrics';
import { countedOnly } from '@/components/common/VisitStats';

/** /visit-off를 연 브라우저를 앞으로도, 지난 방문까지도 세지 않는다(2026-12-26). */
let stored: Map<string, string>;
let answer: () => Promise<{ ok: boolean }>;
const calls: { url: string; body: unknown }[] = [];
beforeEach(() => {
  stored = new Map(); calls.length = 0; answer = async () => ({ ok: true });
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => { calls.push({ url, body: JSON.parse(init.body) }); return answer(); }));
});
afterEach(() => vi.unstubAllGlobals());

const row = (visitor: string | null, minutesAgo: number, extra: Partial<UsageRow> = {}): UsageRow => {
  const at = Date.now() - minutesAgo * 60000;
  return { id: randomUUID(), session_id: randomUUID(), user_id: null, visitor_id: visitor, started_at: new Date(at - 30000).toISOString(), ended_at: new Date(at).toISOString(), active_ms: 30000, feature: 'insights', event: null, ...extra };
};

describe('방문 수에서 빼기', () => {
  it('표시를 남기고, 지난 방문을 빼라는 행을 서버가 받는 모양으로 보낸다', async () => {
    const id = visitorId();
    expect(visitsOff()).toBe(false);
    expect(await stopCounting()).toBe('off');
    expect(visitsOff()).toBe(true);
    expect(calls.map(c => c.url)).toEqual(['/api/usage']);
    const parsed = parseUsagePayload(calls[0].body);
    expect(parsed?.visitorId).toBe(id);
    const [mark] = parsed!.samples;
    // 서버가 저장하는 모양(user_id는 비고 visitor_id가 들어간다)으로 바꿔 관리자 화면이 읽는 쪽까지 잇는다.
    const others = [row('browser-b', 20), row(null, 10, { user_id: 'member-1' })];
    const kept = countedRows([row(id, 60 * 24 * 3), row(id, 30), ...others, { ...mark, user_id: null, visitor_id: id }]);
    expect(kept).toEqual(others);
  });

  it('센 적이 없는 브라우저는 보낼 것이 없다', async () => {
    expect(await stopCounting()).toBe('off');
    expect(calls).toEqual([]); expect(visitsOff()).toBe(true);
  });

  it.each([['서버가 거절', async () => ({ ok: false })], ['연결이 끊김', async () => { throw new Error('offline'); }]])('지난 방문을 빼지 못하면 뺐다고 말하지 않는다 — %s', async (_name, fails) => {
    visitorId(); answer = fails;
    expect(await stopCounting()).toBe('past_left');
    expect(visitsOff()).toBe(true); // 앞으로의 방문은 그래도 세지 않는다
    answer = async () => ({ ok: true });
    expect(await stopCounting()).toBe('off'); // 다시 열면 같은 번호로 한 번 더 보낸다
  });

  it('저장소가 막힌 브라우저에서는 못 뺐다고 알리고, 막힌 채로도 죽지 않는다', async () => {
    const blocked = () => { throw new Error('SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(await stopCounting()).toBe('blocked');
    expect(visitsOff()).toBe(false); expect(() => countAgain()).not.toThrow(); expect(visitorId()).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls).toEqual([]);
  });

  it('다시 세기로 하면 새 번호로 시작한다 — 옛 번호에는 빼라는 표시가 남아 있다', async () => {
    const old = visitorId(); await stopCounting(); countAgain();
    expect(visitsOff()).toBe(false);
    expect(visitorId()).not.toBe(old);
  });

  it('Vercel 방문 통계로도 보내지 않는다', async () => {
    const visit = { type: 'pageview' as const, url: 'https://joobi.kr/' };
    expect(countedOnly(visit)).toBe(visit);
    await stopCounting();
    expect(countedOnly(visit)).toBeNull();
  });

  it('빼기 전에는 그대로 세고, 뺀 뒤에는 관리자 숫자에서 그 브라우저만 사라진다', () => {
    const robot = randomUUID(), guest = randomUUID(), today = kstDay(Date.now());
    const rows = [row(robot, 3), row(robot, 2, { event: 'view', active_ms: 0 }), row(guest, 1), row(guest, 1, { event: 'view', active_ms: 0, feature: 'about' })]
      .map(r => ({ ...r, started_at: r.ended_at })); // 자정을 걸치지 않게
    const mark: UsageRow = { ...row(robot, 0), session_id: robot, event: 'view', active_ms: 0 };
    expect(aggregateFunnel(countedRows(rows), today, 7, 0).guestSessions).toBe(4);
    const after = countedRows([...rows, { ...mark, started_at: mark.ended_at }]);
    expect(aggregateFunnel(after, today, 7, 0).guestSessions).toBe(2);
    expect(aggregateUsage(after, today, 7).guests.wau).toBe(1);
  });
});
