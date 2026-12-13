import { describe, expect, it } from 'vitest';
import { EXPLORATION_TOPICS } from '@/lib/contextExploration';
import { FINANCIAL_TERMS } from '@/lib/financialTerms';
import { FUNDS } from '@/lib/fundExploration';
import { getStockReadingPage, readingMentions, type ReadingContext, type ReadingRef } from '@/lib/stockReadingGraph';
import { companyBusinessProfile, readDetailCompanyProfile, type DetailCompanyProfile } from '@/lib/companyBusinessProfile';

// A successful profile read returns this static projection when there is no managed publication.
const published = (symbol: string): DetailCompanyProfile => ({ resolvedSymbol: symbol, business: companyBusinessProfile(symbol) });
const samsung = { symbol: '005930.KS', name: '삼성전자', profile: published('005930.KS') };
function page(kind: ReadingRef['kind'], id: string, context: ReadingContext = samsung, peer?: DetailCompanyProfile) {
  const result = getStockReadingPage({ kind, id }, context, peer);
  if (!result) throw Error('Unreachable reading page: ' + kind + ' ' + id);
  return result;
}

describe('linked reading in stock details', () => {
  it('gives every industry and investing article distinct lead, body and closing paragraphs', () => {
    for (const topic of EXPLORATION_TOPICS) {
      const article = page('topic', topic.id);
      const paragraphs = [article.summary, ...article.sections.map(section => section.body)];
      // 따로 열리는 문서는 이어 읽기 화면에서 비워 둔 요약·확인할 것을 산업 기준으로 채워 한 편으로 완결된다.
      expect(topic.steps.length, topic.id).toBeGreaterThan(0);
      expect(paragraphs.every(Boolean), topic.id).toBe(true);
      expect(paragraphs.at(-1), topic.id).toBe(topic.condition);
      for (const step of topic.steps) expect(paragraphs, topic.id).toContain(step.body);
      expect(new Set(paragraphs).size, topic.id).toBe(paragraphs.length);
    }
  });

  it('opens the NAND comparison with both companies and their product difference before explaining the terms', () => {
    const article = page('topic', 'sector:nand-storage:check');
    const lead = article.summary.split('.')[0];
    expect(lead).toMatch(/샌디스크와 마이크론.*NAND.*SSD.*마이크론.*HBM/);
    expect(readingMentions(lead, article).filter(mention => mention.link.ref.kind === 'stock')
      .map(mention => mention.link.ref.id)).toEqual(['SNDK', 'MU']);
    expect(article.sections[0].body).toMatch(/파일을 보관.*AI 칩.*빠르게/);
    expect(article.sections.find(section => section.title === '다음에 확인할 점')?.body).toContain('같은 기간의 NAND 판매량');
    expect(article.sources.some(source => source.label.includes('샌디스크'))).toBe(true);
    expect(article.sources.some(source => source.label.includes('마이크론'))).toBe(true);
  });

  it('follows a Korean company into an industry, a related concept and another sourced company', () => {
    const start = page('stock', '005930');
    expect(start.title).toBe('삼성전자');
    const first = start.links[0].ref;
    const concept = page(first.kind, first.id);
    expect(concept.sources.length).toBeGreaterThan(0);
    expect(concept.links.some(link => link.ref.kind === 'topic')).toBe(true);
    const micron = concept.links.find(link => link.ref.kind === 'stock' && link.ref.id === 'MU')!;
    const next = page(micron.ref.kind, micron.ref.id, samsung, published(micron.ref.id));
    expect(next.title).toBe('마이크론');
    expect(next.links.map(link => link.ref.id)).toContain('hbm');
    expect(next.sources[0].url).toMatch(/^https:/);
  });

  it('links a fund to its benchmark and examples, and follows the benchmark back to a real fund', () => {
    const qqq = page('stock', 'QQQ', { symbol: 'QQQ' });
    const first = qqq.links[0];
    expect(first.ref).toEqual({ kind: 'term', id: 'benchmark:나스닥100' });
    expect(page(first.ref.kind, first.ref.id).links.map(link => link.ref.id)).toContain('QQQ');
    expect(qqq.links.find(link => link.ref.id === 'MSFT')?.reason).toContain('기업 사례');
    expect(qqq.links.some(link => link.ref.id === 'QQQM')).toBe(true);
    expect(qqq.sources.every(source => source.url.startsWith('https://'))).toBe(true);
  });

  it('keeps an uncovered stock or product on general learning paths', () => {
    const context = { symbol: 'UNREVIEWED', profile: published('UNREVIEWED') };
    const unknown = page('stock', context.symbol, context);
    expect(unknown.links.every(link => link.ref.kind === 'term')).toBe(true);
    expect(unknown.sources).toEqual([]);
    expect(unknown.summary).toContain('현재 확인할 수 없어요');
    const product = page('stock', context.symbol, { ...context, isFund: true });
    expect(product.summary).toContain('투자 대상과 운용 방식은 아직 확인하지 못했어요');
    expect(product.links.every(link => link.ref.kind === 'term')).toBe(true);
  });

  it('honors withdrawn or expired business copy and never lends the origin profile to another company', () => {
    const context: ReadingContext = { ...samsung, profile: { business: {
      symbol: samsung.symbol, origin: 'engine', level: 'detailed', sources: [{ label: 'old', url: 'https://invalid.example' }],
      summary: 'withdrawn copy', customers: 'x', watch: 'x', revenue: 'x', validUntil: '2020-01-01',
    } } };
    const expired = page('stock', samsung.symbol, context);
    expect(expired.sources).toEqual([]);
    expect(expired.sections).toEqual([]);
    expect(expired.summary).not.toContain('withdrawn');
    const other = page('stock', 'NVDA', context, published('NVDA'));
    expect(other.title).toBe('엔비디아');
    expect(other.sources.length).toBeGreaterThan(0);
  });

  it('does not restore business copy before the origin or a linked company has a matching publication decision', () => {
    const origin = { symbol: 'MSFT' };
    const waiting = page('stock', 'MSFT', origin);
    expect(waiting.summary).toContain('공개 상태를 확인');
    const peer = page('stock', 'NVDA', samsung);
    expect(peer.sources).toEqual([]);
    expect(peer.sections).toEqual([]);
    expect(peer.links.length).toBeGreaterThan(0);
    const wrong = page('stock', 'NVDA', samsung, published('MSFT'));
    const outage = page('stock', 'NVDA', samsung, readDetailCompanyProfile('NVDA', 0));
    const withheld = page('stock', 'NVDA', samsung, {
      business: { symbol: 'NVDA', level: 'missing', origin: 'engine', sources: [], availability: 'rechecking' },
    });
    for (const result of [wrong, outage, withheld]) {
      expect(result.sources).toEqual([]);
      expect(result.sections).toEqual([]);
    }
    expect(outage.summary).toContain('불러오지 못했어요');
    expect(withheld.summary).toContain('출처를 다시 확인');
    expect(page('stock', 'NVDA', samsung, published('NVDA')).sources.length).toBeGreaterThan(0);
  });

  it('rejects profiles whose explicit exchanges disagree even for a bare code', () => {
    const bare = '1234Y0';
    const context: ReadingContext = { symbol: bare, isFund: true, profile: {
      classification: { symbol: bare + '.KS', name: 'wrong fund', status: 'etp', checkedAt: '2026-11-30' },
      resolvedSymbol: bare + '.KQ',
    } };
    const result = page('stock', bare, context);
    expect(result.title).toBe(bare);
    expect(result.kindLabel).not.toBe('상장상품');
    expect(result.links.map(link => link.ref.id)).not.toContain('index');
  });

  it('keeps the original offsets, longest term, correct stock and no self-links in inline prose', () => {
    const hbm = page('topic', 'hbm');
    const text = 'HBM을 쓰는 엔비디아와 SK하이닉스, GPU, NYSE 반도체지수와 매출을 읽어요.';
    const found = readingMentions(text, hbm);
    expect(found.map(item => [text.slice(item.start, item.end), item.link.ref.id])).toEqual([
      ['엔비디아', 'NVDA'], ['SK하이닉스', '000660.KS'], ['GPU', 'gpu'], ['NYSE 반도체지수', 'nyse-semiconductor'], ['매출', 'revenue'],
    ]);
    expect(readingMentions('가상엔비디아 삼성전자서비스 새GPU기술', hbm)).toEqual([]);
  });

  it('resolves outgoing edges for every reviewed topic, term and fund without duplicate links or dead ends', () => {
    const refs: ReadingRef[] = [
      ...EXPLORATION_TOPICS.map(({ id }) => ({ kind: 'topic' as const, id })),
      ...FINANCIAL_TERMS.map(({ id }) => ({ kind: 'term' as const, id })),
      ...FUNDS.map(({ symbol }) => ({ kind: 'stock' as const, id: symbol })),
    ];
    const resolved = new Set<string>();
    const key = (ref: ReadingRef) => ref.kind + ':' + ref.id;
    for (const ref of refs) {
      const node = page(ref.kind, ref.id, samsung, ref.kind === 'stock' ? published(ref.id) : undefined);
      expect(node.links.length, key(ref)).toBeGreaterThanOrEqual(2);
      const keys = node.links.map(link => key(link.ref));
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).not.toContain(key(ref));
      for (const link of node.links) {
        expect(link.reason).toBeTruthy();
        if (!resolved.has(key(link.ref))) {
          const linked = link.ref.kind === 'stock' ? published(link.ref.id) : undefined;
          expect(getStockReadingPage(link.ref, samsung, linked), key(link.ref)).toBeTruthy();
          resolved.add(key(link.ref));
        }
      }
    }
    expect(getStockReadingPage({ kind: 'topic', id: 'unknown-topic' }, samsung)).toBeNull();
    expect(getStockReadingPage({ kind: 'term', id: 'unknown-term' }, samsung)).toBeNull();
  });
});
