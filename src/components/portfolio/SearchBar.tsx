'use client';

import { requirePortfolioWriteAccess } from '@/lib/portfolioWriteAccess';
import { addToWatchlist, isGuestWatchMode } from '@/lib/watchlistAccess';

import { useShallow } from 'zustand/react/shallow';

import { useState, useCallback, useRef, useEffect } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { searchStocks } from '@/hooks/useStockData';
import { STOCK_KR } from '@/config/constants';
import { searchStockIndex } from '@/lib/stockSearchIndex';
import { getSearchCatalogState, subscribeSearchCatalog } from '@/lib/stockSearchClient';
import type { QuoteData, StockItem } from '@/config/constants';
import { Search, Plus, Clock, X } from 'lucide-react';
import { logApiCall } from '@/lib/apiLogger';
import { logFeatureFirstUse } from '@/lib/tourTelemetry';
import { useAuth } from '@/hooks/useAuth';
import { eunNeun } from '@/utils/koreanJosa';
import { detectLeverageProfile, isSingleStockLeverage, LEVERAGE_SEARCH_LABEL, LEVERAGE_BLOCK_SHORT } from '@/utils/leverageGuard';
import { getSearchTag } from '@/utils/searchAssetClass';
import LeverageRiskGate from '@/components/portfolio/LeverageRiskGate';
import { getRecent, saveRecent, removeRecent } from '@/lib/recentStockSearch';
import { isKoreanStockSymbol } from '@/utils/stockCurrency';
import { enterResultIndex } from '@/utils/searchResultKeys';

// 검색어가 단일종목 레버리지 의도인지 휴리스틱 판정 — EmptyState 분기에만 사용
function isLeverageQuery(q: string): boolean {
  return /레버리지|인버스|곱버스|곱버|2배|2X|단일종목|TQQQ|SOXL|SOXS|UPRO|TSLL|NVDU|FNGU|FNGD/i.test(q);
}

// 검색 결과 카드 표시명 — 8인 패널 합의 (2026-05-28):
// 한국어 종목명 메인 / 종목코드 보조. 시장 표준(토스·카카오페이·키움) 일치.
// STOCK_KR 매핑 우선 → description의 거래소 suffix 제거 → fallback symbol.
function getDisplayName(item: { symbol: string; description?: string }): string {
  if (!item.description && STOCK_KR[item.symbol]) return STOCK_KR[item.symbol];
  const desc = (item.description || '').trim();
  // " (KRX)", " (NASDAQ)" 같은 거래소 suffix 제거
  const cleaned = desc.replace(/\s*\([A-Z]+\)\s*$/, '').trim();
  return cleaned || item.symbol;
}

// 좌측 회색 원 — 종목명 첫 글자 (한글 또는 영문). 기존 symbol.charAt(0)("0", "2")는 노이즈.
function getInitial(item: { symbol: string; description?: string }): string {
  const name = getDisplayName(item);
  const first = name.charAt(0);
  return first ? first.toUpperCase() : item.symbol.charAt(0);
}

interface SearchBarProps {
  onClose?: () => void;
  onExplore?: () => void;
  active?: boolean;
  /** '내 종목 등록하기'로 열었으면 'investing' — 추가한 종목의 입력 창을 '투자 중'으로 연다. */
  addTo?: 'investing';
}

// 방금 추가한 종목의 첫 시세는 서버 라우트로 받는다.
// (예전엔 미국 종목을 브라우저에서 Finnhub에 직접 조회하려고 클라이언트 API 키를 썼다.)
async function fetchFirstQuote(sym: string, updateMacroEntry: (key: string, val: QuoteData) => void): Promise<void> {
  try {
    if (isKoreanStockSymbol(sym)) {
      const r = await fetch(`/api/kr-quote?symbol=${sym}`);
      const d = await r.json();
      if (d?.c) updateMacroEntry(sym, d);
    } else {
      const r = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbols: [sym] }),
      });
      const json = await r.json();
      const d = json?.quotes?.[sym];
      if (d?.c) updateMacroEntry(sym, d);
    }
  } catch { /* silent */ }
}

