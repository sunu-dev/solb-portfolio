import { describe, expect, it } from 'vitest';
import { DAILY_MOVE_ALERT_PCT } from '@/utils/alertsEngine';
import {
  BUY_REASON_DISMISS_STORAGE_KEY,
  buyReasonDismissKey,
  noteTime,
  readDismissedBuyReasons,
  rememberDismissedBuyReason,
  selectBuyReasonRecall,
} from '@/utils/buyReasonRecall';

// 2026-12-02 15:00 KST = 06:00 UTC
const NOW = Date.parse('2026-12-02T06:00:00Z');
const krQuote = (dp: number, at = '2026-12-02T05:30:00Z') => ({ dp, t: Date.parse(at) / 1000 });
const note = (text: string, iso: string, suffix = '_abcd1234') => ({ text, emoji: '🌱', date: `${iso}${suffix}` });

function memoryStore(initial?: string) {
  const data = new Map<string, string>(initial ? [[BUY_REASON_DISMISS_STORAGE_KEY, initial]] : []);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    raw: () => data.get(BUY_REASON_DISMISS_STORAGE_KEY),
  };
}

describe('selectBuyReasonRecall', () => {
  it('급락 알림과 같은 경계를 쓴다: 기준과 같은 하락은 제외, 더 내리면 포함', () => {
    expect(DAILY_MOVE_ALERT_PCT).toBe(5);
    const investing = [{ symbol: '005930.KS', shares: 10, notes: [note('반도체 회복', '2026-03-04T01:00:00Z')] }];
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-5) }, now: NOW })).toBeNull();
    const hit = selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-5.01) }, now: NOW });
    expect(hit?.kind).toBe('note');
  });

  it('여러 종목이 내리면 가장 크게 내린 종목 하나만 고른다', () => {
    const investing = [
      { symbol: '005930.KS', shares: 10, notes: [note('a', '2026-03-04T01:00:00Z')] },
      { symbol: '000660.KS', shares: 3, notes: [note('b', '2026-04-04T01:00:00Z')] },
    ];
    const recall = selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-6), '000660.KS': krQuote(-8.4) }, now: NOW });
    expect(recall?.symbol).toBe('000660.KS');
    expect(recall?.changePercent).toBe(-8.4);
    expect(recall?.record).toEqual({ category: 'investing', index: 1 });
  });

  it('메모가 있는 종목을 메모 없는 더 큰 하락보다 먼저 보여준다', () => {
    const investing = [
      { symbol: '005930.KS', shares: 10, notes: [note('a', '2026-03-04T01:00:00Z')] },
      { symbol: '000660.KS', shares: 3, notes: [] },
    ];
    const recall = selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-6), '000660.KS': krQuote(-9) }, now: NOW });
    expect(recall).toMatchObject({ kind: 'note', symbol: '005930.KS' });
  });

  it('크게 오른 날에도 적어 둔 이유를 보여 주고, 오르든 내리든 가장 크게 움직인 종목이 먼저다', () => {
    const investing = [
      { symbol: '005930.KS', shares: 10, notes: [note('a', '2026-03-04T01:00:00Z')] },
      { symbol: '000660.KS', shares: 3, notes: [note('b', '2026-04-04T01:00:00Z')] },
    ];
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(5) }, now: NOW })).toBeNull();
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(5.01) }, now: NOW })).toMatchObject({ kind: 'note', symbol: '005930.KS', changePercent: 5.01 });
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(9), '000660.KS': krQuote(-7) }, now: NOW })?.symbol).toBe('005930.KS');
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(6), '000660.KS': krQuote(-7) }, now: NOW })?.symbol).toBe('000660.KS');
  });

  it('메모가 없는 종목이 오른 날에는 메모를 권하지 않고, 내린 종목이 있으면 그 종목에만 권한다', () => {
    const investing = [{ symbol: '005930.KS', shares: 10 }, { symbol: '000660.KS', shares: 3 }];
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(12) }, now: NOW })).toBeNull();
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(12), '000660.KS': krQuote(-6) }, now: NOW })).toMatchObject({ kind: 'noNote', symbol: '000660.KS' });
  });

  it('샘플(demo)·수량 0·관심 종목은 고르지 않는다', () => {
    const quotes = { '005930.KS': krQuote(-9) };
    expect(selectBuyReasonRecall({ investing: [{ symbol: '005930.KS', shares: 10, demo: true, notes: [note('a', '2026-03-04T01:00:00Z')] }], quotes, now: NOW })).toBeNull();
    expect(selectBuyReasonRecall({ investing: [{ symbol: '005930.KS', shares: 0, notes: [note('a', '2026-03-04T01:00:00Z')] }], quotes, now: NOW })).toBeNull();
  });

  it('가장 먼저 적은 메모(처음 산 이유)를 보여주고 메모 수를 센다 — 접미사가 붙은 날짜도 읽는다', () => {
    const investing = [
      { symbol: '005930.KS', shares: 10, notes: [note('추가 매수', '2026-09-01T01:00:00Z'), note('처음 산 이유', '2026-03-04T01:00:00Z', '_1717_x9')] },
      { symbol: '005930.KS', shares: 2, notes: [note('다른 계좌', '2026-05-01T01:00:00Z'), { text: '   ', emoji: '', date: '2026-01-01T00:00:00Z' }] },
    ];
    const recall = selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-7) }, now: NOW });
    expect(recall?.kind).toBe('note');
    if (recall?.kind !== 'note') return;
    expect(recall.note.text).toBe('처음 산 이유');
    expect(recall.noteCount).toBe(3);
    expect(recall.noteDay).toBe('2026-03-04');
    expect(recall.noteLabel).toBe('3월 4일');
    expect(recall.dayLabel).toBe('오늘');
    expect(recall.record.index).toBe(0);
    expect(noteTime({ date: '2026-03-04T01:00:00.000Z_abcd' })).toBe(Date.parse('2026-03-04T01:00:00.000Z'));
  });

  it('지난해 메모는 연도까지 적는다', () => {
    const investing = [{ symbol: '005930.KS', shares: 1, notes: [note('a', '2025-11-20T01:00:00Z')] }];
    const recall = selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-6) }, now: NOW });
    expect(recall?.kind === 'note' && recall.noteLabel).toBe('2025년 11월 20일');
  });

  it('메모가 없으면 메모 남기기 제안으로 돌려준다', () => {
    const recall = selectBuyReasonRecall({ investing: [{ symbol: '005930.KS', shares: 10 }], quotes: { '005930.KS': krQuote(-6) }, now: NOW });
    expect(recall).toMatchObject({ kind: 'noNote', symbol: '005930.KS', record: { category: 'investing', index: 0 } });
  });

  it('미국 종목은 뉴욕 날짜를 쓰고, 한국의 오늘과 다르면 날짜로 표시한다', () => {
    // 뉴욕 12/1 16:00 = 한국 12/2 06:00. 한국 12/2 15:00에 본다.
    const investing = [{ symbol: 'NVDA', shares: 2, currency: 'USD' as const, notes: [note('AI 수요', '2026-02-10T14:00:00Z')] }];
    const recall = selectBuyReasonRecall({ investing, quotes: { NVDA: { dp: -6.3, t: Date.parse('2026-12-01T21:00:00Z') / 1000 } }, now: NOW });
    expect(recall?.sessionDate).toBe('2026-12-01');
    expect(recall?.dayLabel).toBe('12월 1일');
    expect(recall?.dismissKey).toBe('NVDA:2026-12-01');
  });

  it('한국 종목은 서울 날짜를 쓴다 — 자정 직후 UTC 날짜와 달라도 서울 기준', () => {
    // 2026-12-02 00:30 KST = 12/1 15:30 UTC
    const recall = selectBuyReasonRecall({
      investing: [{ symbol: '005930.KS', shares: 1 }],
      quotes: { '005930.KS': { dp: -6, t: Date.parse('2026-12-01T15:30:00Z') / 1000 } },
      now: Date.parse('2026-12-01T15:40:00Z'),
    });
    expect(recall?.sessionDate).toBe('2026-12-02');
    expect(recall?.dayLabel).toBe('오늘');
  });

  it('오래됐거나 시각이 없는 시세는 쓰지 않는다', () => {
    const investing = [{ symbol: '005930.KS', shares: 1 }];
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': { dp: -9, t: 0 } }, now: NOW })).toBeNull();
    expect(selectBuyReasonRecall({ investing, quotes: { '005930.KS': krQuote(-9, '2026-11-27T05:30:00Z') }, now: NOW })).toBeNull();
    expect(selectBuyReasonRecall({ investing, quotes: {}, now: NOW })).toBeNull();
  });

  it('닫은 종목은 그 거래일에만 숨기고 다음 종목이나 다음 거래일에는 다시 보인다', () => {
    const investing = [
      { symbol: '005930.KS', shares: 10, notes: [note('a', '2026-03-04T01:00:00Z')] },
      { symbol: '000660.KS', shares: 3, notes: [note('b', '2026-04-04T01:00:00Z')] },
    ];
    const quotes = { '005930.KS': krQuote(-6), '000660.KS': krQuote(-8) };
    const dismissed = new Set([buyReasonDismissKey('000660.KS', '2026-12-02')]);
    expect(selectBuyReasonRecall({ investing, quotes, now: NOW, dismissed })?.symbol).toBe('005930.KS');
    const nextDay = Date.parse('2026-12-03T06:00:00Z');
    const nextQuotes = { '000660.KS': krQuote(-7, '2026-12-03T05:30:00Z') };
    expect(selectBuyReasonRecall({ investing, quotes: nextQuotes, now: nextDay, dismissed })?.symbol).toBe('000660.KS');
  });
});

