import { describe, expect, it, vi } from 'vitest';
import { mergeWatchEvent, presentWatchEvent, sidecarIsLive, type SidecarNotice } from '@/lib/marketWatch';
import { krxWatchEvents, noticeHistory, type RssItem } from '@/lib/marketWatchAnalysis';
import { enrichSidecar, parseSidecarTrigger, readSidecarTrigger } from '@/lib/marketWatchSidecarDocument';

const viewer = 'https://kind.krx.co.kr/common/disclsviewer.do';
const receipt = '20261125000057';
const docNo = '20261125000135';
const path = 'https://kind.krx.co.kr/external/2026/11/25/000057/20261125000135/99405.htm';
const title = '유가증권시장 매도 사이드카(Side car) 발동';
const source = (id: string) => `${viewer}?method=searchInitInfo&acptNo=${id}`;
const item: RssItem = { title, publisher: '유가증권시장', category: '시장조치', url: source(receipt), at: '2026-11-25T00:09:00.000Z' };
const now = Date.parse(item.at);
const candidate = krxWatchEvents([item], now)[0];
const notice = candidate.sidecar!;
const clock = '2026-11-25T00:08:32.000Z';
const form = (title: string, label: string, date: string, time: string) =>
  `<title>:: 99405_${title}</title><table><tr><td>내용</td><td>프로그램${title.includes('매수') ? '매수' : '매도'}호가 효력정지</td></tr><tr><td>${label}</td><td><span>${date}</span></td><td>${time}</td></tr></table>`;
const html = form(title, '2. 발동일시', '2026년11월25일', '09시08분32초');
const main = `<select id="mainDoc"><option value='${docNo}|Y'selected="selected">${title} (2026.11.25)</option></select>`;
const location = (url: string) => `<script>parent.setPath('','${url}','/external','03','13')</script>`;
function requestFor(first = main, second = location(path), last = html) {
  return vi.fn<typeof fetch>(async input => {
    const url = String(input);
    if (url === source(receipt)) return new Response(first);
    if (url === `${viewer}?method=searchContents&docNo=${docNo}`) return new Response(second);
    if (url === path) return new Response(last);
    throw new Error('Unexpected URL');
  });
}

