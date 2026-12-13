// ==========================================
// HOOKS -- Custom hooks wrapping api.js logic
// ==========================================

'use client';

import { useShallow } from 'zustand/react/shallow';

import { useEffect, useRef, useCallback, useState } from 'react';
import { usePortfolioStore, delay } from '@/store/portfolioStore';
import { withoutGuestWatch } from '@/lib/guestWatchlist';
import type { QuoteData, CandleRaw } from '@/config/constants';
import { PERIODS, MACRO_IND, NEWS_QUERIES } from '@/config/constants';
import { macroEntryFromQuote } from '@/utils/macroQuote';
import { checkAllAlerts } from '@/utils/alertsEngine';
import { readDailyCandles } from '@/lib/dailyCandles';
import { newsClient, type NewsFetchResult } from '@/lib/newsFeed';
import { loadQuoteBatch } from '@/lib/quoteClient';
import { quoteCacheMaxAge } from '@/lib/quoteCacheAge';
export type { NewsFetchResult } from '@/lib/newsFeed';


// --- Fetch candle data (서버 라우트 경유) ---
// 과거에는 Finnhub `/stock/candle`을 브라우저에서 직접 호출해 클라이언트에 API 키가 필요했다.
// 해당 엔드포인트는 유료 티어 전용이라 무료 키로는 항상 실패했고, 실제로 값을 주는 것은
// 아래 `/api/candle`(서버에서 Yahoo 조회)뿐이었다. 키 노출 경로를 없애면서 함께 정리.
async function fetchCandleDataRaw(symbol: string): Promise<CandleRaw | null> {
  return (await readDailyCandles(symbol)).data;
}

// --- Fetch Korean news ---
// Share the same in-flight request and cache with the news screen.
export async function fetchKoreanNews(query: string, locale?: string, maxHours?: number): Promise<NewsFetchResult> {
  return (await newsClient.load({ q: query, locale, maxHours })).result;
}

// --- Search stocks (server-side API route) ---
export interface StockSearchResult {
  symbol: string;
  description: string;
  isNewListing?: boolean;
  listedAt?: string | null;
  /** 서버 권위 단일종목 레버리지 플래그 (api/search) — 클라이언트는 로컬 재계산과 OR 합집합 */
  isLeverage?: boolean;
  /** 공식 종목 마스터의 상장상품 구분 (검색 칩 'ETF') */
  isEtp?: boolean;
}
export async function searchStocks(query: string, signal?: AbortSignal): Promise<StockSearchResult[]> {
  const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('검색 응답 오류');
  const data = await response.json();
  return data.result || [];
}

// --- Fetch event data ---

