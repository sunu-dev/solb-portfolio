import { describe, expect, it } from 'vitest';
import snapshot from '../../public/stock-catalog.json';
import { createStockSearchIndex, findListedStock, searchStockIndex } from '@/lib/stockSearchIndex';
const index = createStockSearchIndex(snapshot.stocks);
const symbols = (query: string) => searchStockIndex(index, query).map(item => item.symbol);

describe('전체 종목 한글 검색', () => {
  it('신규 상품의 검증된 유형을 보존하고 거래소가 다르거나 불명확한 코드는 연결하지 않는다', () => {
    const listing = { symbol: '0241D0.KS', description: '신규 상품', isEtp: true };
    const rows = createStockSearchIndex([listing]);
    expect(findListedStock(rows, '0241D0.KS')).toEqual(listing);
    expect(findListedStock(rows, '0241D0')).toEqual(listing);
    expect(findListedStock(rows, '0241D0.KQ')).toBeUndefined();
    expect(findListedStock(createStockSearchIndex([listing, { ...listing, symbol: '0241D0.KQ' }]), '0241D0')).toBeUndefined();
  });
  it.each(['스테이블코인 디벨롭먼트', '스테이블코인 디벨로프먼트', 'Stablecoin Development', 'SDEV', 'ㅅㅌㅇㅂㅋㅇㄷㅂㄹㅁㅌ'])('%s로 영문명만 있는 SDEV를 찾는다', query => {
    const [found] = searchStockIndex(index, query);
    expect(found.symbol).toBe('SDEV');
    expect(found.description).toBe('스테이블코인 디벨롭먼트');
    expect(found.englishName).toBe('STABLECOIN DEVELOPMENT CORPORATION');
  });
  it.each(['SFA 반도체', 'sfa반도체', '에스에프에이반도체', '036540', 'ＳＦＡ 반도체'])('%s', query => {
    expect(symbols(query)[0]).toBe('036540.KQ');
  });
  it.each(['알파벳', '구글', 'Alphabet'])('%s는 두 클래스를 모두 반환한다', query => {
    expect(symbols(query).slice(0, 2)).toEqual(expect.arrayContaining(['GOOG', 'GOOGL']));
  });
  it('부분 이름, 초성, 분해된 한글을 찾는다', () => {
    expect(symbols('블룸 에너지')[0]).toBe('BE');
    expect(symbols('ㅅㅅㅈㅈ')).toContain('005930.KS');
    expect(symbols('삼성전자'.normalize('NFD'))[0]).toBe('005930.KS');
    expect(symbols('알파벳 C')[0]).toBe('GOOG');
  });
  it('기존 수동 목록 밖의 국내·미국 한글명을 찾는다', () => {
    expect(symbols('하나마이크론')[0]).toBe('067310.KQ');
    expect(symbols('네패스')[0]).toBe('033640.KQ');
    const stock = snapshot.stocks.find(item => item.symbol === 'DUOL')!;
    expect(symbols(stock.description)[0]).toBe('DUOL');
  });
  it('정확한 ETF 코드와 이름은 다른 종목보다 우선한다', () => {
    expect(symbols('069500')[0]).toBe('069500.KS');
    expect(symbols('KODEX 200')[0]).toBe('069500.KS');
  });
  it('클래스 주식을 BRK.B·BRK-B·한글 이름으로 찾고 저장된 점 표기도 연결한다', () => {
    // The checked-in snapshot predates the slash-class parser; the live master now yields these rows.
    const classIndex = createStockSearchIndex([...snapshot.stocks,
      { symbol: 'BRK-A', description: '버크셔 해서웨이 A', englishName: 'BERKSHIRE HATHAWAY INC' },
      { symbol: 'BRK-B', description: '버크셔 해서웨이 B', englishName: 'BERKSHIRE HATHAWAY INC' },
      { symbol: 'BF-B', description: '브라운 포맨 B', englishName: 'BROWN-FORMAN CORP' }]);
    const found = (query: string) => searchStockIndex(classIndex, query).map(item => item.symbol);
    expect(found('BRK.B')[0]).toBe('BRK-B');
    expect(found('brk-b')[0]).toBe('BRK-B');
    expect(found('버크셔').slice(0, 2)).toEqual(['BRK-A', 'BRK-B']);
    expect(found('버크셔 해서웨이 B')[0]).toBe('BRK-B');
    expect(found('BF.B')[0]).toBe('BF-B');
    expect(findListedStock(classIndex, 'BRK.B')?.symbol).toBe('BRK-B');
    expect(findListedStock(classIndex, 'brk.b')?.symbol).toBe('BRK-B');
  });
  it('자주 쓰는 한글 이름·읽기·오타로 찾는다 (2026-12-12 검토)', () => {
    expect(symbols('네이버')[0]).toBe('035420.KS');
    expect(searchStockIndex(index, '네이버')[0].description).toBe('NAVER');
    const sk = symbols('에스케이');
    expect(sk[0]).toBe('034730.KS');
    expect(sk).toEqual(expect.arrayContaining(['000660.KS', '017670.KS']));
    expect(symbols('에스케이하이닉스')[0]).toBe('000660.KS');
    const kodex = searchStockIndex(index, '코덱스');
    expect(kodex.length).toBeGreaterThan(5);
    expect(kodex.every(item => item.description.startsWith('KODEX'))).toBe(true);
    expect(symbols('코덱스 레버리지')[0]).toBe('122630.KS');
    expect(symbols('타이거 미국나스닥100')[0]).toBe('133690.KS');
    expect(symbols('에스앤피')).toEqual(expect.arrayContaining(['SPY', 'VOO']));
    expect(symbols('에스앤피500').slice(0, 3)).toContain('SPY');
    expect(symbols('엔비댜')[0]).toBe('NVDA');
    expect(symbols('솔브레인')[0]).toBe('357780.KQ');
  });
  it('검색어가 두 단어에 걸쳐 맞지 않는다', () => {
    expect(symbols('기아')[0]).toBe('000270.KS');
    expect(searchStockIndex(index, '기아').some(item => /코기 아마존/.test(item.description))).toBe(false);
    expect(symbols('TSMC')[0]).toBe('TSM');
    expect(searchStockIndex(index, 'TSMC').some(item => /SHORT SMCI/i.test(`${item.description} ${item.englishName}`))).toBe(false);
  });
  it('단어 시작과 한글 합성어 안쪽은 계속 찾는다', () => {
    expect(symbols('하이닉스')[0]).toBe('000660.KS');
    expect(symbols('S&P500')).toEqual(expect.arrayContaining(['SPY', '360200.KS']));
    expect(symbols('나스닥')).toContain('133690.KS'); // TIGER 미국나스닥100
  });
  it('같은 순위에서는 레버리지·인버스 상품을 일반 상품 뒤에 둔다', () => {
    const sk = symbols('SK');
    expect(sk[0]).toBe('034730.KS');
    expect(sk.indexOf('SK')).toBeGreaterThan(0);
    const nasdaq = symbols('나스닥');
    expect(nasdaq.indexOf('QQQ')).toBeGreaterThanOrEqual(0);
    expect(nasdaq.indexOf('QQQ')).toBeLessThan(nasdaq.indexOf('TQQQ'));
  });
  it('유효한 전체 목록에 없는 과거 수동 종목을 재삽입하지 않는다', () => {
    expect(searchStockIndex(createStockSearchIndex([{ symbol: 'ZZZ', description: '테스트' }]), '삼성')).toEqual([]);
    expect(symbols('   ')).toEqual([]);
  });
});
