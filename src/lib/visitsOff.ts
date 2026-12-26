import { offMark } from '@/lib/usageMetrics';

/**
 * 방문 수에 세지 않을 브라우저(2026-12-26). 정해진 시각마다 자동으로 여는 컴퓨터나 우리 기기가 손님처럼 세어져 '비회원이 어디서 떠나는지'를 가렸다.
 * 그 브라우저에서 /visit-off를 한 번 열면 이용 기록과 Vercel 방문 통계에서 함께 빠진다. 브라우저 저장소를 지우면 다시 세므로 그때는 한 번 더 연다.
 */
const OFF_KEY = 'joobi_usage_off';
const VISITOR_KEY = 'joobi_usage_visitor';

export function visitsOff(): boolean {
  try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}

/** 이 브라우저의 무작위 번호. 아직 센 적이 없거나 저장소를 못 쓰면 null. */
function savedVisitorId(): string | null {
  try {
    const stored = localStorage.getItem(VISITOR_KEY);
    return stored && /^[0-9a-f-]{36}$/i.test(stored) ? stored : null;
  } catch { return null; }
}

export function visitorId(): string {
  const saved = savedVisitorId();
  if (saved) return saved;
  const id = crypto.randomUUID();
  try { localStorage.setItem(VISITOR_KEY, id); } catch { /* 저장하지 못하면 이 화면에서만 쓴다. */ }
  return id;
}

/** off: 다 뺐다 · past_left: 앞으로는 세지 않지만 지난 방문을 빼라는 표시를 보내지 못했다 · blocked: 저장소가 막혀 아무것도 못 했다 */
export type StopResult = 'off' | 'past_left' | 'blocked';

export async function stopCounting(): Promise<StopResult> {
  try { localStorage.setItem(OFF_KEY, '1'); } catch { return 'blocked'; }
  const visitor = savedVisitorId();
  if (!visitor) return 'off';
  const response = await fetch('/api/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitorId: visitor, samples: [offMark(visitor)] }) }).catch(() => null);
  return response?.ok ? 'off' : 'past_left';
}

/** 다시 셀 때는 번호를 새로 뽑는다. 옛 번호에는 빼라는 표시가 남아 있다. */
export function countAgain() {
  try { localStorage.removeItem(OFF_KEY); localStorage.removeItem(VISITOR_KEY); } catch { /* 저장소를 못 쓰면 뺀 적도 없다. */ }
}
