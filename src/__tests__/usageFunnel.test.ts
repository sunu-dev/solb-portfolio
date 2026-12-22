import { describe, expect, it } from 'vitest';
import { aggregateFunnel, parseUsagePayload, type UsageRow } from '@/lib/usageMetrics';

const T = (minute: number) => new Date(Date.parse('2026-12-22T08:00:00Z') + minute * 60000).toISOString();
const row = (visitor: string | null, session: string, minute: number, feature: UsageRow['feature'], event: UsageRow['event'] = null, active = 0, user: string | null = null): UsageRow => ({
  id: crypto.randomUUID(), session_id: session, user_id: user, visitor_id: visitor,
  started_at: T(minute), ended_at: T(minute + (active ? active / 60000 : 0)), active_ms: active, feature, event,
});

describe('비회원 단계·끝난 곳', () => {
  const rows: UsageRow[] = [
    // A: 소개 화면 → 종목 고름 → 결과 → 시작하기 → 앱 → 질문 → 1회 다 씀 → 가입 창 → 카카오
    row('a', 's1', 0, 'about', 'view'), row('a', 's1', 0, 'about', null, 20000), row('a', 's1', 1, 'about', 'about_pick'),
    row('a', 's1', 2, 'about', 'about_brief'), row('a', 's1', 3, 'about', 'about_start'), row('a', 's1', 4, 'portfolio', 'view'),
    row('a', 's1', 4, 'portfolio', null, 15000), row('a', 's1', 5, 'assistant', 'ask_open'), row('a', 's1', 6, 'assistant', 'ask_sent'),
    row('a', 's1', 7, 'assistant', 'guest_limit'), row('a', 's1', 8, 'signup', 'signup_open'), row('a', 's1', 9, 'signup', 'kakao_click'),
    // B: 소개 화면만 보고 떠남
    row('b', 's2', 10, 'about', 'view'), row('b', 's2', 10, 'about', null, 30000),
    // C: 앱에서 종목 화면을 보다 떠남
    row('c', 's3', 12, 'portfolio', 'view'), row('c', 's3', 12, 'analysis', null, 40000),
    // 회원 기록은 세지 않는다
    row(null, 's4', 13, 'about', 'view', 0, 'member-1'), row(null, 's4', 13, 'signup', 'kakao_click', 0, 'member-1'),
  ];
  const funnel = aggregateFunnel(rows, '2026-12-22', 7, 2);

  it('단계마다 그 단계를 지난 비회원 브라우저 수를 센다', () => {
    expect(Object.fromEntries(funnel.about.map(s => [s.id, s.visitors]))).toEqual({
      about_view: 2, about_pick: 1, about_brief: 1, about_ask: 0, about_start: 1, about_app: 0, about_signup: 0,
    });
    expect(Object.fromEntries(funnel.app.map(s => [s.id, s.visitors]))).toEqual({
      app_view: 2, ask_open: 1, ask_sent: 1, guest_limit: 1, signup_open: 1, kakao_click: 1,
    });
    expect(funnel.newAccounts).toBe(2);
    expect(funnel.guestSessions).toBe(3);
  });

  it('방문이 끝난 곳과 최근 방문 흐름', () => {
    expect(funnel.exits).toEqual(expect.arrayContaining([
      { place: '카카오 로그인으로 이동', sessions: 1 }, { place: '소개 화면', sessions: 1 }, { place: '종목 탐색', sessions: 1 },
    ]));
    const a = funnel.recent.find(visit => visit.path[0] === '소개 화면' && visit.path.length > 2)!;
    expect(a.path).toEqual(['소개 화면', '종목 고름', '결과 봄', '이 종목으로 시작', '내 투자', '질문창 열림', '질문 보냄', '비로그인 1회 다 씀', '로그인·가입 창 열림', '카카오 누름']);
    expect(a.activeMs).toBe(35000);
    expect(funnel.recent[0].startedAt >= funnel.recent.at(-1)!.startedAt).toBe(true);
  });
});

describe('단계 기록 받기', () => {
  it('새 단계와 화면 이름을 받는다(종목·글은 받을 자리가 없다)', () => {
    const now = Date.parse('2026-12-22T08:00:00Z');
    const session = crypto.randomUUID(), visitor = crypto.randomUUID();
    const sample = (feature: string, event: string | null) => ({ id: crypto.randomUUID(), session_id: session,
      started_at: new Date(now - 1000).toISOString(), ended_at: new Date(now - 1000).toISOString(), active_ms: 0, feature, event, symbol: 'NVDA' });
    const parsed = parseUsagePayload({ visitorId: visitor, samples: [sample('about', 'about_pick'), sample('signup', 'kakao_click')] }, now);
    expect(parsed?.samples.map(s => [s.feature, s.event])).toEqual([['about', 'about_pick'], ['signup', 'kakao_click']]);
    expect(parsed?.samples[0]).not.toHaveProperty('symbol');
    expect(parseUsagePayload({ visitorId: visitor, samples: [sample('about', 'buy_click')] }, now)).toBeNull();
  });
});
