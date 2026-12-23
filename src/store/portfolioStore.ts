// ==========================================
// STORE -- Zustand store (replaces state.js)
// ==========================================

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { readPortfolioWithUiPreferences, routeProtectedPortfolioPersistence } from '@/lib/portfolioVaultPolicy';
import { NON_HIDEABLE_IDS, getWidget, resolveWidgetOrder, type WidgetId } from '@/lib/homeWidgetRegistry';
import type {
  StockItem, StockCategory, PortfolioStocks,
  MacroEntry, QuoteData, CandleRaw,
  NewsItem, EventCacheEntry, PresetEvent,
} from '@/config/constants';
import { DEFAULT_STOCKS, STOCK_KR, PRESET_EVENTS } from '@/config/constants';
import { GUEST_DEMO_STOCKS } from '@/lib/guestDemo';
import { GUEST_WATCHLIST_LIMIT, addGuestWatchEntry, guestWatchStock, readGuestWatchlist, removeGuestWatchEntry } from '@/lib/guestWatchlist';
import type { DetailRecordRequest } from '@/lib/stockDetailRecords';
import type { Alert } from '@/utils/alertsEngine';
import { recordDismissal } from '@/utils/alertLearning';
import type { DailySnapshot } from '@/utils/dailySnapshot';
import { getTodayKST, needsNewSnapshot, pruneForLongTerm } from '@/utils/dailySnapshot';
import type { InvestorType } from '@/config/investorTypes';
import { DEFAULT_INVESTOR_TYPE } from '@/config/investorTypes';
import { recordProDemandManagementAction } from '@/lib/proDemandActivity';
import {
  clonePortfolioStocks,
  emptyReconciliationSummary,
  normalizePortfolioVersions,
  prependPortfolioVersion,
  type PortfolioImportCommitMeta,
  type PortfolioImportCheckpoint,
  type PortfolioVersionEntry,
} from '@/lib/portfolioReconciliation';
import { holdingPrice, holdingTotals, isRegisteredHolding } from '@/utils/mergedHoldings';
import { resolveUsdKrwState } from '@/utils/koreanNumber';

