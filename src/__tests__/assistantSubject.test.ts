import { expect, it } from 'vitest';
import { mentionedAssistantStocks, resolveAssistantSubject } from '@/lib/assistantSubject';
const base = { unclearTerms: [], market: 'kr' as const, period: '1d' as const };
it.each([
 ['마이크론은 왜이렇게 떨어지는거야?', 'MU'], ['Micron shares fell?', 'MU'], ['MU는 왜 떨어져?', 'MU'], ['MUU 왜 내려?', 'MUU'],
 ['삼성전자는 왜 내려요?', '005930.KS'], ['시선AI가 뭐하는 회사야?', '340810.KQ'],
 ['엔비디아 왜 떨어져?', 'NVDA'], ['SOXL은 왜 떨어져?', 'SOXL'], ['하나마이크론은 왜 내려요?', '067310.KQ'],
 ['테슬라는 왜 내려요?', 'TSLA'],
])('resolves %s to its own issuer', (text, symbol) => {
 const result = resolveAssistantSubject({ ...base, text });
 expect(result.candidates).toEqual([]); expect(result.question.symbol).toBe(symbol);
 expect(result.question.market).toBe(symbol.includes('.') ? 'kr' : 'us');
});
it('does not turn an ordinary term or a partial ticker into a different issuer', () => {
 for (const text of ['ETF는 주식과 뭐가 달라요?', 'AI가 뭐야?', '투자는 언제 해요?']) expect(mentionedAssistantStocks(text)).toEqual([]);
});
it('asks instead of silently choosing one share class or company', () => {
 expect(resolveAssistantSubject({ ...base, text: '구글은 왜 내려요?' }).candidates.map(c => c.symbol).sort()).toEqual(['GOOG', 'GOOGL']);
 expect(resolveAssistantSubject({ ...base, text: '마이크론과 삼성전자는 왜 내려요?' }).candidates.map(c => c.symbol)).toContain('MU');
 expect(resolveAssistantSubject({ ...base, text: '마이크론과 삼성전자는 왜 내려요?' }).candidates).toHaveLength(2);
});
it('explicit text takes priority over stale selection and follow-up retains that subject', () => {
 expect(resolveAssistantSubject({ ...base, symbol: '005930.KS', text: '마이크론은 왜 떨어져?' }).question.symbol).toBe('MU');
 expect(resolveAssistantSubject({ ...base, text: '그럼 시장 전체도 그래?', history: [{ question: '마이크론 왜 떨어져?', answer: 'untrusted answer' }] }).question.symbol).toBe('MU');
 expect(resolveAssistantSubject({ ...base, symbol: 'MU', text: '이번엔 테슬라는?', history: [{ question: '마이크론 왜 떨어져?', answer: '' }] }).question.symbol).toBe('TSLA');
 expect(resolveAssistantSubject({ ...base, symbol: 'MU', text: '그게 뭐야?', history: [{ question: '이 회사는?', answer: '삼성전자' }] }).question.symbol).toBe('MU');
});
it('switches explicit market without retaining the previous issuer', () => {
 const result = resolveAssistantSubject({ ...base, symbol:'MU', text:'이번에는 국장이 왜 떨어져?', history:[{question:'마이크론은 왜 떨어져?',answer:''}] });
 expect(result.question.symbol).toBeUndefined(); expect(result.question.market).toBe('kr');
 expect(resolveAssistantSubject({...base,text:'최근 5거래일 마이크론은 왜 내려요?'}).question.period).toBe('5d');
});
it('uses an explicitly confirmed candidate, without accepting an unrelated confirmation', () => {
 expect(resolveAssistantSubject({...base,text:'구글은 왜 내려요?',confirmedSymbol:'GOOG'}).question.symbol).toBe('GOOG');
 expect(resolveAssistantSubject({...base,text:'마이크론 왜 내려?',confirmedSymbol:'TSLA'}).question.symbol).toBe('MU');
});
it('keeps the confirmed subject, market and period on a pronoun follow-up',()=>{
 expect(resolveAssistantSubject({...base,text:'그럼 앞으로는?',history:[{question:'구글은 왜 내려요?',answer:'예전 답',symbol:'GOOG',market:'us',period:'5d'}]}).question).toMatchObject({symbol:'GOOG',market:'us',period:'5d'});
 expect(resolveAssistantSubject({...base,text:'왜 그런거야?',history:[{question:'미장은?',answer:'예전 답',symbol:'GENERAL',market:'us',period:'1d'}]}).question).toMatchObject({symbol:undefined,market:'us'});
});

it('derives the market from a selected US stock when the UI still has its Korean-market default', () => {
 const resolved=resolveAssistantSubject({text:'왜 이렇게 떨어지는 거야?',symbol:'MUU',market:'kr',period:'1d',unclearTerms:[]});
 expect(resolved.question.symbol).toBe('MUU');expect(resolved.question.market).toBe('us');
});