describe('KIND sidecar document verification', () => {
  it('follows the linked receipt, selected main document and matching original before adopting a clock', async () => {
    const request = requestFor();
    const result = await enrichSidecar(candidate, now, request);
    expect(result.sidecar).toEqual({ ...notice, triggeredAt: clock });
    expect(request).toHaveBeenCalledTimes(3);
    for (const [, options] of request.mock.calls) expect(options?.redirect).toBe('error');
    const stored = mergeWatchEvent(result, undefined, item.at);
    expect((await enrichSidecar(candidate, now, request, stored)).sidecar).toEqual(result.sidecar);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('recognizes both published date rows and both markets', () => {
    const kosdaq = '코스닥시장 프로그램매수호가 일시효력정지(Sidecar 발동)';
    const other: SidecarNotice = { ...notice, market: 'KOSDAQ', direction: 'buy', publishedAt: '2026-11-27T01:23:00Z', receipt: '20261127000234' };
    expect(parseSidecarTrigger(form(kosdaq, '1. 일자 및 시각', '2026-11-27', '10:22:21'), other)).toBe('2026-11-27T01:22:21.000Z');
    expect(parseSidecarTrigger(form('유가증권시장 매수 사이드카(Side car) 발동', '2. 발동일시', '2026년11월30일', '12시16분37초'),
      { ...notice, direction: 'buy', publishedAt: '2026-11-30T03:17:00Z', receipt: '20261130000408' })).toBe('2026-11-30T03:16:37.000Z');
  });

  it.each([
    ['missing clock', html.replace('09시08분32초', '09시08분')],
    ['wrong date', html.replace('25일', '24일')],
    ['wrong direction', html.replace('매도', '매수')],
    ['contradictory body direction', html.replace('프로그램매도호가', '프로그램매수호가')],
    ['wrong market', html.replace('유가증권시장', '코스닥시장')],
    ['wrong row', html.replace('발동일시', '공시시각')],
    ['duplicate rows', html + html],
    ['invalid minute', html.replace('08분', '61분')],
    ['future trigger relative to publication', html.replace('08분', '11분')],
    ['release', html.replace('발동', '발동 해제')],
  ])('keeps an unverified clock empty for %s', (_label, invalid) => {
    expect(parseSidecarTrigger(invalid, notice)).toBeNull();
  });

  it.each([path.replace('kind.krx.co.kr', 'unrelated.example'), path.replace('000057/', '000058/'), path + '?other',
    path.replace(docNo, '20261125000136')])('never requests an unbound document location', async invalid => {
    const request = requestFor(main, location(invalid));
    expect(await readSidecarTrigger(notice, request)).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('requires a market-matching selected main document and a previously verified public receipt', async () => {
    const request = requestFor(main.replace(title, '사업보고서'));
    expect(await readSidecarTrigger(notice, request)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(await readSidecarTrigger({ ...notice, sourceUrl: path }, request)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not fetch old receipts or use a publication time during outages', async () => {
    const failing = vi.fn<typeof fetch>().mockRejectedValue(new Error('unavailable'));
    expect((await enrichSidecar(candidate, now + 86400000, failing)).sidecar?.triggeredAt).toBeNull();
    expect(failing).not.toHaveBeenCalled();
    expect((await enrichSidecar(candidate, now, failing)).sidecar?.triggeredAt).toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);
  });
});

describe('sidecar lifecycle and old data', () => {
  const verified = { ...notice, triggeredAt: clock };
  const start = Date.parse(clock);
  it('is current only after publication and before the exact fifth minute', () => {
    expect(sidecarIsLive(verified, start - 1)).toBe(false);
    expect(sidecarIsLive(verified, now - 1)).toBe(false);
    expect(sidecarIsLive(verified, now)).toBe(true);
    expect(sidecarIsLive(verified, start + 299999)).toBe(true);
    expect(sidecarIsLive(verified, start + 300000)).toBe(false);
    for (const field of [{ direction: null }, { triggeredAt: null }, { phase: 'released' as const }, { phase: 'withdrawn' as const },
      { triggeredAt: 'bad' }, { sourceUrl: 'https://example.com' }, { receipt: '20261124000057' }]) {
      expect(sidecarIsLive({ ...verified, ...field }, now)).toBe(false);
    }
  });
  it('keeps distinct same-minute receipts in history and never reactivates an earlier receipt', () => {
    const withdrawn = { ...item, title: '유가증권시장 매도 사이드카 발동 공시 취소(미발동)', url: source('20261125000060') };
    const release = { ...item, title: '유가증권시장 매도 사이드카 해제', url: source('20261125000059') };
    const thread = krxWatchEvents([withdrawn, release, item], now)[0];
    expect(thread.sidecar).toMatchObject({ phase: 'withdrawn', receipt: '20261125000060', triggeredAt: null });
    expect(noticeHistory(thread).map(revision => revision.sourceUrl)).toEqual([item.url, release.url, withdrawn.url]);
    const saved = mergeWatchEvent(thread, undefined, item.at);
    expect(mergeWatchEvent(candidate, saved, item.at).sidecar?.phase).toBe('withdrawn');
    expect(krxWatchEvents([release, item], now)[0].sidecar?.phase).toBe('released');
  });
  it('restores old JSON records as history without assigning a made-up trigger clock', () => {
    const stored = { ...mergeWatchEvent(candidate, undefined, item.at), sidecar: undefined };
    expect(presentWatchEvent(stored).sidecar).toEqual(notice);
    expect(sidecarIsLive(presentWatchEvent(stored).sidecar!, now)).toBe(false);
  });
});
