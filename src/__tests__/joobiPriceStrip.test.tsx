import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import PriceStrip from '@/components/learning/JoobiPriceStrip';
import type { AssistantEvidencePacket, PriceComparison } from '@/lib/assistantEvidence';
import { parseJoobiPricePreview, pricePreviewFromEvidence, type JoobiPricePreview } from '@/lib/joobiProgress';

const krPrice: PriceComparison = {
  symbol: '340810.KQ', label: '시선AI', currency: 'KRW', sessionState: 'intraday',
  day: '2026-11-27', baselineDay: '2026-11-26', at: '2026-11-27T04:00:00.000Z', price: 106, changePercent: -5.36,
};
const benchmark = { ...krPrice, symbol: '^KQ11', label: '코스닥 시장', changePercent: 0 };
const packet: AssistantEvidencePacket = {
  version: 1, symbol: krPrice.symbol, price: krPrice, checkedAt: '2026-11-27T04:01:00.000Z',
  period: '1d', comparisons: [benchmark], evidence: [], gaps: [],
  otherWindow: { reference: 'previous', period: '1d', price: { ...krPrice, sessionState: 'closed',
    day: '2026-11-26', baselineDay: '2026-11-25', changePercent: 12 } },
};
const html = (preview: JoobiPricePreview, explainBasis = false) =>
  renderToStaticMarkup(<PriceStrip preview={preview} explainBasis={explainBasis} />);

function rowFor(shown: string, day: string) {
  const start = shown.indexOf(`data-price-day="${day}"`);
  expect(start).toBeGreaterThan(-1);
  const end = shown.indexOf('data-price-day=', start + 1);
  return shown.slice(start, end === -1 ? shown.indexOf('</dl>', start) : end);
}

it('renders checked company values in chronological order and keeps its matched benchmark folded', () => {
  const shown = html(parseJoobiPricePreview(pricePreviewFromEvidence(packet))!, true);
  expect(shown).toContain('시선AI 주가');
  expect(shown).toContain('어제 마감');
  expect(shown).toContain('오늘 장중');
  expect(shown.indexOf('+12.00%')).toBeLessThan(shown.indexOf('−5.36%'));
  expect(shown).toContain('11월 27일 오후 1시');
  const previous = rowFor(shown, '2026-11-26');
  const current = rowFor(shown, '2026-11-27');
  expect(previous).not.toContain('data-price-comparison');
  expect(current).toContain('11월 27일 코스닥과 비교');
  expect(current.indexOf('0.00%')).toBeGreaterThan(current.indexOf('data-price-comparison'));
  expect(current).not.toContain('+0.00%');
  expect(shown).not.toMatch(/<details[^>]+\bopen\b/);
  expect(html({ day:krPrice.day, baselineDay:krPrice.baselineDay, prices:[{symbol:'MU',label:'마이크론',changePercent:-0.001}] }))
    .toContain('data-direction="flat">0.00%');
});

it('compares only matching measurement windows and distinguishes market indexes and multi-session measures', () => {
  const preview = pricePreviewFromEvidence({ ...packet, symbol: '^KS11', price: { ...krPrice,
    symbol: '^KS11', label: '코스피', baselineDay: '2026-11-20' }, period: '5d',
    comparisons: [benchmark], otherWindow: { reference: 'latest', period: '1d', price: {
      ...krPrice, symbol: '^KS11', label: '코스피' } } })!;
  const shown = html(preview);
  expect(shown).toContain('코스피 등락률');
  expect(shown).toContain('최근 5거래일');
  expect(shown).toContain('최근 1거래일');
  expect(shown).not.toContain('<details');
  expect(shown).not.toContain('data-side=');
});

it('keeps quotes legible without opening disclosures or presenting synthetic charts during generation', () => {
  const preview = pricePreviewFromEvidence({ ...packet, price: { ...krPrice, changePercent: -6 } })!;
  const streaming = html(preview);
  expect(streaming).toContain('data-direction="down">−6.00%');
  expect(streaming).toContain('data-direction="up">+12.00%');
  expect(streaming).toContain('11월 25일 종가 대비');
  expect(streaming).toContain('11월 26일 종가 대비');
  expect(streaming).not.toContain('<details');
  expect(streaming).not.toContain('코스닥');
  expect(html(preview, true)).not.toContain('data-side=');
});

