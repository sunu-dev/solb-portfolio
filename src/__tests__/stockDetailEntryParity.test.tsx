import {afterEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
const renderState = vi.hoisted(() => ({ loading: false, openStandaloneCalculator: false }));
// Exercise the settled screen, without running network effects during server rendering.
vi.mock('react',async()=>{
 const real=await vi.importActual<typeof import('react')>('react');
 return {...real,useEffectEvent:(fn:unknown)=>fn,useState:(initial:unknown)=>
   real.useState(initial === true ? renderState.loading : initial === false ? renderState.openStandaloneCalculator : initial)};
});
vi.mock('@/components/portfolio/BuySimulator', async () => {
  const simulator = await vi.importActual<typeof import('@/components/portfolio/BuySimulator')>('@/components/portfolio/BuySimulator');
  return { default: vi.fn(simulator.default) };
});
vi.mock('@/lib/supabase',()=>({supabase:{auth:{getSession:vi.fn(),onAuthStateChange:vi.fn()}}}));
vi.mock('@/store/portfolioStore',async()=>{
 const actual=await vi.importActual<typeof import('@/store/portfolioStore')>('@/store/portfolioStore');
 const store=actual.usePortfolioStore;
 return {...actual,usePortfolioStore:Object.assign((selector:(s:ReturnType<typeof store.getState>)=>unknown)=>selector(store.getState()),store)};
});
import AnalysisPanel from '@/components/analysis/AnalysisPanel';
import BuySimulator from '@/components/portfolio/BuySimulator';
import {usePortfolioStore} from '@/store/portfolioStore';
import type { PortfolioStocks, StockItem } from '@/config/constants';
import { getDetailRecords, selectDetailRecord } from '@/lib/stockDetailRecords';
const original=usePortfolioStore.getState();
afterEach(()=>{ usePortfolioStore.setState(original); renderState.loading = false; renderState.openStandaloneCalculator = false; vi.mocked(BuySimulator).mockClear(); });
describe('stock detail entry parity',()=>{
  it('names the detail and chat entry for a bare or exchange-qualified Siseon link before a profile arrives', () => {
    for (const symbol of ['340810', '340810.KQ']) {
      usePortfolioStore.setState({ analysisSymbol: symbol, macroData: {}, stocks: { investing: [], watching: [], sold: [] } });
      const html = renderToStaticMarkup(<AnalysisPanel />);
      expect(html).toContain('aria-label="시선AI 살펴보기"');
      expect(html).toContain('시선AI, 어떤 점이 궁금하세요?');
    }
  });

  function personalText({
    symbol = 'MSFT', avgCost = 100_000, costCurrency = 'KRW', displayCurrency = 'KRW',
    price = 110, rate, purchaseRate,
  }: {
    symbol?: string; avgCost?: number; costCurrency?: 'USD' | 'KRW';
    displayCurrency?: 'USD' | 'KRW'; price?: number; rate?: number; purchaseRate?: number;
  } = {}) {
    const macroData: typeof original.macroData = {
      [symbol]: { c: price, d: 1, dp: 1, t: 1700000000, o: price, h: price, l: price, pc: price - 1 },
    };
    if (rate) macroData['USD/KRW'] = { value: rate, change: null, changePercent: null };
    const holding = { symbol, name: symbol, currency: costCurrency, avgCost, shares: 2, targetReturn: 10, purchaseRate };
    usePortfolioStore.setState({
      analysisSymbol: symbol, currency: displayCurrency, macroData,
      stocks: { investing: [holding], watching: [], sold: [] },
    });
    return renderToStaticMarkup(<AnalysisPanel/>).split('id="anchor-personal"')[1].replace(/<[^>]+>/g, ' ');
  }

  it('keeps a legacy won cost and dollar quote in their original units with missing FX', () => {
    const text = personalText();
    expect(text).toContain('$220.00');
    expect(text).toContain('100,000원');
    expect(text).toContain('환율 미확인');
    expect(text).not.toContain('-99.');
    expect(text).not.toContain('1,400');
    expect(text).not.toContain('금액으로 미리 계산하기');
  });

  it('uses observed FX for dollar market value against a recorded won cost', () => {
    const text = personalText({ rate: 1300 });
    expect(text).toContain('286,000원');
    expect(text).toContain('+86,000원');
    expect(text).toContain('43.00%');
    expect(text).toContain('43.0% / 목표 10%');
    expect(text).toContain('금액으로 미리 계산하기');
  });

  it('shows the original dollar gain when a won valuation is unavailable', () => {
    const text = personalText({ costCurrency: 'USD', avgCost: 100 });
    expect(text).toContain('+$20.00');
    expect(text).toContain('10.00%');
    expect(text).not.toContain('1,400');
    expect(text).toContain('금액으로 미리 계산하기');
  });

  it('keeps a Korean holding in won with missing FX even if dollars are requested', () => {
    const text = personalText({ symbol: '005930.KS', displayCurrency: 'USD', avgCost: 70_000, price: 80_000 });
    expect(text).toContain('+20,000원');
    expect(text).toContain('14.29%');
    expect(text).not.toContain('$');
  });

  it('separates FX-inclusive won profit from the goal on a dollar cost basis', () => {
    const text = personalText({ costCurrency: 'USD', avgCost: 100, rate: 1300, purchaseRate: 1200 });
    expect(text).toContain('240,000원');
    expect(text).toContain('+46,000원');
    expect(text).toContain('19.17%');
    expect(text).toContain('달러 매수가 대비');
    expect(text).toContain('10.0% / 목표 10%');
  });

  it('preserves cost and quantity without claiming a market valuation when quotes are missing', () => {
    const text = personalText({ price: 0 });
    expect(text).toContain('200,000원');
    expect(text).toContain('시세 미확인');
    expect(text).not.toContain('-100.00%');
  });

  it('shows the first holding and its notes by default, with a selector only for multiple holdings', () => {
    const stock: StockItem = { symbol: 'MSFT', avgCost: 99, shares: 2, targetReturn: 0, broker: 'toss',
      notes: [{ text: '첫 계좌 메모', date: '2026-11-30', emoji: '' }] };
    const second: StockItem = { ...stock, shares: 9, avgCost: 123, broker: 'kiwoom',
      notes: [{ text: '두 번째 계좌 메모', date: '2026-11-30', emoji: '' }] };
    const render = (investing: StockItem[]) => {
      usePortfolioStore.setState({ analysisSymbol: stock.symbol, stocks: { investing, watching: [], sold: [] } });
      return renderToStaticMarkup(<AnalysisPanel />).split('id="anchor-personal"')[1];
    };
    expect(render([stock])).not.toContain('보유 기록</span>');
    const html = render([stock, second]);
    expect(html).toContain('토스증권 (기본)');
    expect(html).toContain('키움증권');
    expect(html).toContain('$99.00');
    expect(html).toContain('첫 계좌 메모');
    expect(html).not.toContain('두 번째 계좌 메모');
  });

  it('keeps the selected holding and notes index together across unrelated store changes', () => {
    const base: StockItem = { symbol: 'MSFT', avgCost: 99, shares: 2, targetReturn: 0 };
    const other: StockItem = { ...base, symbol: 'AAPL' };
    const second: StockItem = { ...base, broker: 'kiwoom', shares: 9, avgCost: 123 };
    const stocks = { investing: [other, base, second], watching: [base], sold: [base] };
    const records = getDetailRecords(stocks, base.symbol);
    const picked = selectDetailRecord(records, records[1].key)!;
    expect(picked.stock).toBe(second);
    expect(stocks[picked.category][picked.index]).toBe(second);
    const reordered = { ...stocks, investing: [second, other, base] };
    const moved = selectDetailRecord(getDetailRecords(reordered, base.symbol), picked.key)!;
    expect(reordered[moved.category][moved.index]).toBe(second);
    expect(selectDetailRecord(getDetailRecords(stocks, other.symbol), '')?.stock).toBe(other);
    expect(records.map(record => record.category)).toEqual(['investing', 'investing', 'watching', 'sold']);
    const history = selectDetailRecord(records, records[3].key)!;
    expect(history.stock).toBe(stocks.sold[history.index]);
    expect(getDetailRecords({ ...stocks, investing: [base, base] }, base.symbol).map(item => item.label))
      .toEqual(['증권사 미지정 · 기록 1', '증권사 미지정 · 기록 2', '증권사 미지정 · 관심', '증권사 미지정 · 매도 완료']);
  });

  function settledPortfolio(stocks: PortfolioStocks) {
    const symbol = '005930.KS';
    usePortfolioStore.setState({ stocks, analysisSymbol: symbol, currency: 'KRW', macroData: {
      [symbol]: { c: 100_000, d: 0, dp: 0, pc: 100_000, h: 100_000, l: 100_000, o: 100_000, t: 1700000000 },
    } });
    const personal = renderToStaticMarkup(<AnalysisPanel/>).split('id="anchor-personal"')[1];
    const props = vi.mocked(BuySimulator).mock.lastCall![0];
    // Use the props passed by the actual detail page to render the calculator in its open state.
    renderState.openStandaloneCalculator = true;
    const result = renderToStaticMarkup(<BuySimulator {...props}/>).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    return { personal, result };
  }

  it('keeps completed-sale notes without reusing the sold shares or their cost for a new purchase', () => {
    const sale: StockItem = { symbol: '005930', avgCost: 90_000, shares: 7, targetReturn: 10,
      notes: [{ text: '매도 당시의 메모', date: '2026-11-30', emoji: '' }] };
    const { personal, result } = settledPortfolio({ investing: [], watching: [], sold: [sale] });
    expect(personal).toContain('매도 당시의 메모');
    expect(personal).not.toContain('보유 수량');
    expect(personal).not.toContain('평가 손익');
    expect(result).toContain('새 평균단가 100,000원 신규 매수');
    expect(result).toContain('포트폴리오 비중 100.0% 신규');
    expect(result).toContain('총 보유 10주');
  });

  it('uses all accounts for the company weight and the selected account for the new average cost', () => {
    const first: StockItem = { symbol: '005930', avgCost: 90_000, shares: 2, broker: 'toss', targetReturn: 0,
      notes: [{ text: '토스 보유 메모', date: '2026-11-30', emoji: '' }] };
    const second: StockItem = { ...first, symbol: '005930.KS', avgCost: 70_000, shares: 3, broker: 'kiwoom', notes: [] };
    const old: StockItem = { ...second, shares: 7, notes: [{ text: '예전 키움 매도', date: '2026-10-30', emoji: '' }] };
    const { personal, result } = settledPortfolio({ investing: [first, second], watching: [], sold: [old] });
    expect(personal).toContain('토스 보유 메모');
    expect(personal).toContain('키움증권 · 매도 완료');
    expect(personal).not.toContain('예전 키움 매도');
    expect(result).toContain('선택 계좌 새 평균단가 98,333원');
    expect(result).toContain('포트폴리오 비중 100.0% 100.0% → 100.0%');
    expect(result).toContain('전체 계좌 총 보유 15주');
  });
 it('allows company and concept reading while price requests are still pending',()=>{
  renderState.loading = true;
  usePortfolioStore.setState({analysisSymbol:'MSFT',macroData:{},stocks:{investing:[],watching:[],sold:[]}});
  const html=renderToStaticMarkup(<AnalysisPanel/>);
  expect(html).toContain('시세와 차트를 확인하고 있어요');
  expect(html).toContain('aria-controls="anchor-company"'); expect(html).toContain('id="anchor-company"');
  expect(html).toContain('data-company-overview'); expect(html).toContain('id="anchor-learning"');
  expect(html).not.toContain('아직 상장 초기라');
 });
 it.each(['MSFT','TSLL','NVDU','SPY','SOXL','005930.KS','247540.KQ'])('%s exposes the same price history controls from search and holdings',symbol=>{
  const render=(held:boolean)=>{
   usePortfolioStore.setState({analysisSymbol:symbol,macroData:{[symbol]:{c:100,d:1,dp:1,t:1700000000,o:99,h:101,l:98,pc:99}},stocks:{investing:held?[{symbol,name:symbol,avgCost:90,shares:1,targetReturn:0,demo:true}]:[],watching:[],sold:[]}});
   return renderToStaticMarkup(<AnalysisPanel/>);
  };
  for(const html of [render(false),render(true)]) {
   expect(html).toContain('id="anchor-chart"');expect(html).toContain('aria-label="차트 기간"');expect(html).toContain('가격 차트');
   if(['TSLL','NVDU'].includes(symbol)){expect(html).not.toContain('차트 해설과 기술 지표 펼쳐보기');expect(html).toContain('이 상품은 AI 분석을 제공하지 않아요');}
  }
 });
});