// --- Main hook: useStockData ---
export function useStockData() {
  const {
    getAllSymbols, updateMacroEntry,
    updateCandleCache, updateRawCandles, setLastUpdate, setQuotesSettledAt,
    setAlerts, setNetworkError,
  } = usePortfolioStore(useShallow(state => ({
    getAllSymbols: state.getAllSymbols,
    updateMacroEntry: state.updateMacroEntry,
    updateCandleCache: state.updateCandleCache,
    updateRawCandles: state.updateRawCandles,
    setLastUpdate: state.setLastUpdate,
    setQuotesSettledAt: state.setQuotesSettledAt,
    setAlerts: state.setAlerts,
    setNetworkError: state.setNetworkError,
  })));

  const fetchAllQuotes = useCallback(async () => {
    // 시세는 전부 서버 라우트(/api/quotes·/api/kr-quote)를 거친다 — 클라이언트 API 키 불필요.
    const syms = getAllSymbols();

    // Stale-While-Revalidate: show cached prices instantly (even if stale)
    const QUOTE_CACHE_KEY = 'solb_quote_cache';
    const cacheMaxAge = quoteCacheMaxAge();
    try {
      const cached = localStorage.getItem(QUOTE_CACHE_KEY);
      if (cached) {
        const { data, ts } = JSON.parse(cached);
        if (Date.now() - ts < cacheMaxAge) {
          for (const [sym, quote] of Object.entries(data)) {
            if (quote && (quote as QuoteData).c) updateMacroEntry(sym, quote as QuoteData);
          }
        }
      }
    } catch { /* ignore */ }

    // Also restore macro cache
    try {
      const macroCached = localStorage.getItem('solb_macro_cache');
      if (macroCached) {
        const { data, ts } = JSON.parse(macroCached);
        if (Date.now() - ts < cacheMaxAge) {
          for (const [key, val] of Object.entries(data)) {
            if (val) updateMacroEntry(key, val as QuoteData);
          }
        }
      }
    } catch { /* ignore */ }

    // Prices and market indices arrive independently; one slow index cannot hold all stocks.
    const freshData: Record<string, QuoteData> = {};

    // Include macro symbols in batch
    const macroSymbols = MACRO_IND.filter(i => i.symbol).map(i => i.symbol!);
    const allSyms = [...new Set([...syms, ...macroSymbols])];

    const receivedSymbols = new Set<string>();
    let fxOk = false;
    const stockSymbols = [...new Set(syms.filter(symbol => !macroSymbols.includes(symbol)))];
    const batches: { symbols: string[]; macro: boolean }[] = [];
    for (let start = 0; start < stockSymbols.length; start += 50) {
      batches.push({ symbols: stockSymbols.slice(start, start + 50), macro: start === 0 });
    }
    batches.push({ symbols: macroSymbols, macro: stockSymbols.length === 0 });
    await Promise.all(batches.map(async batch => {
      try {
        const json = await loadQuoteBatch(batch.symbols, batch.macro);
        const quotes = json?.quotes;
        const usdKrw = json?.usdKrw;

        // Check we actually got data
        if (quotes && Object.keys(quotes).some(k => quotes[k]?.c)) {
          for (const [sym, d] of Object.entries(quotes)) {
            if (d && Number.isFinite((d as QuoteData).c) && (d as QuoteData).c > 0) {
              receivedSymbols.add(sym);
              const macroInd = MACRO_IND.find(i => i.symbol === sym);
              if (macroInd) {
                const q = d as QuoteData;
                const entry = macroEntryFromQuote(q);
                if (entry) updateMacroEntry(macroInd.label, entry);
              }
              if (syms.includes(sym)) {
                updateMacroEntry(sym, d as QuoteData);
                freshData[sym] = d as QuoteData;
              }
            }
          }
        }

        const fx = macroEntryFromQuote(usdKrw);
        if (fx) {
          updateMacroEntry('USD/KRW', fx);
          fxOk = true;
        }
      } catch { /* Preserve successful batches; missing data is reported below. */ }
    }));

    // 배치 실패 시의 개별 Finnhub 직접 호출 폴백은 제거했다.
    // /api/quotes가 서버에서 이미 Finnhub(미국)·Yahoo(한국·지수) 폴백을 수행하므로
    // 클라이언트가 키를 들고 같은 일을 반복할 이유가 없었다(키 노출 경로였다).

    // 주식 배치 성공 여부와 무관하게 환율이 빠졌으면 Yahoo 전용 경로로 보완한다.
    // 과거에는 미국/한국 주가만 성공해도 batchOk=true가 되어 환율 fallback이 영구 스킵됐다.
    if (!fxOk) {
      try {
        const r = await fetch('/api/kr-quote?symbol=USDKRW=X', {signal:AbortSignal.timeout(10000)});
        const d = await r.json();
        const fx = macroEntryFromQuote(d);
        if (fx) {
          updateMacroEntry('USD/KRW', fx);
          fxOk = true;
        }
      } catch { /* silent */ }
    }

    // Save to cache
    try {
      localStorage.setItem(QUOTE_CACHE_KEY, JSON.stringify({ data: freshData, ts: Date.now() }));
    } catch { /* storage full */ }

    // Also save macro cache for instant restore
    try {
      const freshMacro = usePortfolioStore.getState().macroData;
      const macroCache: Record<string, unknown> = {};
      for (const key of ['S&P 500', 'NASDAQ', '다우존스', '코스피', '코스닥', 'WTI', 'VIX', 'USD/KRW']) {
        if (freshMacro[key]) macroCache[key] = freshMacro[key];
      }
      localStorage.setItem('solb_macro_cache', JSON.stringify({ data: macroCache, ts: Date.now() }));
    } catch { /* storage full */ }

    // 이번 응답만 검사한다. 지수는 store에 c가 아닌 value로 저장되며,
    // 반대로 과거 캐시의 c는 이번 요청의 성공을 증명하지 않는다.
    const receivedCount = allSyms.filter(sym => receivedSymbols.has(sym)).length;
    setQuotesSettledAt(Date.now());
    if (receivedCount === 0) {
      setNetworkError('시세 데이터를 불러오지 못했어요. 잠시 후 새로고침 해주세요.');
    } else if (receivedCount < allSyms.length) {
      setNetworkError('일부 시세를 불러오지 못했어요. 표시된 가격의 기준 시각을 확인해주세요.');
    } else {
      setNetworkError(null);
    }

    if (receivedCount === allSyms.length) {
      setLastUpdate(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
    }
  }, [getAllSymbols, updateMacroEntry, setLastUpdate, setNetworkError, setQuotesSettledAt]);

  const fetchAllCandles = useCallback(async () => {
    const syms = getAllSymbols();

    // Process candles in parallel batches of 3 (respect rate limits)
    const processCandle = async (s: string) => {
      // Check localStorage cache first (candles change daily only)
      const cacheKey = `candle_${s}`;
      let cached: string | null = null;
      try { cached = localStorage.getItem(cacheKey); } catch { /* Storage may be blocked; fetch prices normally. */ }
      if (cached) {
        try {
          const { data, date } = JSON.parse(cached);
          const today = new Date().toDateString();
          if (date === today && data?.c?.length > 20) {
            updateRawCandles(s, data);
            const closes = data.c;
            const cp = closes[closes.length - 1];
            const result: Record<number, number> = {};
            PERIODS.forEach(p => {
              const back = Math.min(Math.round(p.days * 5 / 7), closes.length - 1);
              const idx = Math.max(closes.length - 1 - back, 0);
              const sliced = closes.slice(idx); const maxVal = sliced.reduce((a: number, b: number) => a > b ? a : b, sliced[0] || 1); result[p.days] = maxVal > 0 ? ((cp - maxVal) / maxVal) * 100 : 0;
            });
            updateCandleCache(s, result);
            return; // Cache hit, skip API call
          }
        } catch { /* invalid cache, fetch fresh */ }
      }

      const raw = await fetchCandleDataRaw(s);
      if (raw) {
        // Save to localStorage cache
        try { localStorage.setItem(cacheKey, JSON.stringify({ data: raw, date: new Date().toDateString() })); } catch { /* storage full */ }
        updateRawCandles(s, raw);
        const closes = raw.c;
        const cp = closes[closes.length - 1];
        const result: Record<number, number> = {};
        PERIODS.forEach(p => {
          const back = Math.min(Math.round(p.days * 5 / 7), closes.length - 1);
          const idx = Math.max(closes.length - 1 - back, 0);
          const sliced = closes.slice(idx); const maxVal = sliced.reduce((a: number, b: number) => a > b ? a : b, sliced[0] || 1); result[p.days] = maxVal > 0 ? ((cp - maxVal) / maxVal) * 100 : 0;
        });
        updateCandleCache(s, result);
      }
    };

    // Batch parallel: 3 at a time
    for (let i = 0; i < syms.length; i += 3) {
      const batch = syms.slice(i, i + 3);
      await Promise.all(batch.map(processCandle));
      if (i + 3 < syms.length) await delay(100);
    }
  }, [getAllSymbols, updateRawCandles, updateCandleCache]);

  const refreshAll = useCallback(async () => {
    // 1. Quotes first (fast, shows prices immediately)
    await fetchAllQuotes();

    // 2. Run alerts with whatever candle data we have
    const state1 = usePortfolioStore.getState();
    // 비로그인 관심 종목(guestWatch)으로는 알림을 만들지 않는다 — 비로그인에게는 알림·푸시가 없다.
    const alerts1 = checkAllAlerts(withoutGuestWatch(state1.stocks), state1.macroData, state1.rawCandles, state1.candleCache);
    setAlerts(alerts1);

    // 3. Candles in background (slow, but prices already visible)
    void fetchAllCandles().then(() => {
      // Re-run alerts with full candle data
      const state2 = usePortfolioStore.getState();
      const alerts2 = checkAllAlerts(withoutGuestWatch(state2.stocks), state2.macroData, state2.rawCandles, state2.candleCache);
      setAlerts(alerts2);
    }).catch(() => { /* A failed background refresh must not break the workspace. */ });
  }, [fetchAllQuotes, fetchAllCandles, setAlerts]);

  return { fetchAllQuotes, fetchAllCandles, refreshAll };
}

// --- useMacroData ---
export function useMacroData() {
  const { updateMacroEntry } = usePortfolioStore(useShallow(state => ({
    updateMacroEntry: state.updateMacroEntry,
  })));

  const fetchMacro = useCallback(async () => {
    // Use batch API (server-side, fast) instead of individual client calls
    const macroSymbols = MACRO_IND.filter(i => i.symbol).map(i => i.symbol!);
    let ok = false;
    let fxOk = false;

    try {
      const json = await loadQuoteBatch(macroSymbols, true);
        if (json.quotes) {
          for (const ind of MACRO_IND.filter(i => i.symbol)) {
            const d = json.quotes[ind.symbol!];
            if (d?.c) {
              const entry = macroEntryFromQuote(d);
              if (entry) updateMacroEntry(ind.label, entry);
              ok = true;
            }
          }
        }
        const fx = macroEntryFromQuote(json.usdKrw);
        if (fx) {
          updateMacroEntry('USD/KRW', fx);
          fxOk = true;
        }
    } catch { /* batch failed */ }

    // 개별 Finnhub 직접 호출 폴백 제거 — 위와 같은 이유(서버 라우트가 폴백을 담당).
    void ok;

    if (!fxOk) {
      try {
        const r = await fetch('/api/kr-quote?symbol=USDKRW=X', {signal:AbortSignal.timeout(10000)});
        const d = await r.json();
        const fx = macroEntryFromQuote(d);
        if (fx) {
          updateMacroEntry('USD/KRW', fx);
          fxOk = true;
        }
      } catch { /* silent */ }
    }

    // Save macro cache
    try {
      const freshMacro = usePortfolioStore.getState().macroData;
      const macroCache: Record<string, unknown> = {};
      for (const key of ['S&P 500', 'NASDAQ', '다우존스', '코스피', '코스닥', 'WTI', 'VIX', 'USD/KRW']) {
        if (freshMacro[key]) macroCache[key] = freshMacro[key];
      }
      localStorage.setItem('solb_macro_cache', JSON.stringify({ data: macroCache, ts: Date.now() }));
    } catch { /* storage full */ }
  }, [updateMacroEntry]);

  return { fetchMacro };
}

// --- useCandleData ---
export function useCandleData(symbol: string | null) {
  const { rawCandles, updateRawCandles, updateCandleCache } = usePortfolioStore(useShallow(state => ({
    rawCandles: state.rawCandles,
    updateRawCandles: state.updateRawCandles,
    updateCandleCache: state.updateCandleCache,
  })));

  const [states,setStates] = useState<Record<string,'loading'|'ready'|'empty'|'error'>>({});
  const fetchCandle = useCallback(async () => {
    if (!symbol) return;
    if (rawCandles[symbol]) return; // already cached
    setStates(previous=>({...previous,[symbol]:'loading'}));
    const result = await readDailyCandles(symbol);
    const raw = result.data;
    setStates(previous=>({...previous,[symbol]:result.status}));
    if (raw) {
      updateRawCandles(symbol, raw);
      const closes = raw.c;
      const cp = closes[closes.length - 1];
      const result: Record<number, number> = {};
      PERIODS.forEach(p => {
        const back = Math.min(Math.round(p.days * 5 / 7), closes.length - 1);
        const idx = Math.max(closes.length - 1 - back, 0);
        const sliced = closes.slice(idx); const maxVal = sliced.reduce((a: number, b: number) => a > b ? a : b, sliced[0] || 1); result[p.days] = maxVal > 0 ? ((cp - maxVal) / maxVal) * 100 : 0;
      });
      updateCandleCache(symbol, result);
    }
  }, [symbol, rawCandles, updateRawCandles, updateCandleCache]);

  return { fetchCandle, candleStatus: symbol && rawCandles[symbol] ? 'ready' as const : (symbol ? states[symbol] : undefined) ?? 'loading', rawCandle: symbol ? rawCandles[symbol] : null };
}

// --- useNewsData ---
export function useNewsData() {
  const updateNewsCache = usePortfolioStore(state => state.updateNewsCache);
  const fetchNews = useCallback(async (market: string): Promise<NewsFetchResult> => {
    // Personal feeds belong to the visible selection in NewsSection. Background refresh
    // must not merge held/watched/sold stocks into an unrelated combined search.
    const query = NEWS_QUERIES[market];
    if (!query) return { status: 'empty', items: [] };
    const { result } = await newsClient.load(query);
    if (result.status !== 'error') updateNewsCache(market, result.items);
    return result;
  }, [updateNewsCache]);
  return { fetchNews };
}

// --- useAutoRefresh ---
export function useAutoRefresh() {
  const symbolsKey = usePortfolioStore(state => [...new Set([
    ...state.stocks.investing, ...state.stocks.watching, ...state.stocks.sold,
  ].map(stock => stock.symbol))].sort().join(','));
  const { autoRefresh, refreshInterval, currentNewsMarket, currentSection, updateMacroEntry } = usePortfolioStore(useShallow(state => ({
    autoRefresh: state.autoRefresh,
    refreshInterval: state.refreshInterval,
    currentNewsMarket: state.currentNewsMarket,
    currentSection: state.currentSection,
    updateMacroEntry: state.updateMacroEntry,
  })));
  const { refreshAll } = useStockData();
  const previousSymbols = useRef(symbolsKey);

  // 신규 종목/체험 진입은 주기 갱신 설정과 무관하게 즉시 조회한다.
  // 최초 로드는 Home의 hydration 초기화가 담당한다.
  useEffect(() => {
    if (previousSymbols.current === symbolsKey) return;
    previousSymbols.current = symbolsKey;
    if (symbolsKey) void refreshAll();
  }, [symbolsKey, refreshAll]);
  const { fetchNews } = useNewsData();
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const newsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const fxTimerRef = useRef<NodeJS.Timeout | null>(null);
  const newsMarketRef = useRef(currentNewsMarket);
  const sectionRef = useRef(currentSection);

  // Keep refs in sync without triggering interval recreation
  useEffect(() => {
    newsMarketRef.current = currentNewsMarket;
  }, [currentNewsMarket]);

  useEffect(() => {
    sectionRef.current = currentSection;
  }, [currentSection]);

  // 페이지가 visible 상태로 복귀하면 뉴스 stale 체크 후 즉시 갱신
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (sectionRef.current !== 'news') return;
      const market = newsMarketRef.current || 'us';
      const lastFetch = usePortfolioStore.getState().newsCacheTimes?.[market] || 0;
      if (Date.now() - lastFetch > 10 * 60 * 1000) {
        fetchNews(market);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [fetchNews]);

  useEffect(() => {
    if (!autoRefresh) {
      if (timerRef.current) clearInterval(timerRef.current);
      if (newsTimerRef.current) clearInterval(newsTimerRef.current);
      if (fxTimerRef.current) clearInterval(fxTimerRef.current);
      return;
    }
    // 주가: 10초마다
    timerRef.current = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refreshAll();
    }, refreshInterval);

    // 뉴스: 15분마다 — 단, (1) 사용자가 뉴스탭에 있을 때 (2) 페이지가 visible일 때만
    newsTimerRef.current = setInterval(() => {
      if (sectionRef.current !== 'news') return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      fetchNews(newsMarketRef.current || 'us');
      // 'my'는 NewsSection 내부 5-way 로직이 별도 처리 — 여기서 중복 호출 제거
    }, 15 * 60 * 1000);

    // 환율: 10분마다
    fxTimerRef.current = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/api/kr-quote?symbol=USDKRW=X', {signal:AbortSignal.timeout(10000)});
        const d = await r.json();
        const fx = macroEntryFromQuote(d);
        if (fx) {
          updateMacroEntry('USD/KRW', fx);
        }
      } catch { /* silent */ }
    }, 10 * 60 * 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (newsTimerRef.current) clearInterval(newsTimerRef.current);
      if (fxTimerRef.current) clearInterval(fxTimerRef.current);
    };
  }, [autoRefresh, refreshInterval, refreshAll, fetchNews, updateMacroEntry]);
}