// --- Utility functions ---
export function tsToDate(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(s: string): string {
  const d = new Date(s);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

export function delay(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

function notifyLocalRecordStorage(
  kind: 'history-pruned' | 'snapshots-pruned' | 'failed',
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('solb-local-record-storage-warning', {
    detail: { kind },
  }));
}

// --- Store types ---

export type MainSection = 'portfolio' | 'events' | 'news' | 'insights';
export type PortfolioSyncStatus = 'idle' | 'saving' | 'synced' | 'local-only' | 'error' | 'storage-error' | 'conflict';
export type PortfolioCloudLoadStatus = 'guest' | 'loading' | 'ready' | 'error';
export type PortfolioProtectionStatus = 'legacy' | 'locked' | 'opening' | 'ready' | 'closing' | 'error';

// Categories that hold actual stock arrays (excludes 'all')
type StockCategoryKey = 'investing' | 'watching' | 'sold';
export type GuestWatchAddResult = 'added' | 'exists' | 'full' | 'storage-error' | 'not-guest';

/** 로그인 기록이 없는 비로그인 상태. 이때만 비로그인 관심 종목을 만들거나 보여준다. */
function isGuestState(state: { portfolioOwnerId: string | null; portfolioCloudLoadStatus: PortfolioCloudLoadStatus }): boolean {
  return !state.portfolioOwnerId && state.portfolioCloudLoadStatus === 'guest';
}

interface PortfolioState {
  portfolioOwnerId: string | null;
  /** Transient reader/edit boundary. Never stored with neutral preferences. */
  portfolioProtectionStatus: PortfolioProtectionStatus;
  // Portfolio data
  stocks: PortfolioStocks;
  macroData: Record<string, MacroEntry | QuoteData>;
  candleCache: Record<string, Record<number, number>>;
  rawCandles: Record<string, CandleRaw>;
  newsCache: Record<string, NewsItem[]>;
  newsCacheTimes: Record<string, number>;
  eventCache: Record<string, Record<string, EventCacheEntry>>;

  // UI state
  currentTab: StockCategory;
  currentSection: MainSection;
  currentNewsMarket: string;
  currentEventId: string;
  /** '바로가기'(메뉴 즐겨찾기) — menuRegistry PINNABLE_IDS만. localStorage-only(darkMode 선례). */
  menuFavorites: string[];
  /** 홈 편집 — 사용자 숨김 위젯(블랙리스트, homeWidgetRegistry HIDEABLE_IDS만)·below-core 순서·편집모드(transient). */
  hiddenWidgets: string[];
  widgetOrder: string[];
  editMode: boolean;
  analysisSymbol: string | null;
  /** 목록의 특정 계좌 행에서 상세를 열었을 때 그 기록(transient, persist 제외). 다른 진입은 null. */
  analysisRecord: DetailRecordRequest | null;
  recentSymbols: string[]; // 최근 본 종목 (setAnalysisSymbol 시 기록, 최대 8)

  // Settings
  currency: 'KRW' | 'USD';
  darkMode: boolean;
  /** Set once the theme button is pressed on this device; until then the system setting decides (useDarkMode). */
  darkModeChosen?: boolean;
  apiKey: string;
  autoRefresh: boolean;
  refreshInterval: number;
  customEvents: PresetEvent[];
  lastUpdate: string | null;
  /** 이번 화면에서 시세 요청이 한 번이라도 끝난 시각(성공·실패 무관). 없으면 아직 불러오는 중이다. transient, partialize 제외 */
  quotesSettledAt: number | null;

  // Daily snapshots (과거의 나 비교용)
  dailySnapshots: DailySnapshot[];
  /** 최근 가져오기 직전 복구 지점. 기존 즉시 되돌리기 UI 호환용. */
  lastImportCheckpoint: PortfolioImportCheckpoint | null;
  /** 가져오기 전 기록과 변경 요약. 최근 20개를 로컬·로그인 시 서버에 보관한다. */
  portfolioImportHistory: PortfolioVersionEntry[];

  // 투자자 유형 (AI 개인화 baseline)
  investorType: InvestorType;
  investorTypeSetAt: string | null; // 최초 설정 시각 (ISO), null = 미설정

  // Alerts
  alerts: Alert[];
  dismissedAlerts: string[]; // alert IDs dismissed in this session
  lastDismissBatch: string[]; // 마지막 '전체 읽음'으로 해제된 ID들 (Undo용, 비영속)
  snoozeTick: number; // snooze 상태 변경 시 증가 (localStorage 기반 snooze 리렌더 트리거)

  // Network error (not persisted)
  networkError: string | null;

  // Edit modal state
  editingCat: StockCategoryKey | '';
  /** 편집 창을 저장된 분류와 다른 분류로 열 때만. 저장해야 옮겨지고, 취소하면 원래 분류에 남는다. */
  editingOpenAs: StockCategoryKey | null;
  editingIdx: number;

  // Actions
  setCurrency: (c: 'KRW' | 'USD') => void;
  toggleDarkMode: () => void;
  setDarkMode: (dark: boolean) => void;
  setCurrentTab: (tab: StockCategory) => void;
  setCurrentSection: (section: MainSection) => void;
  setCurrentNewsMarket: (market: string) => void;
  setCurrentEventId: (id: string) => void;
  toggleMenuFavorite: (id: string) => void;
  toggleWidgetHidden: (id: string) => void;
  moveWidget: (id: string, dir: 'up' | 'down') => void;
  resetHomeLayout: () => void;
  setHomeEditMode: (open: boolean) => void;
  setAnalysisSymbol: (symbol: string | null, record?: Omit<DetailRecordRequest, 'symbol'>) => void;
  setApiKey: (key: string) => void;
  setAutoRefresh: (val: boolean) => void;
  setRefreshInterval: (ms: number) => void;
  setLastUpdate: (time: string | null) => void;
  setQuotesSettledAt: (time: number) => void;
  setEditingCat: (cat: StockCategoryKey | '', openAs?: StockCategoryKey) => void;
  setEditingIdx: (idx: number) => void;
  setAlerts: (alerts: Alert[]) => void;
  dismissAlert: (alertId: string) => void;
  dismissAllAlerts: () => void;
  undoDismissAll: () => void;
  bumpSnoozeTick: () => void;
  setNetworkError: (err: string | null) => void;

  // Macro & cache
  updateMacroEntry: (key: string, val: MacroEntry | QuoteData) => void;
  updateCandleCache: (symbol: string, val: Record<number, number>) => void;
  updateRawCandles: (symbol: string, val: CandleRaw) => void;
  updateNewsCache: (market: string, items: NewsItem[]) => void;
  updateEventCache: (eventId: string, data: Record<string, EventCacheEntry>) => void;
  updateEventCacheEntry: (eventId: string, symbol: string, data: EventCacheEntry) => void;

  // Portfolio CRUD
  addStock: (category: StockCategoryKey, stock: StockItem) => void;
  deleteStock: (category: StockCategoryKey, idx: number) => void;
  updateStock: (category: StockCategoryKey, idx: number, data: Partial<StockItem>, destination?: StockCategoryKey) => void;
  moveStock: (fromCat: StockCategoryKey, idx: number, toCat: StockCategoryKey) => void;
  loadPortfolio: () => void;
  savePortfolio: () => void;
  addCustomEvent: (event: PresetEvent) => void;
  deleteCustomEvent: (id: string) => PresetEvent | null; // 삭제된 이벤트 반환 (Undo용)
  restoreCustomEvent: (event: PresetEvent) => void;

  // Snapshots
  recordDailySnapshot: () => void;
  commitPortfolioImport: (
    stocks: PortfolioStocks,
    source: string,
    meta?: PortfolioImportCommitMeta,
  ) => string;
  restoreLastPortfolioImport: (checkpointId: string) => boolean;
  restorePortfolioVersion: (versionId: string) => boolean;
  restorePortfolioBackup: (backup: {
    stocks: PortfolioStocks;
    snapshots: DailySnapshot[];
    history: PortfolioVersionEntry[];
  }) => void;

  // Investor type
  setInvestorType: (type: InvestorType) => void;

  // Sync
  setStocksFromDB: (stocks: PortfolioStocks) => void;
  setSnapshotsFromDB: (snapshots: DailySnapshot[]) => void;
  setPortfolioHistoryFromDB: (history: PortfolioVersionEntry[]) => void;
  /** 서버 포트폴리오 로드 상태 — 'ok'=DB에 데이터(기존 유저)·'empty'=첫 로그인. 온보딩 게이트용 (transient, partialize 제외) */
  dbPortfolioStatus: 'unknown' | 'ok' | 'empty';
  setDbPortfolioStatus: (s: 'unknown' | 'ok' | 'empty') => void;
  /** 마지막 클라우드 저장 상태. 로컬 저장과 서버 백업을 과장 없이 구분하기 위한 transient 상태. */
  portfolioSyncStatus: PortfolioSyncStatus;
  setPortfolioSyncStatus: (s: PortfolioSyncStatus) => void;
  /** 로그인 사용자의 최초 서버 로드 경계. loading/error 중에는 로컬 변경으로 서버 기록을 덮지 않는다. */
  portfolioCloudLoadStatus: PortfolioCloudLoadStatus;
  setPortfolioCloudLoadStatus: (s: PortfolioCloudLoadStatus) => void;
  resetPortfolio: () => void;
  /** 게스트 체험 데모 보유 주입(demo:true, 빈 포트폴리오에만) / 제거. partialize 제외로 세션 한정. */
  loadGuestDemo: () => void;
  clearGuestDemo: () => void;
  /**
   * 비로그인 관심 종목(guestWatch:true, src/lib/guestWatchlist.ts). 로그인 기록이 없는 브라우저에서만 동작한다.
   * 화면용 항목은 partialize·서버 저장에서 빠지고, 실제 보관은 별도 키에만 한다.
   */
  addGuestWatch: (entry: { symbol: string; name?: string }) => GuestWatchAddResult;
  /** 별도 키에 저장된 비로그인 관심 종목을 관심 목록에 다시 보여준다(비로그인 화면 준비 직후). */
  hydrateGuestWatchlist: () => void;
  /** 화면의 비로그인 관심 항목만 걷어낸다. 별도 키는 로그인 후 선택이 끝날 때 지운다. */
  clearGuestWatchView: () => void;

  // Helpers
  getAllSymbols: () => string[];
  getAllEvents: () => PresetEvent[];
}

export const usePortfolioStore = create<PortfolioState>()(
  persist(
    (set, get) => ({
      // --- Initial state ---
      portfolioOwnerId: null,
      stocks: JSON.parse(JSON.stringify(DEFAULT_STOCKS)),
      macroData: {},
      candleCache: {},
      rawCandles: {},
      newsCache: {},
      newsCacheTimes: {},
      eventCache: {},

      currentTab: 'all' as StockCategory,
      currentSection: 'portfolio',
      currentNewsMarket: 'us',
      currentEventId: 'iran-war',
      menuFavorites: [],
      hiddenWidgets: [],
      widgetOrder: [],
      editMode: false,
      analysisSymbol: null,
      analysisRecord: null,
      portfolioProtectionStatus: 'legacy',
      recentSymbols: [],

      currency: 'KRW' as 'KRW' | 'USD',
      darkMode: false,
      apiKey: '',
      autoRefresh: true,
      refreshInterval: 30000,
      customEvents: [],
      lastUpdate: null,
      quotesSettledAt: null,
      dailySnapshots: [],
      lastImportCheckpoint: null,
      portfolioImportHistory: [],
      investorType: DEFAULT_INVESTOR_TYPE,
      investorTypeSetAt: null,

      alerts: [],
      dismissedAlerts: [],
      lastDismissBatch: [],
      snoozeTick: 0,
      networkError: null,

      editingCat: '',
      editingOpenAs: null,
      editingIdx: -1,

      // --- Setters ---
      setCurrency: (c) => set({ currency: c }),
      toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode, darkModeChosen: true })),
      setDarkMode: (dark) => set({ darkMode: dark, darkModeChosen: true }),
      setCurrentTab: (tab) => set({ currentTab: tab }),
      setCurrentSection: (section) => set({ currentSection: section }),
      setCurrentNewsMarket: (market) => set({ currentNewsMarket: market }),
      setCurrentEventId: (id) => set({ currentEventId: id }),
      toggleMenuFavorite: (id) => set((s) => ({
        menuFavorites: s.menuFavorites.includes(id)
          ? s.menuFavorites.filter((x) => x !== id)
          : [...s.menuFavorites, id],
      })),
      // 홈 편집 — broker-block 숨김 시 brokerFilter 리셋(orphan-lock 방지)은 PortfolioSection 로컬 state라 거기서 처리.
      toggleWidgetHidden: (id) => set((s) => {
        if (NON_HIDEABLE_IDS.has(id)) return {}; // §6 박제 — ai-hunch-link은 숨김 불가
        return {
          hiddenWidgets: s.hiddenWidgets.includes(id)
            ? s.hiddenWidgets.filter((x) => x !== id)
            : [...s.hiddenWidgets, id],
        };
      }),
      moveWidget: (id, dir) => set((s) => {
        const w = getWidget(id);
        if (!w || !w.reorderable) return {};
        const ordered = resolveWidgetOrder(s.widgetOrder, w.zone);
        const i = ordered.indexOf(id as WidgetId);
        const j = dir === 'up' ? i - 1 : i + 1;
        if (i < 0 || j < 0 || j >= ordered.length) return {};
        const next = [...ordered];
        [next[i], next[j]] = [next[j], next[i]];
        const otherZones = s.widgetOrder.filter((x) => { const ww = getWidget(x); return ww && ww.zone !== w.zone; });
        return { widgetOrder: [...otherZones, ...next] };
      }),
      resetHomeLayout: () => set({ hiddenWidgets: [], widgetOrder: [] }),
      setHomeEditMode: (open) => set({ editMode: open }),
      setAnalysisSymbol: (symbol, record) => set((state) => {
        if (!symbol) return { analysisSymbol: null, analysisRecord: null };
        const sym = symbol.trim().toUpperCase();
        if (!sym) return { analysisSymbol: null, analysisRecord: null };
        // 최근 본 종목 ring-buffer(중복 제거, 최신 앞, 최대 8) — descriptive 재진입용
        const recentSymbols = [sym, ...state.recentSymbols.filter((s) => s !== sym)].slice(0, 8);
        // 매번 새 객체라 같은 종목의 다른 계좌 행을 눌러도 상세가 그 계좌로 다시 맞춰진다.
        return { analysisSymbol: sym, recentSymbols, analysisRecord: record ? { symbol: sym, category: record.category, index: record.index } : null };
      }),
      setApiKey: (key) => set({ apiKey: key }),
      setAutoRefresh: (val) => set({ autoRefresh: val }),
      setRefreshInterval: (ms) => set({ refreshInterval: ms }),
      setLastUpdate: (time) => set({ lastUpdate: time }),
      setQuotesSettledAt: (time) => set({ quotesSettledAt: time }),
      setEditingCat: (cat, openAs) => set({ editingCat: cat, editingOpenAs: openAs ?? null }),
      setEditingIdx: (idx) => set({ editingIdx: idx }),
      setAlerts: (alerts) => set({ alerts }),
      setNetworkError: (err) => set({ networkError: err }),
      dismissAlert: (alertId) => {
        recordDismissal(alertId);
        set((state) => ({
          dismissedAlerts: [...state.dismissedAlerts, alertId],
        }));
      },
      dismissAllAlerts: () =>
        set((state) => {
          // 아직 해제되지 않은 알림 ID만 batch로 저장
          const existing = new Set(state.dismissedAlerts);
          const newlyDismissed = state.alerts.map(a => a.id).filter(id => !existing.has(id));
          // 학습: 각 타입별 해제 기록
          newlyDismissed.forEach(id => recordDismissal(id));
          return {
            dismissedAlerts: [...state.dismissedAlerts, ...newlyDismissed],
            lastDismissBatch: newlyDismissed,
          };
        }),

      undoDismissAll: () =>
        set((state) => {
          if (!state.lastDismissBatch.length) return state;
          const batch = new Set(state.lastDismissBatch);
          return {
            dismissedAlerts: state.dismissedAlerts.filter(id => !batch.has(id)),
            lastDismissBatch: [],
          };
        }),

      bumpSnoozeTick: () => set((state) => ({ snoozeTick: state.snoozeTick + 1 })),

      // --- Macro & cache ---
      updateMacroEntry: (key, val) =>
        set((state) => ({ macroData: { ...state.macroData, [key]: val } })),

      updateCandleCache: (symbol, val) =>
        set((state) => ({ candleCache: { ...state.candleCache, [symbol]: val } })),

      updateRawCandles: (symbol, val) =>
        set((state) => ({ rawCandles: { ...state.rawCandles, [symbol]: val } })),

      updateNewsCache: (market, items) =>
        set((state) => ({
          newsCache: { ...state.newsCache, [market]: items },
          newsCacheTimes: { ...state.newsCacheTimes, [market]: Date.now() },
        })),

      updateEventCache: (eventId, data) =>
        set((state) => ({ eventCache: { ...state.eventCache, [eventId]: data } })),

      updateEventCacheEntry: (eventId, symbol, data) =>
        set((state) => ({
          eventCache: {
            ...state.eventCache,
            [eventId]: {
              ...(state.eventCache[eventId] || {}),
              [symbol]: data,
            },
          },
        })),

      // --- Portfolio CRUD ---
      // Phase M-1.1 — (symbol, broker) 페어 중복 제어
      // 같은 broker에 같은 종목 추가 시 차단. 다른 broker는 허용 (분산 보유 지원).
      addStock: (category, stock) =>
        set((state) => {
          if (stock.guestWatch) {
            // 비로그인 관심 항목은 계정 기록에 섞지 않는다. 비로그인 화면의 되돌리기(Undo)만 이 길로 온다.
            if (category !== 'watching' || !isGuestState(state)) return state;
            if (state.stocks.watching.some(s => s.symbol.toUpperCase() === stock.symbol.toUpperCase())) return state;
            if (!addGuestWatchEntry({ symbol: stock.symbol, name: stock.name })) return state;
            return { stocks: { ...state.stocks, watching: [...state.stocks.watching, guestWatchStock({ symbol: stock.symbol.toUpperCase(), name: stock.name })] } };
          }
          const total = (state.stocks.investing?.length || 0) + (state.stocks.watching?.length || 0) + (state.stocks.sold?.length || 0);
          if (total >= 50) {
            if (typeof window !== 'undefined') alert('종목은 최대 50개까지 등록할 수 있어요.');
            return state;
          }
          // 같은 (symbol, broker) 페어가 같은 카테고리에 이미 있으면 차단
          const existing = (state.stocks[category] || []).find(s =>
            s.symbol.toUpperCase() === stock.symbol.toUpperCase() &&
            (s.broker || '') === (stock.broker || '')
          );
          if (existing) {
            if (typeof window !== 'undefined') {
              const where = stock.broker
                ? `${stock.broker}` // BROKER_LABELS는 broker 코드라 그대로 표시 (UI 측에서 라벨화 가능)
                : '미지정';
              alert(`이 종목은 이미 ${where}에 등록돼 있어요. 다른 증권사로 추가하려면 broker를 바꿔주세요.`);
            }
            return state;
          }
          if (!stock.demo) recordProDemandManagementAction();
          const updated = { ...state.stocks };
          updated[category] = [...updated[category], stock];
          return { stocks: updated };
        }),

      deleteStock: (category, idx) =>
        set((state) => {
          const existing = state.stocks[category]?.[idx];
          if (!existing) return state;
          if (existing.guestWatch) removeGuestWatchEntry(existing.symbol);
          else if (!existing.demo) recordProDemandManagementAction();
          const updated = { ...state.stocks };
          updated[category] = updated[category].filter((_, i) => i !== idx);
          return { stocks: updated };
        }),

      updateStock: (category, idx, data, destination) =>
        set((state) => {
          const existing = state.stocks[category]?.[idx];
          // 비로그인 관심 항목은 고칠 수 없다(매수 정보·메모·목표가는 로그인 후).
          if (!existing || existing.guestWatch) return state;
          if (!existing.demo) recordProDemandManagementAction();
          const updated = { ...state.stocks };
          const newStock = { ...updated[category][idx], ...data };
          updated[category] = updated[category].map((s, i) =>
            i === idx ? newStock : s
          );

          const hasPosition = (newStock.avgCost || 0) > 0 && (newStock.shares || 0) > 0;
          const positionChanged = Object.hasOwn(data, 'avgCost') || Object.hasOwn(data, 'shares');
          const target = destination ?? (positionChanged && hasPosition && category !== 'investing' ? 'investing'
            : positionChanged && !hasPosition && category === 'investing' ? 'watching' : category);
          if (target !== category) {
            updated[category] = updated[category].filter((_, i) => i !== idx);
            updated[target] = [...updated[target], newStock];
          }
          // A moved row must never leave the editor pointing at its former neighbour.
          const movedEditor = target !== category && state.editingCat === category && state.editingIdx === idx;
          return { stocks: updated, ...(movedEditor ? {editingCat: '' as const, editingIdx: -1} : {}) };
        }),

      moveStock: (fromCat, idx, toCat) =>
        set((state) => {
          const updated = { ...state.stocks };
          const stock = updated[fromCat][idx];
          if (!stock || stock.guestWatch || fromCat === toCat) return state;
          if (!stock.demo) recordProDemandManagementAction();
          updated[fromCat] = updated[fromCat].filter((_, i) => i !== idx);
          updated[toCat] = [...updated[toCat], stock];
          return { stocks: updated };
        }),

      commitPortfolioImport: (stocks, source, meta) => {
        const state = get();
        const checkpoint: PortfolioVersionEntry = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          source: source.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80) || '포트폴리오 가져오기',
          stocks: clonePortfolioStocks(state.stocks),
          kind: 'import',
          summary: meta ? { ...meta.summary } : emptyReconciliationSummary(),
          changes: meta?.changes.map((change) => ({
            ...change,
            fields: change.fields.map((field) => ({ ...field })),
          })) ?? [],
          excludedCount: Math.max(0, meta?.excludedCount || 0),
        };
        recordProDemandManagementAction();
        set({
          stocks: clonePortfolioStocks(stocks),
          lastImportCheckpoint: checkpoint,
          portfolioImportHistory: prependPortfolioVersion(
            state.portfolioImportHistory,
            checkpoint,
          ),
        });
        return checkpoint.id;
      },

      restoreLastPortfolioImport: (checkpointId) => {
        const checkpoint = get().lastImportCheckpoint;
        if (!checkpoint || checkpoint.id !== checkpointId) return false;
        return get().restorePortfolioVersion(checkpointId);
      },

      restorePortfolioVersion: (versionId) => {
        const state = get();
        const historyTarget = state.portfolioImportHistory.find((entry) => entry.id === versionId);
        const legacyTarget = state.lastImportCheckpoint?.id === versionId
          ? state.lastImportCheckpoint
          : null;
        const target = historyTarget || legacyTarget;
        if (!target) return false;

        const restoredAt = new Date().toISOString();
        const undoPoint: PortfolioVersionEntry = {
          id: crypto.randomUUID(),
          createdAt: restoredAt,
          source: `복원 전 · ${target.source}`.slice(0, 80),
          stocks: clonePortfolioStocks(state.stocks),
          kind: 'restore',
          summary: emptyReconciliationSummary(),
          changes: [],
          excludedCount: 0,
        };
        const markedHistory = state.portfolioImportHistory.map((entry) =>
          entry.id === versionId ? { ...entry, restoredAt } : entry);

        recordProDemandManagementAction();
        set({
          stocks: clonePortfolioStocks(target.stocks),
          lastImportCheckpoint: undoPoint,
          portfolioImportHistory: prependPortfolioVersion(markedHistory, undoPoint),
        });
        return true;
      },

      restorePortfolioBackup: (backup) => {
        const state = get();
        const createdAt = new Date().toISOString();
        const undoPoint: PortfolioVersionEntry = {
          id: crypto.randomUUID(),
          createdAt,
          source: 'JSON 복원 전 현재 기록',
          stocks: clonePortfolioStocks(state.stocks),
          kind: 'restore',
          summary: emptyReconciliationSummary(),
          changes: [],
          excludedCount: 0,
        };
        const combinedHistory = normalizePortfolioVersions([
          ...state.portfolioImportHistory,
          ...backup.history,
        ].sort((left, right) => right.createdAt.localeCompare(left.createdAt)));

        recordProDemandManagementAction();
        set({
          stocks: clonePortfolioStocks(backup.stocks),
          // 기록 복원은 기존 장기 이력을 삭제하지 않고 날짜별로 합친다.
          dailySnapshots: pruneForLongTerm([
            ...backup.snapshots,
            ...state.dailySnapshots,
          ]),
          lastImportCheckpoint: undoPoint,
          portfolioImportHistory: prependPortfolioVersion(
            combinedHistory,
            undoPoint,
          ),
        });
      },

      loadPortfolio: () => {
        const state = get();

        const stocks = { ...state.stocks };
        let needsSave = false;

        // Migrate from old short/long/watch to new categories
        const anyObj = stocks as Record<string, StockItem[]>;
        if (anyObj['short'] || anyObj['long'] || anyObj['watch']) {
          const oldInvesting = [...(anyObj['short'] || []), ...(anyObj['long'] || [])];
          const oldWatching = anyObj['watch'] || [];
          if (!stocks.investing) stocks.investing = [];
          if (!stocks.watching) stocks.watching = [];
          if (!stocks.sold) stocks.sold = [];
          if (oldInvesting.length && !stocks.investing.length) {
            stocks.investing = oldInvesting;
            needsSave = true;
          }
          if (oldWatching.length && !stocks.watching.length) {
            stocks.watching = oldWatching;
            needsSave = true;
          }
          delete anyObj['short'];
          delete anyObj['long'];
          delete anyObj['watch'];
        }

        // Ensure all categories exist
        if (!stocks.investing) { stocks.investing = []; needsSave = true; }
        if (!stocks.watching) { stocks.watching = []; needsSave = true; }
        if (!stocks.sold) { stocks.sold = []; needsSave = true; }

        for (const c of ['investing', 'watching', 'sold'] as StockCategoryKey[]) {
          for (const st of stocks[c]) {
            if (st.avgCost === undefined) { st.avgCost = 0; needsSave = true; }
            if (st.shares === undefined) { st.shares = 0; needsSave = true; }
            if (st.targetReturn === undefined) { st.targetReturn = 0; needsSave = true; }
          }
        }
        if (needsSave) set({ stocks });
      },

      savePortfolio: () => {
        // persist middleware handles this automatically
      },

      addCustomEvent: (event) =>
        set((state) => ({
          customEvents: [...state.customEvents, event],
        })),

      deleteCustomEvent: (id) => {
        const state = get();
        const removed = state.customEvents.find(e => e.id === id) || null;
        if (!removed) return null;
        // 캐시도 함께 제거 (되돌릴 땐 어차피 재계산)
        const nextCache = { ...state.eventCache };
        delete nextCache[id];
        set({
          customEvents: state.customEvents.filter(e => e.id !== id),
          eventCache: nextCache,
        });
        return removed;
      },

      restoreCustomEvent: (event) =>
        set((state) => ({
          customEvents: [...state.customEvents, event],
        })),

      setInvestorType: (type) => set({
        investorType: type,
        investorTypeSetAt: get().investorTypeSetAt || new Date().toISOString(),
      }),

      recordDailySnapshot: () => {
        const state = get();
        if (!needsNewSnapshot(state.dailySnapshots)) return;

        // 게스트 데모(demo:true)는 스냅샷에서 원천 제외 — 스냅샷엔 demo 플래그가 없어 사후 식별/정화 불가하므로
        // 생성 시점 차단이 유일한 안전 지점. 이게 빠지면 데모가 dailySnapshots→localStorage persist→로그인 시 서버 누출.
        const investing = (state.stocks.investing || []).filter(isRegisteredHolding);
        if (investing.length === 0) return;

        // 홈과 같은 계산. 평가액은 모든 보유 종목의 시세(필요하면 실제 환율 포함)가 있을 때만 그날의 값으로 잠근다.
        // 원금은 매수가·미국 주식의 매수 환율이 모두 있을 때만 기록한다. 하나라도 비면 평가액만 남기고
        // 원금은 '모름'(costKnown false, 0원)으로 둔다 — 현재 환율로 채운 원금을 영구 기록에 남기지 않는다.
        const fx = resolveUsdKrwState(state.macroData);
        const totals = holdingTotals(investing, state.macroData, 'KRW', fx);
        if (totals.value === null) return;
        const costKnown = totals.cost !== null;
        const totalCostKrw = totals.cost ?? 0;

        const stocksSnap = investing.map(s => ({
          symbol: s.symbol,
          currency: s.currency,
          avgCost: s.avgCost,
          shares: s.shares,
          currentPrice: holdingPrice(s.symbol, state.macroData) ?? 0,
          purchaseRate: s.purchaseRate,
        }));

        const snap: DailySnapshot = {
          date: getTodayKST(),
          capturedAt: new Date().toISOString(),
          schemaVersion: 2,
          valuationCurrency: 'KRW',
          ...(!fx.stale ? { usdKrw: fx.rate } : {}),
          totalValue: totals.value,
          totalCost: totalCostKrw,
          totalValueKrw: totals.value,
          totalCostKrw,
          ...(costKnown ? {} : { costKnown: false }),
          valueScope: 'all-holdings',
          stocks: stocksSnap,
        };

        set({ dailySnapshots: pruneForLongTerm([...state.dailySnapshots, snap]) });
      },

      // --- Sync ---
      setStocksFromDB: (stocks) => set({ stocks }),
      setSnapshotsFromDB: (snapshots) => set({ dailySnapshots: snapshots }),
      setPortfolioHistoryFromDB: (history) => set({
        portfolioImportHistory: normalizePortfolioVersions(history),
      }),
      dbPortfolioStatus: 'unknown',
      setDbPortfolioStatus: (s) => set({ dbPortfolioStatus: s }),
      portfolioSyncStatus: 'idle',
      setPortfolioSyncStatus: (s) => set({ portfolioSyncStatus: s }),
      portfolioCloudLoadStatus: 'guest',
      setPortfolioCloudLoadStatus: (s) => set({ portfolioCloudLoadStatus: s }),

      resetPortfolio: () => set({
        portfolioOwnerId: null,
        portfolioProtectionStatus: 'legacy',
        recentSymbols: [],
        analysisSymbol: null,
        analysisRecord: null,
        currentSection: 'portfolio',
        stocks: { investing: [], watching: [], sold: [] },
        macroData: {},
        candleCache: {},
        rawCandles: {},
        newsCache: {},
        newsCacheTimes: {},
        eventCache: {},
        alerts: [],
        dismissedAlerts: [],
        lastDismissBatch: [],
        lastUpdate: null,
        // 사용자별 데이터 — 계정 전환/로그아웃 시 반드시 초기화
        investorType: DEFAULT_INVESTOR_TYPE,
        investorTypeSetAt: null,
        dailySnapshots: [],
        lastImportCheckpoint: null,
        portfolioImportHistory: [],
        customEvents: [],
        menuFavorites: [],
        hiddenWidgets: [],
        widgetOrder: [],
        dbPortfolioStatus: 'unknown',
        portfolioSyncStatus: 'idle',
        portfolioCloudLoadStatus: 'guest',
      }),

      // 게스트 체험 데모 — 빈 포트폴리오에만 샘플 보유 주입(demo:true). partialize 제외=세션 한정, stripDemoStocks=서버 미동기화.
      loadGuestDemo: () => set((state) => {
        // 비로그인 관심 종목은 보유가 아니므로 체험 샘플을 막지 않는다(서로 다른 표시로 섞이지 않음).
        const hasReal = state.stocks.investing.some(s => !s.demo && !s.guestWatch)
          || state.stocks.watching.some(s => !s.demo && !s.guestWatch)
          || state.stocks.sold.some(s => !s.demo && !s.guestWatch);
        if (hasReal) return {};
        return { stocks: { ...state.stocks, investing: GUEST_DEMO_STOCKS.map(s => ({ ...s })) } };
      }),
      clearGuestDemo: () => set((state) => ({
        stocks: {
          investing: state.stocks.investing.filter(s => !s.demo),
          watching: state.stocks.watching.filter(s => !s.demo),
          sold: state.stocks.sold.filter(s => !s.demo),
        },
      })),

      addGuestWatch: (entry) => {
        const state = get();
        if (!isGuestState(state)) return 'not-guest';
        const symbol = entry.symbol.trim().toUpperCase();
        if (!symbol) return 'storage-error';
        if (state.stocks.watching.some(s => s.symbol.toUpperCase() === symbol)) return 'exists';
        if (readGuestWatchlist().length >= GUEST_WATCHLIST_LIMIT
          || state.stocks.watching.filter(s => s.guestWatch).length >= GUEST_WATCHLIST_LIMIT) return 'full';
        if (!addGuestWatchEntry({ symbol, name: entry.name })) return 'storage-error';
        set((current) => ({
          stocks: { ...current.stocks, watching: [...current.stocks.watching, guestWatchStock({ symbol, name: entry.name?.trim() || undefined })] },
        }));
        return 'added';
      },
      hydrateGuestWatchlist: () => set((state) => {
        if (!isGuestState(state)) return {};
        const watching = state.stocks.watching.filter(s => !s.guestWatch);
        const have = new Set(watching.map(s => s.symbol.toUpperCase()));
        const guest = readGuestWatchlist().filter(entry => !have.has(entry.symbol)).map(guestWatchStock);
        return { stocks: { ...state.stocks, watching: [...watching, ...guest] } };
      }),
      clearGuestWatchView: () => set((state) => {
        if (!state.stocks.investing.some(s => s.guestWatch)
          && !state.stocks.watching.some(s => s.guestWatch)
          && !state.stocks.sold.some(s => s.guestWatch)) return {};
        return {
          stocks: {
            investing: state.stocks.investing.filter(s => !s.guestWatch),
            watching: state.stocks.watching.filter(s => !s.guestWatch),
            sold: state.stocks.sold.filter(s => !s.guestWatch),
          },
        };
      }),

      // --- Helpers ---
      getAllSymbols: () => {
        const state = get();
        const s = new Set<string>();
        for (const c of ['investing', 'watching', 'sold'] as StockCategoryKey[]) {
          if (state.stocks[c]) {
            for (const st of state.stocks[c]) s.add(st.symbol);
          }
        }
        return [...s];
      },

      getAllEvents: () => {
        const state = get();
        return [...PRESET_EVENTS, ...state.customEvents];
      },
    }),
    {
      name: 'solb-portfolio-storage',
      // 정합성 결함 L3-data: localStorage quota 초과 silent fail 방지
      // setItem 실패 시 (QuotaExceededError 등) 콘솔 경고 + 가장 오래된 dailySnapshots부터 trim 시도
      storage: createJSONStorage(() => ({
        getItem: (name: string) => {
          try { return readPortfolioWithUiPreferences(localStorage.getItem(name), localStorage); } catch { return null; }
        },
        setItem: (name: string, value: string) => {
          // This boundary is BEFORE legacy quota retries, which also write raw
          // JSON. A protected account never falls through to those retries.
          try { if (routeProtectedPortfolioPersistence(value, localStorage)) return; }
          catch { notifyLocalRecordStorage('failed'); return; }
          try {
            localStorage.setItem(name, value);
          } catch (e) {
            const err = e as Error;
            const isQuota =
              err.name === 'QuotaExceededError' ||
              /quota/i.test(err.message || '');
            console.warn('[persist] localStorage 저장 실패:', err.name || err.message);
            if (isQuota) {
              try {
                // 1차 정리: 오래된 macro/quote 캐시 제거 (가장 큰 비용)
                localStorage.removeItem('solb_quote_cache');
                localStorage.removeItem('solb_macro_cache');
                localStorage.setItem(name, value);
                console.info('[persist] 캐시 정리 후 저장 성공');
                return;
              } catch {
                // 2차 정리: 오래된 복구 기록부터 절반으로 trim 후 재시도
                try {
                  const parsed = JSON.parse(value);
                  if (Array.isArray(parsed?.state?.portfolioImportHistory)
                    && parsed.state.portfolioImportHistory.length > 1) {
                    const history = parsed.state.portfolioImportHistory;
                    parsed.state.portfolioImportHistory = history.slice(
                      0,
                      Math.max(1, Math.ceil(history.length / 2)),
                    );
                    localStorage.setItem(name, JSON.stringify(parsed));
                    console.warn('[persist] 오래된 복구 기록 trim 후 저장 성공');
                    notifyLocalRecordStorage('history-pruned');
                    return;
                  }
                } catch { /* 다음 정리 단계로 진행 */ }

                // 3차 정리: dailySnapshots 절반으로 trim 후 재시도
                try {
                  const parsed = JSON.parse(value);
                  if (Array.isArray(parsed?.state?.dailySnapshots)) {
                    const arr = parsed.state.dailySnapshots;
                    parsed.state.dailySnapshots = arr.slice(Math.floor(arr.length / 2));
                    localStorage.setItem(name, JSON.stringify(parsed));
                    console.warn('[persist] dailySnapshots 절반 trim 후 저장 성공');
                    notifyLocalRecordStorage('snapshots-pruned');
                    return;
                  }
                } catch { /* 마지막 시도도 실패 */ }
                console.error('[persist] 저장 불가 — 스토리지 가득 참. 데이터 손실 위험.');
                notifyLocalRecordStorage('failed');
              }
            }
          }
        },
        removeItem: (name: string) => {
          try { localStorage.removeItem(name); } catch { /* ignore */ }
        },
      })),
      // 정합성 결함 H1-data: 스키마 변경 시 데이터 손상 방지
      // 향후 필드 추가/제거 시 version 올리고 migrate 처리. 호환 깨질 때만 olderToNewer.
      version: 3,
      migrate: (persistedState: unknown, version: number) => {
        if (!persistedState || typeof persistedState !== 'object') {
          return persistedState as Record<string, unknown>;
        }
        let s = persistedState as Record<string, unknown>;

        // v0(version 미지정) → v2: 기존 데이터 호환 유지
        if (version < 2) {
          // v0에선 short/long/watch 카테고리도 있었음 — loadPortfolio()가 마이그레이션 담당
          // dailySnapshots/investorType 같은 신규 필드는 undefined → 초기값 유지
          s = {
            ...s,
            // 안전 fallback
            dailySnapshots: Array.isArray(s.dailySnapshots) ? s.dailySnapshots : [],
            customEvents: Array.isArray(s.customEvents) ? s.customEvents : [],
            portfolioImportHistory: normalizePortfolioVersions(s.portfolioImportHistory),
          };
        }

        // v2 → v3: 예전 /api/ws-token이 모든 방문자에게 뿌린 Finnhub 키가 브라우저에
        // 남아 있다. 더 이상 클라이언트에서 쓰지 않으므로 기존 저장분을 지운다.
        if (version < 3) {
          s = { ...s, apiKey: '' };
        }

        return s;
      },
      partialize: (state) => ({
        portfolioOwnerId: state.portfolioOwnerId,
        // demo:true(게스트 체험 샘플)는 persist 제외 → localStorage 미저장(세션 한정, 리로드 시 소멸).
        // guestWatch:true(비로그인 관심)도 계정 저장소에 넣지 않는다 — 별도 키(guestWatchlist)에만 보관.
        stocks: {
          investing: state.stocks.investing.filter(s => !s.demo && !s.guestWatch),
          watching: state.stocks.watching.filter(s => !s.demo && !s.guestWatch),
          sold: state.stocks.sold.filter(s => !s.demo && !s.guestWatch),
        },
        recentSymbols: state.recentSymbols,
        currency: state.currency,
        darkMode: state.darkMode,
        darkModeChosen: state.darkModeChosen,
        // apiKey는 persist 제외 — 외부 API 키를 브라우저 저장소에 남기지 않는다.
        // 실시간 WebSocket 토큰은 useRealtimePrice가 세션마다 지연 요청해 메모리에서만 쓴다.
        autoRefresh: state.autoRefresh,
        refreshInterval: state.refreshInterval,
        customEvents: state.customEvents,
        dailySnapshots: state.dailySnapshots,
        lastImportCheckpoint: state.lastImportCheckpoint,
        portfolioImportHistory: state.portfolioImportHistory,
        investorType: state.investorType,
        investorTypeSetAt: state.investorTypeSetAt,
        menuFavorites: state.menuFavorites,
        hiddenWidgets: state.hiddenWidgets,
        widgetOrder: state.widgetOrder,
        // editMode는 transient(partialize 제외) · eventCache 제외(basePrices 변경 시 자동 재계산)
      }),
    }
  )
);

// Re-export STOCK_KR so it can be mutated (for dynamic additions)
export { STOCK_KR };
