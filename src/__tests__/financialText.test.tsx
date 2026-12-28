import { readFileSync } from 'node:fs';
import { describe,it,expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import FinancialText from '@/components/common/FinancialText';
import { FINANCIAL_TERMS,financialTerm,financialTermMatches } from '@/lib/financialTerms';
import FundExploration from '@/components/explore/FundExploration';
import { fundProfile } from '@/lib/fundExploration';
describe('beginner definitions at the point of confusion',()=>{
  it('distinguishes the exchange, its semiconductor index, the benchmark and the ETF',()=>{
    const found=financialTermMatches('NYSE 반도체지수를 따르는 ETF의 기초지수와 NYSE는 무슨 뜻인가요?');
    expect(found.map(x=>x.id)).toEqual(['nyse-semiconductor','etf','benchmark','nyse']);
    expect(financialTerm('etf')?.meaning).toContain('거래소에서 사고팔');
    expect(financialTerm('nyse-semiconductor')?.meaning).toContain('30곳');
  });
  it('does not mistake part of a ticker or longer English word for an acronym',()=>{
    expect(financialTermMatches('ETFX라는 종목과 ABCNYSE라는 이름')).toEqual([]);
  });
  it('links the full stabilization fund name and protects its suffix when repeated or open', () => {
    const id = 'stock-market-stabilization-fund';
    const term = financialTerm(id)!;
    for (const alias of term.aliases) {
      expect(financialTermMatches(alias + '는')).toEqual([{ id, word: alias, index: 0 }]);
    }
    const sentence = '증안펀드는 증권시장안정펀드의 줄임말이에요. 일반 펀드와 목적이 달라요.';
    const standalone = { id: 'fund', word: '펀드', index: sentence.lastIndexOf('펀드') };
    expect(financialTermMatches(sentence)).toEqual([{ id, word: '증안펀드', index: 0 }, standalone]);
    expect(financialTermMatches(sentence, id)).toEqual([standalone]);
    const html = renderToStaticMarkup(<FinancialText>{sentence}</FinancialText>);
    expect(html).toContain('aria-label="증안펀드 뜻 보기">증안펀드</button>는 증권시장안정펀드');
    expect(html).toContain('aria-label="펀드 뜻 보기">펀드</button>와');
  });
  it('uses the shared beginner currency definition consistently instead of a company-specific cash-flow lesson',()=>{
    expect(financialTermMatches('환율이 내려가면 달러당 원화 환율도 확인해요.').map(x=>x.id)).toEqual(['fx']);
    expect(financialTermMatches('환율은 서로 다른 돈을 바꾸는 비율이에요.','fx')).toEqual([]);
    expect(financialTerm('fx')?.meaning).toContain('1달러');
  });
  it('renders semantic, keyboard-operable definition buttons without opening a dialog on page load',()=>{
    const html=renderToStaticMarkup(<FinancialText>ETF와 기초지수의 뜻</FinancialText>);
    expect(html).toContain('aria-label="ETF 뜻 보기"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('data-financial-term="benchmark"');
    expect(html).not.toContain('<dialog');
  });
  // 담는 카드가 button 전체에 모양을 주면 글 속 용어가 밑줄이 아니라 큰 상자가 된다(공부 글, 2026-11-10~12-28).
  it.each([
    ['src/components/analysis/StockLearning.module.css', '.card button'],
    ['src/components/explore/ContextExploration.module.css', '.explore button'],
  ])('%s의 단추 모양은 글 속 용어를 뺀다', (file, broad) => {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap(match => match[1].split(',')).map(part => part.trim());
    const rules = selectors.filter(part => part.startsWith(broad) && !part.endsWith(':focus-visible'));
    expect(rules.length).toBeGreaterThan(1);
    expect(rules.filter(part => !part.startsWith(`${broad}:where(:not([data-financial-term]))`))).toEqual([]);
  });
  it('links SOXL prose and answer headings, while keeping question buttons free of nested buttons',()=>{
    const html=renderToStaticMarkup(<FundExploration symbol="SOXL" fund={fundProfile('SOXL')} />);
    expect(html).toContain('data-financial-term="etf"');
    expect(html).not.toMatch(/<button[^>]*data-fund-question[^>]*>(?:(?!<\/button>)[\s\S])*<button/);
    const answer=renderToStaticMarkup(<FundExploration symbol="SOXL" fund={fundProfile('SOXL')} embedded initialQuestion="target" />);
    expect(answer).toContain('data-financial-term="nyse-semiconductor"');
  });
  it('keeps every definition sourced and every related concept reachable',()=>{
    expect(new Set(FINANCIAL_TERMS.map(t=>t.id)).size).toBe(FINANCIAL_TERMS.length);
    for(const term of FINANCIAL_TERMS) {
      expect(new URL(term.source).protocol,term.id).toBe('https:');
      expect(term.meaning.length,term.id).toBeGreaterThan(25);
      for(const id of term.related??[])expect(financialTerm(id),`${term.id} → ${id}`).toBeDefined();
    }
  });
});
