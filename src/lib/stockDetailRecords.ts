import { BROKER_LABELS, type StockItem } from '@/config/constants';

type Category = 'investing' | 'watching' | 'sold';
type DetailRecord = { stock: StockItem; category: Category; index: number; key: string; label: string };

export function getDetailRecords(stocks: Record<Category, StockItem[]>, symbol: string | null): DetailRecord[] {
  if (!symbol) return [];
  for (const category of ['investing', 'watching', 'sold'] as const) {
    const records: DetailRecord[] = [];
    const counts = new Map<string, number>();
    for (const [index, stock] of (stocks[category] || []).entries()) {
      if (stock.symbol !== symbol) continue;
      const broker = stock.broker || 'unspecified';
      const count = (counts.get(broker) || 0) + 1;
      counts.set(broker, count);
      const brokerName = stock.broker ? BROKER_LABELS[stock.broker] || stock.broker : '증권사 미지정';
      records.push({ stock, category, index, key: category + ':' + broker + ':' + count, label: brokerName });
      if (category !== 'investing') break;
    }
    if (records.length) return records.map((record, ordinal) => {
      const duplicate = (counts.get(record.stock.broker || 'unspecified') || 0) > 1;
      return duplicate ? { ...record, label: record.label + ' · 기록 ' + (ordinal + 1) } : record;
    });
  }
  return [];
}

export function selectDetailRecord(records: DetailRecord[], key: string): DetailRecord | undefined {
  return records.find(record => record.key === key) ?? records[0];
}