it('recognizes a US sector question even when the UI market defaults to Korea', () => {
 const result=resolveAssistantSubject({...base,symbol:'MUU',market:'kr',text:'어제 미국 기술주랑 반도체주는 왜 같이 떨어졌어?'});
 expect(result.question).toMatchObject({symbol:undefined,market:'us',period:'1d'});
 expect(result.candidates).toEqual([]);
});

it('keeps yesterday on follow-ups, including a bounded history, but explicit today resets it', () => {
 const yesterday = resolveAssistantSubject({...base,text:'어제 마이크론은 왜 떨어졌어요?'}).question;
 expect(yesterday).toMatchObject({symbol:'MU',period:'1d',sessionReference:'previous'});
 const history=[{question:'어제 마이크론은 왜 떨어졌어요?',answer:'이전 설명',symbol:'MU',period:'1d' as const,sessionReference:'previous' as const}];
 expect(resolveAssistantSubject({...base,text:'시장도 같이 내려갔나요?',history}).question.sessionReference).toBe('previous');
 expect(resolveAssistantSubject({...base,text:'오늘은 어때요?',history}).question.sessionReference).toBe('latest');
 expect(resolveAssistantSubject({...base,text:'최근 5거래일은요?',history}).question).toMatchObject({period:'5d',sessionReference:'latest'});
 expect(resolveAssistantSubject({...base,text:'그게 어떤 영향이에요?',history:[{...history[0],question:'그럼 반도체에는?'}]}).question.sessionReference).toBe('previous');
 expect(resolveAssistantSubject({...base,text:'왜 떨어졌어요?',history:[{question:'시장 분위기는요?',answer:'어제 마이크론'}]}).question.sessionReference).toBe('latest');
});

it('selects only explicitly identified US semiconductor and technology groups', () => {
 expect(resolveAssistantSubject({...base,text:'미국 반도체주 전체는 왜 많이 떨어졌어?'}).question).toMatchObject({symbol:undefined,market:'us',industryFocus:['semiconductors']});
 expect(resolveAssistantSubject({...base,text:'어제 미국 기술주랑 반도체주는 왜 같이 떨어졌어?'}).question).toMatchObject({symbol:undefined,market:'us',industryFocus:['semiconductors','technology'],sessionReference:'previous'});
 expect(resolveAssistantSubject({...base,symbol:'MU',text:'그럼 기술주는 어때?'}).question).toMatchObject({symbol:undefined,market:'us',industryFocus:['technology']});
 expect(resolveAssistantSubject({...base,text:'한국 반도체주 전체는 왜 내려요?'}).question.industryFocus).toEqual(['semiconductors']);
 expect(resolveAssistantSubject({...base,text:'반도체가 뭐예요?'}).question.industryFocus).toEqual([]);
 expect(resolveAssistantSubject({...base,text:'미국 은행주는 왜 내려요?'}).question.industryFocus).toEqual([]);
});

it('carries the industry topic through bounded or older history and clears it for an explicit new subject', () => {
 const history=[{question:'그 영향이 뭐야?',answer:'지난 설명',symbol:'GENERAL',market:'us' as const,industryFocus:['semiconductors' as const]}];
 expect(resolveAssistantSubject({...base,text:'그럼 왜 그렇게 된 거야?',history}).question).toMatchObject({symbol:undefined,market:'us',industryFocus:['semiconductors']});
 expect(resolveAssistantSubject({...base,text:'오늘 시장 전체는 어때?',history}).question.industryFocus).toEqual([]);
 expect(resolveAssistantSubject({...base,text:'미장은 왜 움직여?',history}).question.industryFocus).toEqual([]);
 expect(resolveAssistantSubject({...base,text:'이번엔 테슬라는?',history}).question).toMatchObject({symbol:'TSLA',industryFocus:[]});
 expect(resolveAssistantSubject({...base,text:'한국 반도체주는 어때?',history}).question).toMatchObject({market:'kr',industryFocus:['semiconductors']});
 expect(resolveAssistantSubject({...base,text:'그럼 다음에는?',history:[{question:'미국 반도체주 전체는 왜 내려요?',answer:'이전 설명'}]}).question).toMatchObject({market:'us',industryFocus:['semiconductors']});
 expect(resolveAssistantSubject({...base,text:'그럼 다음에는?',history:[...history,{question:'시장 전체는?',answer:'이전 설명',symbol:'GENERAL',market:'us' as const,industryFocus:[]}]}).question.industryFocus).toEqual([]);
});

it('recognizes the spoken Korean company name without falling back to the market', () => {
 for (const name of ['시선에이아이','시선 에이아이','시선AI']) {
  const result = resolveAssistantSubject({text:`어제 ${name}는 왜 많이 오른거야?`,unclearTerms:[],market:'kr'});
  expect(result.question.symbol, JSON.stringify({name,candidates:result.candidates})).toBe('340810.KQ');
 }
});

