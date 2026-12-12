import { describe, expect, it } from 'vitest';
import { parseStockMaster } from '@/lib/stockMasterParser';

describe('공식 종목 마스터 파싱', () => {
  it('국내 6자리 코드를 보존하고 ELW는 제외한다', () => {
    const line = (code: string, group: string) => code.padEnd(9) + 'KR1234567890' + 'Sample'.padEnd(40) + group;
    const input = [line('036540', 'ST'), line('0193W0', 'EF'), line('123456', 'EN'), line('999999', 'EW')].join('\r\n');
    expect(parseStockMaster(new TextEncoder().encode(input), 'KQ').map(s => [s.symbol, s.isEtp])).toEqual([
      ['036540.KQ', undefined], ['0193W0.KQ', true], ['123456.KQ', true],
    ]);
  });
  it('미국 주식/ETP만 읽고 클래스 심볼을 변환한다', () => {
    const row = (symbol: string, type: string, currency: string) => ['US', '22', 'NAS', 'NASDAQ', symbol, 'REAL', 'Name', 'English', type, currency].join('\t');
    const input = [row('BRK.B', '2', 'USD'), row('QQQ', '3', 'USD'), row('XYZW', '4', 'USD'), row('OTHER', '2', 'JPY')].join('\n');
    expect(parseStockMaster(new TextEncoder().encode(input), 'US').map(s => [s.symbol, s.isEtp])).toEqual([
      ['BRK-B', undefined], ['QQQ', true],
    ]);
  });
  it('KIS 마스터의 슬래시 클래스 주식(BRK/B)은 받고 우선주·유닛·채권은 거른다', () => {
    // The master is EUC-KR; Korean names are given as EUC-KR hex so the decoder sees real bytes.
    const hex = (value: string) => Uint8Array.from(value.match(/../g)!.map(byte => parseInt(byte, 16)));
    const ascii = (value: string) => new TextEncoder().encode(value);
    const row = (symbol: string, korean: Uint8Array, english: string) => [
      ascii(['US', '21', 'NYS', 'NYSE', symbol, 'REAL', ''].join('\t')), korean,
      ascii(['', english, '2', 'USD'].join('\t') + '\n'),
    ];
    const parts = [
      ...row('BRK/B', hex('b9f6c5a9bcc520c7d8bcadbffec0cc2042'), 'BERKSHIRE HATHAWAY INC'), // 버크셔 해서웨이 B
      ...row('BRK/A', ascii('BERKSHIRE A'), 'BERKSHIRE HATHAWAY INC'),
      ...row('BF/B', ascii('BROWN FORMAN B'), 'BROWN-FORMAN CORP'),
      ...row('ABR/D', hex('bec6b9f620b8aebef3c6bc20c6aeb7afbdbac6ae20bfecbcb1c1d62044'), 'ARBOR REALTY TRUST INC'), // 아버 리얼티 트러스트 우선주 D
      ...row('ACP/A', ascii('ABERDEEN INCOME CREDIT STRATEGIES FUND PREFERRED A'), 'ABRDN 5.250% CUM PERPETUAL PFD'),
      ...row('AAC/UN', ascii('ARES ACQUISITION III UNIT'), 'ARES ACQUISITION CORPORATION III UNIT 1 ORD SHS CL A & 1'),
      ...row('NEE/U', ascii('NEXTERA ENERGY CAPITAL 6.5% BDS'), 'NEXTERA ENERGY CAPITAL HLDGS INC 6.5% BDS 01/06/85 USD25'),
      ...row('WHR/A', ascii('WHIRLPOOL CORP DEP REPSTG'), 'WHIRLPOOL CORP DEP REPSTG 1/20TH INT MAN CONV SER A'),
    ];
    const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    parts.reduce((offset, part) => { bytes.set(part, offset); return offset + part.length; }, 0);
    const stocks = parseStockMaster(bytes, 'US');
    expect(stocks.map(s => s.symbol)).toEqual(['BRK-B', 'BRK-A', 'BF-B']);
    expect(stocks[0].description).toBe('버크셔 해서웨이 B');
  });
});