describe('닫기 저장', () => {
  it('키를 저장하고 다시 읽는다. 깨진 값은 빈 목록으로 읽는다', () => {
    const store = memoryStore();
    expect(readDismissedBuyReasons(store).size).toBe(0);
    rememberDismissedBuyReason('005930.KS:2026-12-02', store);
    rememberDismissedBuyReason('005930.KS:2026-12-02', store);
    expect([...readDismissedBuyReasons(store)]).toEqual(['005930.KS:2026-12-02']);
    expect(readDismissedBuyReasons(memoryStore('{broken')).size).toBe(0);
    expect(readDismissedBuyReasons(memoryStore('{"a":1}')).size).toBe(0);
  });

  it('최근 30개만 남기고, 저장소가 없거나 실패해도 오류를 내지 않는다', () => {
    const store = memoryStore();
    for (let i = 0; i < 35; i++) rememberDismissedBuyReason(`S${i}:2026-12-02`, store);
    const kept = JSON.parse(store.raw() ?? '[]') as string[];
    expect(kept).toHaveLength(30);
    expect(kept[0]).toBe('S5:2026-12-02');
    const failing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(() => rememberDismissedBuyReason('X:2026-12-02', failing)).not.toThrow();
    expect(readDismissedBuyReasons(null).size).toBe(0);
  });
});