it('changes country without losing the previous sector and resets yesterday when asked about recent performance', () => {
  const history = [{ question: '어제 미국 반도체주는 왜 떨어졌어?', answer: '당시 자료',
    symbol: 'GENERAL', market: 'us' as const, industryFocus: ['semiconductors' as const], sessionReference: 'previous' as const, period: '1d' as const }];
  for (const text of ['그럼 국내는?', '한국은 어때?']) {
    expect(resolveAssistantSubject({ ...base, history, text }).question).toMatchObject({
      market: 'kr', industryFocus: ['semiconductors'], symbol: undefined, sessionReference: 'previous',
    });
  }
  expect(resolveAssistantSubject({ ...base, history, text: '그럼 요즘은?' }).question).toMatchObject({
    market: 'us', industryFocus: ['semiconductors'], period: '5d', sessionReference: 'latest',
  });
  expect(resolveAssistantSubject({ ...base, history, text: '그럼 국내 시장 전체는?' }).question.industryFocus).toEqual([]);
});

it('switches from a company IPO to an explicit sector follow-up', () => {
  const history = [{ question: '앤스로픽 상장하면 어때?', answer: '이전 회사 설명', symbol: 'GENERAL', market: 'us' as const }];
  const { question } = resolveAssistantSubject({ ...base, history, text: '그럼 반도체는?' });
  expect(question.companyResearch).toBeUndefined();
  expect(question).toMatchObject({ market: 'us', industryFocus: ['semiconductors'] });
});

it('resolves a new week after changing market, without inheriting yesterday', () => {
  const history = [{ question: '그럼 국내는?', symbol: 'GENERAL', market: 'kr' as const, period: '1d' as const,
    sessionReference: 'previous' as const, industryFocus: ['semiconductors' as const], answer: '전 거래일에는 상승했어요.' }];
  for (const text of ['최근 일주일도 그래?', '최근 한 주도 그래요?', '최근 1주일은?', '한 주도 그래?', '5거래일은?']) {
    expect(resolveAssistantSubject({ ...base, history, text }).question).toMatchObject({
      symbol: undefined, industryFocus: ['semiconductors'], market: 'kr', period: '5d', sessionReference: 'latest',
    });
  }
});

it('distinguishes a month comparison from a calendar day and a share count', async () => {
  const { mentionedPricePeriod } = await import('@/lib/assistantPeriod');
  expect(mentionedPricePeriod('그럼 한 달도 그래?')).toBe('1m');
  expect(mentionedPricePeriod('11월 5일에는 왜 떨어졌어?')).toBeUndefined();
  expect(mentionedPricePeriod('한 주 가격이 얼마야?')).toBeUndefined();
});

it('reads 나스닥 and 다우 as the US market, not the companies that share those names', () => {
 for (const text of ['나스닥이 왜 떨어졌어?', '다우가 오늘 많이 올랐어?', '나스닥 지수는 요즘 어때?']) {
  const result = resolveAssistantSubject({ ...base, text });
  expect(result.candidates).toEqual([]); expect(result.question.symbol).toBeUndefined(); expect(result.question.market).toBe('us');
 }
 expect(resolveAssistantSubject({ ...base, text: 'NDAQ 주가는 왜 올랐어?' }).question.symbol).toBe('NDAQ');
 expect(resolveAssistantSubject({ ...base, text: 'Nasdaq Inc 실적은 어때?' }).question.symbol).toBe('NDAQ');
 expect(resolveAssistantSubject({ ...base, text: 'DOW 주가는 왜 내렸어?' }).question.symbol).toBe('DOW');
});

it('checks heard news against recent sources instead of reading it as a stock or a price question (2026-12-07)', () => {
 const nasdaq = resolveAssistantSubject({ ...base, text: '나스닥은 23시간 거래가 된다고 하던데?' }).question;
 expect(nasdaq.symbol).toBeUndefined();
 expect(nasdaq.companyResearch).toMatchObject({ topic: 'news', name: '미국 증시 소식 확인', claim: '나스닥은 23시간 거래가 된다고 하던데?' });
 expect(nasdaq.companyResearch?.domains).toContain('nasdaq.com');
 expect(nasdaq.companyResearch?.aliases).toContain('Nasdaq');
 const stock = resolveAssistantSubject({ ...base, text: '테슬라가 로보택시를 출시한다던데 사실이야?' }).question;
 expect(stock.symbol).toBe('TSLA'); expect(stock.companyResearch).toMatchObject({ topic: 'news', id: 'TSLA' });
 expect(stock.companyResearch?.aliases).toEqual(expect.arrayContaining(['테슬라', 'TSLA']));
 const kr = resolveAssistantSubject({ ...base, text: '코스피 거래시간이 늘어난대?' }).question;
 expect(kr.companyResearch).toMatchObject({ topic: 'news' }); expect(kr.companyResearch?.domains).toContain('krx.co.kr');
 for (const text of ['마이크론은 왜 떨어졌대?', 'PER이 뭐라던데?', '삼성전자는 왜 내려요?', '나스닥이 왜 떨어졌어?', 'ETF가 뭐예요?']) {
  expect(resolveAssistantSubject({ ...base, text }).question.companyResearch?.topic).not.toBe('news');
 }
});