it('keeps unqualified legacy records useful, without supplying an observation time or relative date', () => {
  const saved = parseJoobiPricePreview({day:'2026-01-02', baselineDay:'2025-12-31',
    prices:[{symbol:'MU', label:'마이크론', changePercent:0}]})!;
  const shown = html(saved);
  expect(shown).toContain('2026년 1월 2일 마지막 가격');
  expect(shown).toContain('2025년 12월 31일 종가 대비');
  expect(shown).not.toMatch(/어제|오늘|장중|마감|0:00/);
  expect(parseJoobiPricePreview({ ...saved, day:'2026-02-30' })).toBeNull();
  expect(parseJoobiPricePreview({ ...saved, baselineDay: saved.day })).toBeNull();
});

it('uses the exchange day at answer time across Korean midnight and avoids calling the pre-holiday session yesterday', () => {
  const us = { ...krPrice, symbol:'MU', label:'마이크론', currency:'USD', at:'2026-11-27T18:00:00.000Z',
    day:'2026-11-27', baselineDay:'2026-11-25' };
  const preview = pricePreviewFromEvidence({ ...packet, price:us, checkedAt:'2026-11-27T18:02:00.000Z', comparisons:[],
    otherWindow:{reference:'previous',period:'1d',price:{ ...us,day:'2026-11-25',baselineDay:'2026-11-24',sessionState:'closed' }} })!;
  const shown = html(preview);
  expect(shown).toContain('11월 25일 마감');
  expect(shown).toContain('오늘 장중');
  expect(shown).toContain('오후 1시 미국 동부시간');
  expect(shown).not.toContain('어제');
  const retrieved = pricePreviewFromEvidence({ ...packet, price:{ ...krPrice, timeBasis:'retrieval' } })!;
  expect(html(retrieved)).not.toContain('오후 1시');
});

it('keeps each annotation inside the definition group for its trading day', () => {
  const preview = pricePreviewFromEvidence(packet)!;
  const annotations = {
    '2026-11-26': <details><summary>전날 기사 보기</summary>계약 보도</details>,
    '2026-11-27': <p>오늘 하락 사유는 자료에서 확인되지 않았어요.</p>,
    '2026-11-25': '다른 날의 보도',
  };
  const annotated = (value: JoobiPricePreview) =>
    renderToStaticMarkup(<PriceStrip preview={value} annotations={annotations} />);
  const shown = annotated(preview);
  const previousRow = shown.slice(shown.indexOf('<dt>어제 마감'), shown.indexOf('<dt>오늘 장중'));
  const latestRow = shown.slice(shown.indexOf('<dt>오늘 장중'), shown.indexOf('</dl>'));
  expect(previousRow).toMatch(/<dd[^>]*><details><summary>전날 기사 보기<\/summary>/);
  expect(previousRow).not.toContain('오늘 하락 사유');
  expect(latestRow).toMatch(/<dd[^>]*><p>오늘 하락 사유/);
  expect(latestRow).not.toContain('계약 보도');
  expect(shown).not.toContain('다른 날의 보도');
  expect(annotated({ ...preview, otherWindow: undefined })).not.toContain('오늘 하락 사유');
  expect(annotated({ ...preview, period: '5d' })).not.toContain('오늘 하락 사유');
  expect(annotated({ ...preview, otherWindow: { ...preview.otherWindow!, day: preview.day } })).not.toContain('오늘 하락 사유');
  expect(annotated({ ...preview, otherWindow: { ...preview.otherWindow!, symbol: 'MU' } })).not.toContain('오늘 하락 사유');
});

