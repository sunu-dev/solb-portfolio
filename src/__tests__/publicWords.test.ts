import { describe, expect, it } from 'vitest';
import { askedWord } from '@/components/public/WordFinder';
import { FINANCIAL_TERMS, financialTerm } from '@/lib/financialTerms';
import { CALCULATOR_PATHS, CALENDAR_PATHS, WORD_PATHS } from '@/lib/publicPaths';
import { PLAIN_WORDS, WORD_PAGES, WORDS_CHECKED, WORDS_CHECKED_ON, wordDescription, wordExample, wordMeaning, wordPage } from '@/lib/words';
import { candles, chartPanels, spreadLabels } from '@/lib/words/chartPicture';

const squash = (text: string) => text.toLowerCase().replace(/[\s·]/g, '');

describe('공개 용어 사전', () => {
  it('주소는 영문 소문자와 붙임표로만 짓고 겹치지 않는다', () => {
    const slugs = WORD_PAGES.map(word => word.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  it('앱 사전에 있는 용어만 쓰고, 같은 용어를 화면과 목록에 두 번 싣지 않는다', () => {
    const used = WORD_PAGES.flatMap(word => word.ids);
    for (const word of WORD_PAGES) for (const id of word.ids) expect(financialTerm(id), `${word.slug}: ${id}`).toBeDefined();
    const plain = PLAIN_WORDS.map(word => word.id);
    expect(plain.length).toBeGreaterThanOrEqual(28);
    expect(plain.filter(id => used.includes(id))).toEqual([]);
    expect(new Set([...used, ...plain]).size).toBeLessThanOrEqual(FINANCIAL_TERMS.length);
  });

  it('화면마다 뜻·뉴스·내 주식·견줄 말·질문·출처가 모두 있다', () => {
    for (const word of WORD_PAGES) {
      expect(wordMeaning(word).length, word.slug).toBeGreaterThan(30);
      expect(word.news.length, word.slug).toBeGreaterThan(0);
      expect(word.mine.length, word.slug).toBeGreaterThan(30);
      expect(word.compare.length, word.slug).toBeGreaterThan(0);
      expect(word.faqs.length, word.slug).toBeGreaterThan(0);
      expect(word.sources.length, word.slug).toBeGreaterThan(0);
      for (const source of word.sources) expect(source.url, word.slug).toMatch(/^https:\/\//);
      expect(word.ask.length, word.slug).toBeLessThanOrEqual(200);
      expect(Boolean(word.picture ?? word.tables ?? wordExample(word)), word.slug).toBe(true);
    }
  });

  it('견줄 말과 함께 볼 화면은 실제로 있는 주소다', () => {
    const known = new Set([...CALENDAR_PATHS, ...WORD_PATHS, ...CALCULATOR_PATHS]);
    for (const word of WORD_PAGES) {
      for (const other of word.compare) if (other.slug) { expect(wordPage(other.slug), `${word.slug} → ${other.slug}`).toBeDefined(); expect(other.slug).not.toBe(word.slug); }
      for (const link of word.seeAlso ?? []) expect(known.has(link.href), `${word.slug} → ${link.href}`).toBe(true);
    }
  });

  it('검색 설명은 문장 가운데에서 끊기지 않는다', () => {
    for (const word of WORD_PAGES) {
      const text = wordDescription(word);
      expect(text, word.slug).toMatch(/[요다][.]$/);
      expect(wordMeaning(word).startsWith(text), word.slug).toBe(true);
    }
  });

  it('확인한 날은 날짜 하나에서 만든다', () => {
    expect(WORDS_CHECKED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(WORDS_CHECKED_ON).toMatch(/^\d{4}년 [1-9]\d?월 [1-9]\d?일$/);
  });
});

describe('용어 찾기', () => {
  it('검색하던 버릇대로 적어도 용어만 남긴다', () => {
    expect(['공매도 뜻', 'PER이란?', '공매도란', ' 배당락 의미 ', '빚투', '뜻', 'ETF?'].map(askedWord)).toEqual(['공매도', 'PER', '공매도', '배당락', '빚투', '뜻', 'ETF']);
  });

  it('찾기 칸의 예로 든 말은 모두 찾아진다', () => {
    const keys = WORD_PAGES.map(word => squash([word.name, ...word.aliases ?? [], word.summary].join(' ')));
    for (const text of ['시총', '빚투', '20일선']) expect(keys.some(key => key.includes(squash(text))), text).toBe(true);
  });
});

describe('지어낸 가격으로 그린 그림', () => {
  it('이름표는 정해 둔 간격보다 가까워지지 않고 그림을 벗어나지 않는다', () => {
    for (const ys of [[50, 50, 50, 50], [98, 99, 100], [0, 1, 2], [10, 90]]) {
      const placed = spreadLabels(ys).toSorted((a, b) => a - b);
      placed.forEach((y, index) => { if (index) expect(y - placed[index - 1]).toBeGreaterThanOrEqual(12.99); });
      expect(placed.at(-1)!).toBeLessThanOrEqual(100);
    }
  });

  it('선은 모두 같은 칸 수로 그려지고 빈 값이 없다', () => {
    for (const chart of ['average', 'rsi', 'macd', 'bollinger'] as const) {
      for (const panel of chartPanels(chart)) for (const line of panel.lines) {
        expect(line.path.match(/[ML]/g), `${chart} ${line.name}`).toHaveLength(50);
        expect(line.path, `${chart} ${line.name}`).not.toMatch(/NaN|undefined|null/);
      }
    }
  });

  it('양봉은 시가보다 종가가 높고, 고가와 저가가 양 끝이다', () => {
    for (const candle of candles()) {
      const price = Object.fromEntries(candle.prices.map(item => [item.name, item.value]));
      expect(price.종가 > price.시가).toBe(candle.rising);
      expect(Math.max(...Object.values(price))).toBe(price.고가);
      expect(Math.min(...Object.values(price))).toBe(price.저가);
    }
  });
});
