import { BROKER_LABELS, type StockItem } from '@/config/constants';
import { getStockIdentityKey } from '@/utils/stockCurrency';

type Category = 'investing' | 'watching' | 'sold';
export type DetailRecord = { stock: StockItem; category: Category; index: number; key: string; label: string };
/** 같은 종목을 여러 계좌에 보유할 때 상세가 먼저 보여주는 '전체 계좌 합계' 선택지. */
export const TOTAL_RECORD_KEY = 'total';
/** 목록에서 누른 계좌 행 — 상세가 그 계좌를 먼저 선택한다. */
export type DetailRecordRequest = { symbol: string; category: Category; index: number };

export function getDetailRecords(stocks: Record<Category, StockItem[]>, symbol: string | null): DetailRecord[] {
  if (!symbol) return [];
  const identity = getStockIdentityKey(symbol);
  const records: DetailRecord[] = [];
  for (const category of ['investing', 'watching', 'sold'] as const) {
    const group: DetailRecord[] = [];
    const counts = new Map<string, number>();
    for (const [index, stock] of (stocks[category] || []).entries()) {
      if (getStockIdentityKey(stock.symbol) !== identity) continue;
      // 비로그인 관심 종목은 내 기록(메모·보유)이 아니다 — 상세는 등록 전 종목처럼 보여준다.
      if (stock.guestWatch) continue;
      const broker = stock.broker || 'unspecified';
      const count = (counts.get(broker) || 0) + 1;
      counts.set(broker, count);
      const brokerName = stock.broker ? BROKER_LABELS[stock.broker] || stock.broker : '증권사 미지정';
      const label = category === 'investing' ? brokerName : brokerName + (category === 'sold' ? ' · 매도 완료' : ' · 관심');
      group.push({ stock, category, index, key: category + ':' + broker + ':' + count, label });
    }
    // 같은 증권사에 기록이 여러 개일 때만 그 증권사 안에서 1, 2…로 번호를 붙인다.
    records.push(...group.map(record => {
      const broker = record.stock.broker || 'unspecified';
      const duplicate = (counts.get(broker) || 0) > 1;
      return duplicate ? { ...record, label: record.label + ' · 기록 ' + record.key.split(':').at(-1) } : record;
    }));
  }
  return records;
}

export function selectDetailRecord(records: DetailRecord[], key: string): DetailRecord | undefined {
  return records.find(record => record.key === key) ?? records[0];
}

/** 현재 보유 기록이 둘 이상이면 상세는 홈과 같은 '전체 계좌 합계'를 먼저 보여준다. */
export function hasDetailTotal(records: DetailRecord[]): boolean {
  return records.filter(record => record.category === 'investing').length > 1;
}

/** 목록에서 누른 계좌 행에 해당하는 기록의 key. 없거나 다른 종목이면 ''. */
export function requestedDetailRecordKey(records: DetailRecord[], request?: DetailRecordRequest | null): string {
  if (!request) return '';
  const identity = getStockIdentityKey(request.symbol);
  return records.find(record => record.category === request.category && record.index === request.index
    && getStockIdentityKey(record.stock.symbol) === identity)?.key ?? '';
}

/** 목록에서 누른 행이 있으면 그 기록, 없으면 합계(여러 계좌) 또는 첫 기록을 고른다. */
export function defaultDetailRecordKey(records: DetailRecord[], request?: DetailRecordRequest | null): string {
  const requested = requestedDetailRecordKey(records, request);
  if (requested) return requested;
  if (hasDetailTotal(records)) return TOTAL_RECORD_KEY;
  return records[0]?.key ?? '';
}

/** 저장된 선택이 아직 유효하면 그대로, 아니면 기본 선택으로 돌아간다. */
export function resolveDetailRecordKey(records: DetailRecord[], key: string): string {
  if (key === TOTAL_RECORD_KEY ? hasDetailTotal(records) : records.some(record => record.key === key)) return key;
  return defaultDetailRecordKey(records);
}
