import { STOCK_KR } from '@/config/constants';
import { createNoteDate } from '@/utils/noteId';
import { getStockIdentityKey } from '@/utils/stockCurrency';
import { usePortfolioStore } from '@/store/portfolioStore';
import { sliceAccount, type Piece } from './cake';
import type { writtenReasons } from './store';

/** 계좌에 담긴 금액(원)으로 썬 떡. 여러 증권사에 나눠 담은 같은 종목은 한 조각으로 모은다. */
export function accountPieces(holdings: readonly { symbol: string; name?: string; value: number }[]): Piece[] {
  const merged = new Map<string, { symbol: string; name: string; value: number }>();
  for (const { symbol, name, value } of holdings) {
    const key = getStockIdentityKey(symbol), same = merged.get(key);
    if (same) same.value += value; else merged.set(key, { symbol, name: STOCK_KR[symbol] || name || symbol, value });
  }
  return sliceAccount([...merged.values()]);
}

type Written = ReturnType<typeof writtenReasons>;
export type NotePlace = 'investing' | 'watching' | 'new';
type Stocks = ReturnType<typeof usePortfolioStore.getState>['stocks'];

/** 적은 이유가 들어갈 자리. 보유 종목이 먼저이고, 계좌에 없는 종목은 관심 종목에 새로 담는다. */
export function notePlace(stocks: Stocks, symbol: string): { place: NotePlace; index: number } {
  const key = getStockIdentityKey(symbol), find = (rows: Stocks['investing']) => rows.findIndex(row => !row.demo && getStockIdentityKey(row.symbol) === key);
  const holding = find(stocks.investing), watching = find(stocks.watching);
  return holding >= 0 ? { place: 'investing', index: holding } : watching >= 0 ? { place: 'watching', index: watching } : { place: 'new', index: -1 };
}

const ACCOUNT_STOCK_LIMIT = 50;
export interface KeptReasons { /** 메모에 넣은 종목 */ kept: string[]; /** 그 가운데 보유 종목이 있는가 */ holding: boolean; /** 종목 수 한도 때문에 넣지 못한 종목 */ overLimit: string[] }

/** 산 이유를 종목 메모로 넣는다. 같은 글이 이미 있으면 다시 넣지 않는다. 계좌를 바꿀 수 있는 상태인지는 부르는 쪽에서 본다. */
export function keepReasons(reasons: Written): KeptReasons {
  const result: KeptReasons = { kept: [], holding: false, overLimit: [] };
  for (const { symbol, name, text } of reasons) {
    const { stocks, updateStock, addStock } = usePortfolioStore.getState(), { place, index } = notePlace(stocks, symbol);
    const note = { text, emoji: '', date: createNoteDate() };
    if (place === 'new') {
      if (stocks.investing.length + stocks.watching.length + stocks.sold.length >= ACCOUNT_STOCK_LIMIT) { result.overLimit.push(name); continue; }
      addStock('watching', { symbol, name, avgCost: 0, shares: 0, targetReturn: 0, buyBelow: 0, notes: [note] });
    } else {
      const notes = stocks[place][index].notes ?? [];
      if (!notes.some(old => old.text.trim() === text)) updateStock(place, index, { notes: [...notes, note] });
      if (place === 'investing') result.holding = true;
    }
    result.kept.push(name);
  }
  return result;
}