export default function SearchBar({ onClose, onExplore, active = true, addTo }: SearchBarProps) {
  const { user } = useAuth();
  const { stocks, currentTab, addStock, updateMacroEntry, setEditingCat, setEditingIdx, setAnalysisSymbol, setCurrentTab } = usePortfolioStore(useShallow(state => ({
    stocks: state.stocks,
    currentTab: state.currentTab,
    setCurrentTab: state.setCurrentTab,
    addStock: state.addStock,
    updateMacroEntry: state.updateMacroEntry,
    setEditingCat: state.setEditingCat,
    setEditingIdx: state.setEditingIdx,
    setAnalysisSymbol: state.setAnalysisSymbol,
  })));
  const [query, setQuery] = useState('');
  const queryRef = useRef('');
  const [catalog, setCatalog] = useState(getSearchCatalogState);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const abortSearchRef = useRef<AbortController | null>(null);
  useEffect(() => subscribeSearchCatalog(setCatalog), []);
  const [results, setResults] = useState<{ symbol: string; description: string; isNewListing?: boolean; listedAt?: string | null; isLeverage?: boolean; isEtp?: boolean }[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(-1); // 키보드 내비 활성 행
  const [recent, setRecent] = useState<{ symbol: string; description: string }[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  // 단일종목 레버리지 보유 등록 게이트 — 통과 대기 중인 종목
  const [leverageGate, setLeverageGate] = useState<{ symbol: string; name: string } | null>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const searchRequestRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const exploredSymbol = useRef<string | null>(null);

  useEffect(() => () => {
    ++searchRequestRef.current;
    abortSearchRef.current?.abort();
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      setRecent(getRecent());
      setShowRecent(true);
      const result = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[data-search-symbol]') ?? [])
        .find(element => element.dataset.searchSymbol === exploredSymbol.current);
      (result ?? inputRef.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => {
    if (!onClose || !active) return;
    const handler = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-search-panel]')) onClose();
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [onClose, active]);

  const handleSearch = useCallback((value: string) => {
    const requestId = ++searchRequestRef.current;
    queryRef.current = value;
    abortSearchRef.current?.abort();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setQuery(value);
    setSearchError(false);
    setSearching(false);
    setActiveIdx(-1);
    if (!value.trim()) {
      setShowResults(false);
      setResults([]);
      setShowRecent(true);
      return;
    }
    setShowRecent(false);
    const localMatches = searchStockIndex(catalog.index, value, 20).map(item => ({
      ...item,
      isLeverage: isSingleStockLeverage(item.symbol, `${item.description} ${item.englishName || ''}`),
    }));
    setResults(localMatches);
    setShowResults(localMatches.length > 0);
    // Known bilingual matches are instant. Only unknown English symbols need a remote request.
    if (localMatches.length || /[가-힣ㄱ-ㅎ]/.test(value) || catalog.loading) return;
    setSearching(true);
    debounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortSearchRef.current = controller;
      try {
        const items = await searchStocks(value, controller.signal);
        if (searchRequestRef.current !== requestId) return;
        setResults(items);
        setShowResults(items.length > 0);
      } catch {
        if (searchRequestRef.current === requestId) setSearchError(true);
      } finally {
        if (searchRequestRef.current === requestId) setSearching(false);
      }
    }, 200);
  }, [catalog.index, catalog.loading]);

  // Re-evaluate the current input when the full catalog arrives; never restore an old query.
  useEffect(() => {
    if (queryRef.current) handleSearch(queryRef.current);
  }, [handleSearch]);

  // 실제 등록 — 레버리지 게이트 통과 후 또는 일반 종목에서 호출.
  const doAdd = useCallback(async (symbol: string, name: string) => {
    const sym = symbol.toUpperCase();
    const cleanName = (name || '').replace(/\s*\([A-Z]+\)\s*$/, '').trim() || name;
    // 비로그인: 관심 종목만 이 브라우저에 담는다(보유 등록·수정 창은 로그인 후). 로그인 창을 띄우지 않는다.
    if (isGuestWatchMode()) {
      const outcome = addToWatchlist({ symbol: sym, name: cleanName });
      if (outcome === 'blocked') return;
      if (cleanName && !STOCK_KR[sym]) STOCK_KR[sym] = cleanName;
      saveRecent({ symbol: sym, description: cleanName });
      if (currentTab === 'investing' || currentTab === 'sold') setCurrentTab('watching');
      setQuery('');
      queryRef.current = '';
      ++searchRequestRef.current;
      abortSearchRef.current?.abort();
      setShowResults(false);
      setResults([]);
      onClose?.();
      if (outcome === 'added') await fetchFirstQuote(sym, updateMacroEntry);
      return;
    }
    if (!user) {
      window.dispatchEvent(new CustomEvent('open-login'));
      if (onClose) onClose();
      return;
    }
    if (!requirePortfolioWriteAccess()) return;
    // Phase M-1.3 — (symbol, broker) 페어 단위 중복 제어
    // SearchBar는 broker 미지정으로 추가하므로, 미지정 broker로 같은 종목이
    // 이미 있을 때만 차단. broker가 다른 곳에 등록돼 있어도 새 broker로 추가 가능
    // (사용자가 모달에서 broker 설정하면 분산 보유 자동 활성화).
    for (const c of ['investing', 'watching', 'sold'] as const) {
      const dup = (stocks[c] || []).find(s => s.symbol === sym && !s.broker);
      if (dup) {
        alert(`${sym} 이미 미지정 증권사로 등록돼 있어요.\n다른 증권사에 추가하려면 기존 종목의 증권사를 먼저 설정해주세요.`);
        return;
      }
      // 다른 broker에 등록된 종목이 있으면 안내 (차단 X)
      const otherBroker = (stocks[c] || []).find(s => s.symbol === sym && s.broker);
      if (otherBroker) {
        const ok = confirm(`${sym}${eunNeun(sym)} 이미 다른 증권사에 등록돼 있어요.\n새 증권사로 추가하시겠어요? (추가 후 증권사를 설정해주세요)`);
        if (!ok) return;
        break;
      }
    }
    // 저장·표시용 정제명(cleanName) — "삼성전기 (KRX)" 같은 거래소 suffix 제거.
    // (레버리지 위험 게이트는 handleAdd에서 등록 전 처리)
    if (cleanName && !STOCK_KR[sym]) STOCK_KR[sym] = cleanName;

    // 최근 검색에 저장
    saveRecent({ symbol: sym, description: cleanName });
    setRecent(getRecent());

    let targetCat: 'investing' | 'watching' | 'sold' = 'watching';
    if (currentTab === 'investing') targetCat = 'investing';
    else if (currentTab === 'sold') targetCat = 'sold';

    const ns: StockItem = { symbol: sym, avgCost: 0, shares: 0, targetReturn: 0 };
    if (cleanName) ns.name = cleanName; // 종목명 영속화 — 리로드 후 leverage 분류·표시·매수일 토대
    if (targetCat === 'watching') ns.buyBelow = 0;

    addStock(targetCat, ns);
    logApiCall('stock_add', sym);
    logFeatureFirstUse('stock-add');

    const newIdx = (stocks[targetCat] || []).length;
    // 관심으로 담아 두고 창만 '투자 중'으로 연다. 매수가·수량을 저장해야 보유로 옮겨져, 취소해도 0주짜리 보유가 남지 않는다.
    setEditingCat(targetCat, targetCat === 'watching' ? addTo : undefined);
    setEditingIdx(newIdx);

    setQuery('');
    queryRef.current = '';
    ++searchRequestRef.current;
    abortSearchRef.current?.abort();
    setShowResults(false);
    setResults([]);
    // Close search before mounting the editor; a slow quote must not keep two panels open.
    onClose?.();
    await fetchFirstQuote(sym, updateMacroEntry);
  }, [stocks, currentTab, addStock, updateMacroEntry, setEditingCat, setEditingIdx, setCurrentTab, onClose, user, addTo]);

  // 등록 진입점 — 단일종목 레버리지면 위험 동의 게이트를 먼저 띄우고,
  // 통과 후 doAdd로 실제 등록 ('중간 옵션': 신규 추천 X, 보유 등록은 게이트 후 허용).
  const handleAdd = useCallback((symbol: string, name: string, serverLeverage = false) => {
    // 비로그인은 관심 종목으로만 담고(doAdd), 레버리지 위험 확인은 로그인 여부와 관계없이 같다.
    if (!isGuestWatchMode()) {
      if (!user) {
        window.dispatchEvent(new CustomEvent('open-login'));
        if (onClose) onClose();
        return;
      }
      if (!requirePortfolioWriteAccess()) return;
    }
    const sym = symbol.toUpperCase();
    // 서버 권위 플래그 OR 로컬 재계산 — 둘 중 하나라도 단일종목 레버리지면 위험 게이트.
    if (serverLeverage || isSingleStockLeverage(sym, name)) {
      setLeverageGate({ symbol: sym, name });
      return;
    }
    doAdd(symbol, name);
  }, [user, onClose, doAdd]);

  // 검색 결과 '살펴보기' — 소유 전 학습(발견 루프 복원). 본문 클릭 → 분석 패널.
  // 레버리지 종목은 AnalysisPanel이 isLev 분기로 분석 거부 카드를 띄우므로 추가 가드 불요.
  const openAnalysis = useCallback((symbol: string) => {
    ++searchRequestRef.current;
    abortSearchRef.current?.abort();
    exploredSymbol.current = symbol;
    const item = results.find(result => result.symbol === symbol) ?? recent.find(result => result.symbol === symbol);
    saveRecent({ symbol, description: item?.description || STOCK_KR[symbol] || symbol });
    setRecent(getRecent());
    setAnalysisSymbol(symbol.toUpperCase());
    setSearching(false);
    if (onExplore) onExplore();
    else onClose?.();
  }, [setAnalysisSymbol, onClose, onExplore, results, recent]);

  const handleRemoveRecent = (e: React.MouseEvent, symbol: string) => {
    e.stopPropagation();
    removeRecent(symbol);
    setRecent(getRecent());
  };

  const showRecentList = showRecent && query.trim().length === 0 && recent.length > 0;

  return (
    <div
      ref={panelRef}
      data-search-panel
      style={{
        background: 'var(--surface, white)',
        borderRadius: 16,
        boxShadow: '0 8px 32px rgba(0,0,0,0.08)',
        border: '1px solid var(--border-light, #F2F4F6)',
        overflow: 'hidden',
      }}
    >
      {/* Search input */}
      <div style={{ position: 'relative' }}>
        <Search
          style={{
            position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)',
            width: 18, height: 18, color: 'var(--text-tertiary, #B0B8C1)', pointerEvents: 'none',
          }}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setShowResults(true);
            else if (query.length === 0) setShowRecent(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); if (onClose) onClose(); return; }
            if (!showResults || results.length === 0) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, results.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
            else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              const index = enterResultIndex(activeIdx, results.length);
              if (index >= 0) { e.preventDefault(); openAnalysis(results[index].symbol); }
            }
          }}
          placeholder="종목명, 초성 또는 종목코드 검색"
          aria-label="종목명, 초성 또는 종목코드 검색"
          style={{
            width: '100%', padding: `14px ${onClose ? 48 : 16}px 14px 44px`, fontSize: 16,
            border: 'none', outline: 'none', background: 'var(--surface, white)',
            color: 'var(--text-primary, #191F28)', boxSizing: 'border-box',
          }}
        />
        {onClose && <button type="button" aria-label="검색 닫기" onClick={onClose} style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={18} aria-hidden="true" /></button>}
      </div>

      {/* 최근 검색 */}
      {showRecentList && (
        <div style={{ borderTop: '1px solid var(--border-light, #F2F4F6)' }}>
          <div style={{ padding: '10px 20px 6px', fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary, #B0B8C1)' }}>
            최근 검색
          </div>
          {recent.map((item) => (
            <div
              key={item.symbol}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                width: '100%', padding: '10px 20px', border: 'none', cursor: 'pointer',
                background: 'var(--surface, white)', textAlign: 'left', boxSizing: 'border-box',
              }}
            >
              <button type="button" data-search-symbol={item.symbol} onClick={() => openAnalysis(item.symbol)} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, flex: 1, background: 'none', border: 0, textAlign: 'left', cursor: 'pointer' }}>
                <Clock style={{ width: 14, height: 14, color: 'var(--text-tertiary, #B0B8C1)', flexShrink: 0 }} />
                <div>
                  <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary, #191F28)' }}>{getDisplayName(item)}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 8 }}>{item.symbol}</span>
                  <span className="sr-only"> 살펴보기</span>
                </div>
              </button>
              <button type="button" aria-label={`${getDisplayName(item)} 최근 검색에서 삭제`}
                onClick={(e) => handleRemoveRecent(e, item.symbol)}
                style={{ padding: 12, minWidth: 44, minHeight: 44, cursor: 'pointer', flexShrink: 0, border: 0, background: 'none' }}
              >
                <X style={{ width: 12, height: 12, color: '#B0B8C1' }} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Results */}
      {showResults && results.length > 0 && (
        <div style={{ maxHeight: 'min(320px, calc(var(--modal-viewport-height, 100dvh) - 130px))', overflowY: 'auto', overflowX: 'hidden' }}>
          {results.map((item, idx) => (
            <div
              key={`${item.symbol}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                width: '100%', padding: '14px 20px',
                borderTop: '1px solid #F7F8FA',
                cursor: 'pointer',
                background: (hoveredIdx === idx || activeIdx === idx) ? 'var(--surface-hover, #F9FAFB)' : 'var(--surface, white)',
                textAlign: 'left', boxSizing: 'border-box', transition: 'background 0.15s',
              }}
            >
              <button type="button" data-search-symbol={item.symbol} onClick={() => openAnalysis(item.symbol)} style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, minHeight: 44, flex: 1, border: 0, background: 'none', textAlign: 'left', cursor: 'pointer' }}>
                <div style={{
                  width: 32, height: 32, borderRadius: '50%',
                  background: 'var(--bg-subtle, #F2F4F6)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary, #4E5968)' }}>
                    {getInitial(item)}
                  </span>
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span title={getDisplayName(item)} style={{ minWidth: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary, #191F28)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getDisplayName(item)}
                    </span>
                    {(() => {
                      const display = getDisplayName(item);
                      // 단일종목 레버리지 — 앰버 경고 칩 (고위험, 신규 추천 아님).
                      // 위험 맥락이라 경고색 사용 (정보성 칩의 중립 회색과 구분).
                      // 서버 권위 플래그(item.isLeverage) OR 로컬 재계산 합집합.
                      if (item.isLeverage || isSingleStockLeverage(item.symbol, display)) {
                        return (
                          <span title={LEVERAGE_SEARCH_LABEL} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 6, background: 'rgba(245,158,11,0.14)', color: '#B45309', letterSpacing: 0.2, flexShrink: 0, whiteSpace: 'nowrap' }}>
                            고위험
                          </span>
                        );
                      }
                      // Index leverage/inverse (SOXL, TQQQ, SQQQ…) is also high risk for beginners; it read as a plain ETF (2026-12-11).
                      const profile = detectLeverageProfile(item.symbol, display);
                      if (profile.isLeverage) {
                        const what = `지수 하루 수익률의 ${profile.isInverse ? '반대 방향 ' : ''}${profile.multiple ? `${Math.abs(profile.multiple)}배` : '여러 배'}를 목표로 하는 고위험 상품이에요`;
                        return (
                          <span title={what} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 6, background: 'rgba(245,158,11,0.14)', color: '#B45309', letterSpacing: 0.2, flexShrink: 0, whiteSpace: 'nowrap' }}>
                            {profile.isInverse ? '인버스·고위험' : '레버리지·고위험'}
                          </span>
                        );
                      }
                      // 자산 클래스 칩 (P0-3) — 우선주·ETF·혼합. 위험 아닌 정보 → 중립 회색
                      // (토스풍 미니멀, 디자인 메모리 준수).
                      const tag = getSearchTag(item.symbol, display, item.isEtp === true);
                      if (!tag) return null;
                      return (
                        <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 6, background: 'var(--bg-subtle, #F2F4F6)', color: 'var(--text-secondary, #6B7684)', letterSpacing: 0.2, flexShrink: 0 }}>
                          {tag.label}
                        </span>
                      );
                    })()}
                    {item.isNewListing && (
                      <span
                        title={item.listedAt ? `상장일 ${item.listedAt}` : '최근 6개월 이내 신규 감지'}
                        style={{ fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 8, background: 'rgba(255,149,0,0.12)', color: '#FF9500', letterSpacing: 0.3, flexShrink: 0 }}
                      >
                        📅 신규
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-tertiary, #667085)', marginTop: 2, fontVariantNumeric: 'tabular-nums', letterSpacing: 0.2, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.symbol}
                    {item.isNewListing && (
                      <span style={{ fontSize: 10, color: '#FF9500', marginLeft: 6, fontFamily: 'system-ui' }}>· 데이터 제한</span>
                    )}
                  </div>
                  <span className="sr-only"> 살펴보기</span>
                </div>
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); handleAdd(item.symbol, item.description, item.isLeverage); }}
                aria-label={`${getDisplayName(item)} 추가`}
                style={{ display: 'flex', alignItems: 'center', gap: 4, minHeight: 44, minWidth: 44, flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer', padding: '4px 6px', borderRadius: 6 }}
              >
                <Plus style={{ width: 14, height: 14, color: 'var(--text-primary)' }} />
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>추가</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Empty state — 3분기 (9인 패널 P0-2): 차단 / 한국 종목 오타·미수록 / 영문 오타.
          "결과 없음"을 막다른 길로 두지 않고, 왜 안 나오는지 + 다음 행동을 안내. */}
      {query.trim().length > 0 && results.length === 0 && (catalog.loading || searching || catalog.error || searchError) && (
        <div role="status" style={{ padding: 20, fontSize: 13, color: 'var(--text-secondary)' }}>
          {catalog.loading || searching ? '종목을 찾고 있어요…' : '검색 목록을 불러오지 못했어요. 잠시 후 다시 시도해주세요.'}
        </div>
      )}
      {query.trim().length > 0 && !catalog.loading && !searching && !catalog.error && !searchError && !showResults && results.length === 0 && (
        isLeverageQuery(query) ? (
          // ① 단일종목 레버리지 — 검색에 결과가 없을 때 (예: 카탈로그 미수록 한국 상품).
          // '중간 옵션': 신규 추천은 안 하되, 보유분은 직접 등록 가능함을 안내.
          <div style={{ padding: '20px', textAlign: 'left', fontSize: 13, color: 'var(--text-secondary, #4E5968)', borderTop: '1px solid var(--border-light, #F2F4F6)' }}>
            <div style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 6, background: 'rgba(245,158,11,0.12)', color: '#B45309', fontSize: 11, fontWeight: 700, marginBottom: 8 }}>
              ⚠ 고위험 · 신규 추천 안 함
            </div>
            <div style={{ marginBottom: 6, fontWeight: 600, color: 'var(--text-primary, #191F28)' }}>
              {LEVERAGE_BLOCK_SHORT}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary, #8B95A1)', lineHeight: 1.6 }}>
              단일종목 레버리지·인버스는 일일 N배 추종·음의 복리·발행사 신용 위험이 있어 주비가 신규로 추천하지 않아요. 이미 보유 중이라면 정확한 종목코드(예: 520100)로 검색해 등록하고 보유 위험 해설을 받아볼 수 있어요.
            </div>
          </div>
        ) : /[가-힣]/.test(query) ? (
          // 한글 입력만으로 국내 종목이라고 가정하지 않는다.
          <div style={{ padding: '20px', textAlign: 'left', fontSize: 13, color: 'var(--text-secondary, #4E5968)', borderTop: '1px solid var(--border-light, #F2F4F6)' }}>
            <div style={{ marginBottom: 6, fontWeight: 600, color: 'var(--text-primary, #191F28)' }}>
              ‘{query}’ 검색 결과가 없어요
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary, #8B95A1)', lineHeight: 1.6 }}>
              국내 종목은 정식 회사명이나 6자리 종목코드로 검색해보세요(예: 삼성전자 · 005930). 해외 종목은 한글 이름이 아직 연결되지 않았을 수 있어 영문 회사명이나 종목코드로도 찾아보세요(예: 마이크론 · MU).
            </div>
          </div>
        ) : (
          // ③ 영문·심볼 추정 — 오타 안내
          <div style={{ padding: '20px', textAlign: 'left', fontSize: 13, color: 'var(--text-secondary, #4E5968)', borderTop: '1px solid var(--border-light, #F2F4F6)' }}>
            <div style={{ marginBottom: 6, fontWeight: 600, color: 'var(--text-primary, #191F28)' }}>
              ‘{query}’ 검색 결과가 없어요
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary, #8B95A1)', lineHeight: 1.6 }}>
              철자가 맞는지 확인하거나 정확한 심볼(예: AAPL, TSLA)로 검색해보세요.
            </div>
          </div>
        )
      )}

      {/* 단일종목 레버리지 보유 등록 게이트 — 통과 시 doAdd로 실제 등록.
          position:fixed라 패널 컨테이너(overflow:hidden) 밖으로 정상 오버레이됨. */}
      {leverageGate && (
        <LeverageRiskGate
          key={`${leverageGate.symbol}:${leverageGate.name}`}
          isOpen
          symbol={leverageGate.symbol}
          name={leverageGate.name}
          onConfirm={() => {
            const g = leverageGate;
            setLeverageGate(null);
            doAdd(g.symbol, g.name);
          }}
          onCancel={() => setLeverageGate(null)}
        />
      )}
    </div>
  );
}
