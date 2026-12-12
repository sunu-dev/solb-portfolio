import { STOCK_KR } from '@/config/constants';
import { EXTRA_ALIASES, normalizeSearchText, searchQueryVariants, tokenizeSearchText } from '@/config/stockSearchAliases';
import { detectLeverageProfile } from '@/utils/leverageGuard';
import type { CatalogStock } from './stockMasterParser';

const CHOSEONG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
function initials(text: string) {
  return [...text].map(char => {
    const offset = char.charCodeAt(0) - 0xac00;
    return offset >= 0 && offset <= 11171 ? CHOSEONG[Math.floor(offset / 588)] : char;
  }).join('');
}

interface IndexedName {
  text: string;
  /** Offsets where a word starts inside `text` (always includes 0). */
  starts: number[];
}

interface IndexedStock {
  item: CatalogStock;
  symbol: string;
  code: string;
  names: IndexedName[];
  initials: string[];
  /** Leveraged or inverse product — listed after plain products of the same match quality. */
  leveraged: boolean;
}

const US_CLASS_SHARE_DOT = /^([A-Z]{1,5})\.([A-Z])$/;

/** Normalize once per catalog, not once per keystroke. Official names remain searchable alongside aliases. */
export function createStockSearchIndex(stocks: CatalogStock[]) {
  const merged = new Map(stocks.map(stock => [stock.symbol, stock]));
  if (!stocks.length) for (const [symbol, description] of Object.entries(STOCK_KR)) {
    merged.set(symbol, { symbol, description });
  }
  return [...merged.values()].map((item): IndexedStock => {
    // Korean listings keep their official name even when it is Latin (NAVER, SK); only English-only
    // foreign listings borrow a Korean alias for display.
    const koreanAlias = /\.K[SQ]$/.test(item.symbol) ? undefined
      : EXTRA_ALIASES[item.symbol]?.find(name => /[가-힣]/.test(name));
    const displayItem = !/[가-힣]/.test(item.description) && koreanAlias
      ? { ...item, description: koreanAlias, englishName: item.englishName || item.description }
      : item;
    const seen = new Set<string>();
    const names = [
      item.description, item.englishName || '', STOCK_KR[item.symbol] || '',
      ...(EXTRA_ALIASES[item.symbol] || []),
    ].map(tokenizeSearchText).filter(name => name.text && !seen.has(name.text) && seen.add(name.text));
    return { item: displayItem, symbol: normalizeSearchText(item.symbol),
      code: normalizeSearchText(item.symbol.replace(/\.K[SQ]$/, '')),
      names, initials: names.map(name => initials(name.text)),
      leveraged: detectLeverageProfile(item.symbol, `${item.description} ${item.englishName || ''}`).isLeverage };
  });
}

export function findListedStock(index: IndexedStock[], input: string): CatalogStock | undefined {
  const symbol = input.trim().toUpperCase();
  const exact = index.find(row => row.item.symbol === symbol);
  if (exact) return exact.item;
  // Saved holdings and Finnhub write class shares as BRK.B; the catalog uses Yahoo's BRK-B.
  if (US_CLASS_SHARE_DOT.test(symbol)) {
    const dashed = symbol.replace(US_CLASS_SHARE_DOT, '$1-$2');
    return index.find(row => row.item.symbol === dashed)?.item;
  }
  if (!/^[A-Z0-9]{6}$/.test(symbol) || !/\d/.test(symbol)) return;
  const domestic = index.filter(row => row.item.symbol === symbol + '.KS' || row.item.symbol === symbol + '.KQ');
  return domestic.length === 1 ? domestic[0].item : undefined;
}

/** True when `query` lies inside one word of `name` without crossing into the next word. */
function insideOneWord(name: IndexedName, query: string) {
  return name.starts.some((start, i) => {
    const end = name.starts[i + 1] ?? name.text.length;
    return end - start > query.length && name.text.slice(start, end).includes(query);
  });
}

/**
 * Match ranks (lower is better):
 * 0 exact symbol, code or name · 1 name starts with the query · 2 symbol starts with the query ·
 * 3 a later word starts with the query (SPDR "S&P 500", SK "하이닉스") ·
 * 4 Korean query inside one compound word (미국"나스닥"100) · 5 Korean initials.
 * A match never spans two words: "기아" does not match "코기 아마존", "TSMC" not "SHORT SMCI".
 */
function matchRank(entry: IndexedStock, query: string, useInitials: boolean, namesOnly: boolean): [number, number] | null {
  if (!namesOnly && (entry.symbol === query || entry.code === query)) return [0, 0];
  if (entry.names.some(name => name.text === query)) return [0, 1];
  if (entry.names.some(name => name.text.startsWith(query))) return [1, 0];
  if (!namesOnly && entry.symbol.startsWith(query)) return [2, 0];
  if (entry.names.some(name => name.starts.some(start => start > 0 && name.text.startsWith(query, start)))) return [3, 0];
  if (query.length >= 2 && /[가-힣]/.test(query) && entry.names.some(name => insideOneWord(name, query))) return [4, 0];
  if (useInitials && entry.initials.some(name => name.startsWith(query))) return [5, 0];
  return null;
}

export function searchStockIndex(index: ReturnType<typeof createStockSearchIndex>, input: string, limit = 20): CatalogStock[] {
  const queries = searchQueryVariants(input);
  if (!queries.length) return [];
  const useInitials = /^[ㄱ-ㅎ]{2,}$/.test(queries[0]);
  const matches: { item: CatalogStock; rank: number; exact: number; leveraged: boolean }[] = [];
  for (const entry of index) {
    let best: [number, number] | null = null;
    for (const [i, query] of queries.entries()) {
      // A Korean reading ("에스케이" → "sk") describes a name, so it is not compared with tickers.
      const rank = matchRank(entry, query, useInitials, i > 0);
      if (rank && (!best || rank[0] < best[0] || (rank[0] === best[0] && rank[1] < best[1]))) best = rank;
    }
    if (best) matches.push({ item: entry.item, rank: best[0], exact: best[1], leveraged: entry.leveraged });
  }
  return matches.sort((a, b) => a.rank - b.rank
    || Number(a.leveraged) - Number(b.leveraged)
    || a.exact - b.exact
    || a.item.description.length - b.item.description.length
    || a.item.symbol.localeCompare(b.item.symbol))
    .slice(0, limit).map(match => match.item);
}
