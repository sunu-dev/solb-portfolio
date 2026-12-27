'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MarketTodayItem } from '@/lib/marketToday';
import { GLANCE_SYMBOL, type StockGlance } from '@/lib/stockGlance';
import type { StockPick } from '@/lib/stockPicks';

export type LoadedGlance = { status: 'loading' } | { status: 'ready'; data: StockGlance } | { status: 'failed' };

export async function fetchJson<T>(url: string, ms: number): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(String(response.status));
    return await response.json() as T;
  } finally { window.clearTimeout(timer); }
}

/** 종목별 "오늘 한 장" 자료. 같은 종목은 한 번만 부르고, 실패한 종목은 load를 다시 부르면 새로 받는다. */
export function useStockGlances() {
  const [loaded, setLoaded] = useState<Record<string, LoadedGlance>>({});
  const requested = useRef(new Set<string>());
  const load = useCallback((symbol: string) => {
    if (requested.current.has(symbol)) return;
    requested.current.add(symbol);
    setLoaded(current => ({ ...current, [symbol]: { status: 'loading' } }));
    void fetchJson<StockGlance>(`/api/stock-glance?symbol=${encodeURIComponent(symbol)}`, 14000)
      .then(data => {
        // 시세·설명·기사가 모두 비면 공급원이 잠시 막힌 것 — 빈 카드 대신 다시 불러오기를 보인다.
        if (!data.quote && !data.summary && !data.news.length) throw new Error('empty');
        setLoaded(current => ({ ...current, [symbol]: { status: 'ready', data } }));
      })
      .catch(() => { requested.current.delete(symbol); setLoaded(current => ({ ...current, [symbol]: { status: 'failed' } })); });
  }, []);
  return { loaded, load };
}

/** 시장마다 가장 최근 거래일 한 줄. 받지 못하면 빈 목록. */
export function useMarketToday(): MarketTodayItem[] {
  const [items, setItems] = useState<MarketTodayItem[]>([]);
  useEffect(() => {
    let active = true;
    void fetchJson<{ items?: MarketTodayItem[] }>('/api/market-today', 8000)
      .then(body => { if (active) setItems(Array.isArray(body.items) ? body.items : []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return items;
}

/**
 * 회사 이름으로 찾기. status는 "없음"과 "찾지 못함(연결 실패)"을 구분한다.
 * funds: 이미 가진 종목을 적는 자리(새해 첫 장)에서는 ETF 같은 상품도 찾는다.
 */
export function useStockSearch(query: string, { funds = false }: { funds?: boolean } = {}): { results: StockPick[]; status: 'idle' | 'searching' | 'done' | 'failed' } {
  const text = query.trim();
  const [found, setFound] = useState<{ text: string; results: StockPick[]; failed: boolean }>({ text: '', results: [], failed: false });
  useEffect(() => {
    if (!text) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchJson<{ result?: { symbol: string; description: string; isEtp?: boolean; isLeverage?: boolean }[] }>(`/api/search?q=${encodeURIComponent(text)}`, 6000)
        .then(body => (body.result ?? [])
          // 상품(ETF·ETN)과 레버리지는 여기서 고르지 않는다 — 주비 안에서 위험 안내와 함께 담는다.
          .filter(item => (funds || (!item.isEtp && !item.isLeverage)) && GLANCE_SYMBOL.test(item.symbol))
          .slice(0, 5).map(item => ({ symbol: item.symbol, name: item.description })))
        .then(results => { if (active) setFound({ text, results, failed: false }); })
        .catch(() => { if (active) setFound({ text, results: [], failed: true }); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [text, funds]);
  if (!text) return { results: [], status: 'idle' };
  // 글자를 더 치는 동안에는 앞 결과를 그대로 두어 목록이 깜빡이지 않게 한다.
  return { results: found.results, status: found.text !== text ? 'searching' : found.failed ? 'failed' : 'done' };
}