it('opens each baseline in its own row, keeping the secondary observation and low out of the other day', () => {
  const preview = pricePreviewFromEvidence(packet)!;
  const shown = renderToStaticMarkup(<PriceStrip preview={preview} explainBasis intradayLowChangePercent={-7} />);
  const previous = rowFor(shown, '2026-11-26');
  const current = rowFor(shown, '2026-11-27');
  expect(shown.match(/data-price-basis=/g)).toHaveLength(2);
  expect(previous).toMatch(/data-price-basis=""[^>]*><summary[^>]*>[^<]*<span>11월 25일 종가 대비<\/span><\/summary>/);
  expect(current).toMatch(/data-price-basis=""[^>]*><summary[^>]*>[^<]*<span>11월 26일 종가 대비<\/span><\/summary>/);
  expect(shown).not.toMatch(/<details[^>]+\bopen\b/);
  expect(previous).toContain('11월 26일 마감 가격은 11월 25일 종가보다 12.00% 높았어요.');
  expect(previous).not.toMatch(/5.36%|최저가/);
  expect(current).toContain('11월 27일 오후 1시 가격은 11월 26일 종가보다 5.36% 낮았어요.');
  expect(current).toContain('날짜와 시각은 한국시간이에요.');
  expect(current).toContain('최저가는 직전 거래일 종가보다 7.00% 낮았어요.');
  expect(current).not.toContain('12.00%');
});

it('attaches the benchmark to the primary day when the follow-up day comes later', () => {
  const previous = packet.otherWindow!.price;
  const preview = pricePreviewFromEvidence({ ...packet, price: previous,
    comparisons: [{ ...previous, symbol: '^KQ11', label: '코스닥 시장', changePercent: -1 }],
    otherWindow: { reference: 'latest', period: '1d', price: krPrice },
  })!;
  for (const data of [preview, parseJoobiPricePreview(preview)!]) {
    const shown = html(data, true);
    expect(rowFor(shown, '2026-11-26')).toContain('11월 26일 코스닥과 비교');
    expect(rowFor(shown, '2026-11-27')).not.toContain('코스닥');
    expect(shown.match(/data-price-comparison=/g)).toHaveLength(1);
  }
});

it('separates the last session low from the starting close for a five-session index return', () => {
  const preview = pricePreviewFromEvidence({ ...packet, otherWindow: undefined, period: '5d',
    price: { ...benchmark, baselineDay: '2026-11-20', changePercent: 1.23 }, comparisons: [] })!;
  const shown = renderToStaticMarkup(<PriceStrip preview={preview} explainBasis intradayLowChangePercent={-0.45} />);
  expect(shown).toContain('11월 20일 종가보다 1.23% 높았어요.');
  expect(shown).toContain('이날 지수의 장중 최저치는 직전 거래일 종가보다 0.45% 낮았어요.');
});

it('names the actual comparison range and markets, including across two calendar years', () => {
  const preview: JoobiPricePreview = {
    day: '2026-01-05', baselineDay: '2025-12-26', period: '5d', answerDay: '2026-01-05',
    marketZone: 'America/New_York', sessionState: 'closed',
    prices: [{ symbol: 'MU', label: '마이크론', changePercent: 2 },
      { symbol: '^IXIC', label: '나스닥', changePercent: -1 },
      { symbol: '^GSPC', label: 'S&P 500', changePercent: 0 }],
  };
  expect(html(preview, true)).toContain('2025년 12월 26일~2026년 1월 5일 나스닥 · S&amp;P 500 비교');
  expect(html(preview, true)).toContain('미국 동부시간');
  expect(html({ ...preview, period: undefined, answerDay: undefined }, true)).toContain('2025년 12월 26일~2026년 1월 5일');
});

it('explains a longer period, a flat index and legacy or rounded observations accurately', () => {
  const preview = pricePreviewFromEvidence({ ...packet, otherWindow: undefined, period: '5d',
    price: { ...benchmark, baselineDay: '2026-11-20', timeBasis: 'retrieval' }, comparisons: [] })!;
  const shown = renderToStaticMarkup(<PriceStrip preview={preview} explainBasis />);
  expect(shown).toContain('11월 27일 장중 지수는 11월 20일 종가와 같았어요.');
  expect(shown).not.toContain('오후 1시');
  const legacy = { day: '2026-01-02', baselineDay: '2025-12-31', prices: [{ symbol: 'MU', label: '마이크론', changePercent: -0.001 }] };
  const saved = renderToStaticMarkup(<PriceStrip preview={legacy} explainBasis />);
  expect(saved).toContain('2026년 1월 2일 마지막으로 확인한 가격은 2025년 12월 31일 종가와의 차이가 작아 등락률이 0.00%로 표시돼요.');
  expect(saved).not.toContain('한국시간');
});
