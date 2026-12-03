import {
  BROKER_LABELS,
  type Broker,
  type PortfolioStocks,
  type StockNote,
} from '@/config/constants';
import {
  applyPortfolioReconciliation,
  clonePortfolioStocks,
  reconcilePortfolioImport,
  type ImportHoldingDraft,
  type ImportHoldingExtra,
  type ReconciliationRow,
  type ReconciliationSummary,
} from '@/lib/portfolioReconciliation';
import { getStockIdentityKey } from '@/utils/stockCurrency';

export type CsvTargetCategory = 'investing' | 'watching';

export interface PortfolioCsvRow {
  rowNumber: number;
  draft: ImportHoldingDraft;
  broker: Broker | '';
  category: CsvTargetCategory | null;
}

export interface PortfolioCsvIssue {
  rowNumber?: number;
  message: string;
}

export interface PortfolioCsvParseResult {
  rows: PortfolioCsvRow[];
  issues: PortfolioCsvIssue[];
  skippedSold: number;
  /** 가져오기 전에 알려줄 점: 이 파일로 옮겨지지 않는 내용 */
  notCarried: string[];
}

export interface PortfolioCsvReconciliationRow extends ReconciliationRow {
  csvRowNumber: number;
  broker: Broker | '';
  targetCategory: CsvTargetCategory;
}

export interface PortfolioCsvApplyResult {
  stocks: PortfolioStocks;
  summary: ReconciliationSummary;
}

const MAX_IMPORT_ROWS = 100;

const HEADER_ALIASES = {
  category: ['구분', '상태', 'category'],
  symbol: ['종목코드', '종목코드티커', '티커', 'symbol', 'ticker'],
  name: ['종목명', '이름', 'name'],
  broker: ['증권사', '계좌', 'broker'],
  shares: ['수량', '보유수량', '주식수', 'shares', 'quantity', 'qty'],
  avgCost: ['평균단가', '평균매수가', '평단가', '평단', 'avgcost', 'averagecost'],
  currency: ['평균단가통화', '통화', 'currency'],
  purchaseRate: ['매수시환율', '매수환율', 'purchaserate', 'fxrate'],
  targetReturn: ['사용자설정목표수익률', '목표수익률', 'targetreturn'],
  notes: ['메모', 'memo', 'notes'],
  extra: ['주비데이터', 'joobidata'],
} as const;

type HeaderKey = keyof typeof HEADER_ALIASES;

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, '');
}

function parseCsvTable(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }

  if (quoted) {
    throw new Error('따옴표가 닫히지 않은 셀이 있어요.');
  }

  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

function findHeaderIndexes(headers: string[]): Partial<Record<HeaderKey, number>> {
  const normalizedHeaders = headers.map(normalizeHeader);
  const indexes: Partial<Record<HeaderKey, number>> = {};

  (Object.keys(HEADER_ALIASES) as HeaderKey[]).forEach((key) => {
    const aliases = new Set(HEADER_ALIASES[key].map(normalizeHeader));
    const index = normalizedHeaders.findIndex((header) => aliases.has(header));
    if (index >= 0) indexes[key] = index;
  });

  return indexes;
}

function readCell(row: string[], index: number | undefined): string {
  return index == null ? '' : (row[index] || '').trim();
}

function parseNonNegativeNumber(value: string): number | null | 'invalid' {
  if (!value.trim()) return null;
  const normalized = value
    .trim()
    .replace(/[,\s]/g, '')
    .replace(/^[₩$]/, '')
    .replace(/[원주]$/, '');
  if (!normalized) return null;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return 'invalid';
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return parsed;
}

function parseCategory(value: string): CsvTargetCategory | 'sold' | 'invalid' | null {
  const normalized = normalizeHeader(value);
  if (!normalized) return null;
  if (['보유', '투자중', '투자', 'investing', 'holding', 'holdings'].includes(normalized)) {
    return 'investing';
  }
  if (['관심', '관심종목', 'watching', 'watchlist'].includes(normalized)) {
    return 'watching';
  }
  if (['정리', '매도', '매도완료', 'sold', 'closed'].includes(normalized)) {
    return 'sold';
  }
  return 'invalid';
}

const BROKER_BY_NAME = new Map<string, Broker>(
  (Object.entries(BROKER_LABELS) as [Broker, string][])
    .flatMap(([broker, label]) => [
      [normalizeHeader(broker), broker] as const,
      [normalizeHeader(label), broker] as const,
      [normalizeHeader(label.replace('증권', '')), broker] as const,
    ]),
);

function parseBroker(value: string): Broker | '' | 'invalid' {
  const normalized = normalizeHeader(value);
  if (!normalized) return '';
  return BROKER_BY_NAME.get(normalized) || 'invalid';
}

function parseCurrencyCell(value: string): 'KRW' | 'USD' | null {
  const normalized = normalizeHeader(value);
  if (['krw', '원', '원화'].includes(normalized)) return 'KRW';
  if (['usd', '달러', '$', '미국달러'].includes(normalized)) return 'USD';
  return null;
}

const MAX_NOTES = 200;
const MAX_NOTE_TEXT = 2000;

function validNote(value: unknown): StockNote | null {
  if (!value || typeof value !== 'object') return null;
  const note = value as Partial<StockNote>;
  if (typeof note.date !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(note.date) || note.date.length > 64) return null;
  if (typeof note.text !== 'string' || !note.text.trim()) return null;
  const emoji = typeof note.emoji === 'string' && note.emoji.length <= 16 ? note.emoji : '';
  return { date: note.date, emoji, text: note.text.slice(0, MAX_NOTE_TEXT) };
}

/** 예전 CSV의 읽는 메모 열('날짜 이모지 내용 | …')을 되살린다. 형식이 다르면 내용만 오늘 날짜로 남긴다. */
function parseReadableNotes(value: string, importedAt: string): StockNote[] {
  if (!value.trim()) return [];
  return value.split(' | ').flatMap((segment, index) => {
    const trimmed = segment.trim();
    if (!trimmed) return [];
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2}\S*)\s+(\S*)\s+([\s\S]+)$/);
    if (match) return [{ date: match[1], emoji: match[2].length <= 16 ? match[2] : '', text: match[3].slice(0, MAX_NOTE_TEXT) }];
    return [{ date: `${importedAt}_csv${index}`, emoji: '', text: trimmed.slice(0, MAX_NOTE_TEXT) }];
  }).slice(0, MAX_NOTES);
}

const positiveNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

/** '주비데이터' 열(JSON). 알 수 없는 항목·이상한 값은 버린다. */
function parseExtraData(value: string): { extra: ImportHoldingExtra; currency?: 'KRW' | 'USD' } | 'invalid' | null {
  if (!value.trim()) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(value.trim().replace(/^'/, '')); } catch { return 'invalid'; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'invalid';
  const raw = parsed as Record<string, unknown>;
  const extra: ImportHoldingExtra = {};
  for (const field of ['targetSell', 'targetProfitUSD', 'targetProfitKRW', 'stopLoss', 'stopLossPct', 'weight', 'buyBelow'] as const) {
    const number = positiveNumber(raw[field]);
    if (number !== undefined) extra[field] = number;
  }
  if (typeof raw.purchaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.purchaseDate)) extra.purchaseDate = raw.purchaseDate;
  if (Array.isArray(raw.buyZones)) {
    const zones = raw.buyZones.map(positiveNumber).filter((zone): zone is number => zone !== undefined).slice(0, 20);
    if (zones.length) extra.buyZones = zones;
  }
  if (Array.isArray(raw.notes)) {
    const notes = raw.notes.map(validNote).filter((note): note is StockNote => note !== null).slice(0, MAX_NOTES);
    if (notes.length) extra.notes = notes;
  }
  const currency = raw.currency === 'KRW' || raw.currency === 'USD' ? raw.currency : undefined;
  return { extra, currency };
}

function inferCurrency(symbol: string): 'KRW' | 'USD' {
  return /^\d{6}(?:\.(?:KS|KQ))?$/i.test(symbol) ? 'KRW' : 'USD';
}

function normalizeSymbol(value: string): string {
  const trimmed = value.trim();
  const withoutFormulaEscape = trimmed.startsWith("'") ? trimmed.slice(1) : trimmed;
  return withoutFormulaEscape.replace(/\s/g, '').toUpperCase();
}

export function parsePortfolioImportCsv(source: string): PortfolioCsvParseResult {
  const table = parseCsvTable(source.replace(/^\uFEFF/, ''));
  if (table.length === 0) throw new Error('CSV 파일이 비어 있어요.');

  const indexes = findHeaderIndexes(table[0]);
  if (indexes.symbol == null || indexes.shares == null || indexes.avgCost == null) {
    throw new Error('종목코드, 수량, 평균단가 열이 필요해요.');
  }

  const dataRows = table.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`한 번에 최대 ${MAX_IMPORT_ROWS}개 종목까지 가져올 수 있어요.`);
  }

  const rows: PortfolioCsvRow[] = [];
  const issues: PortfolioCsvIssue[] = [];
  let skippedSold = 0;
  const importedAt = new Date().toISOString();

  dataRows.forEach((row, dataIndex) => {
    const rowNumber = dataIndex + 2;
    const symbol = normalizeSymbol(readCell(row, indexes.symbol));
    const rawShares = readCell(row, indexes.shares);
    const rawAvgCost = readCell(row, indexes.avgCost);
    const shares = parseNonNegativeNumber(rawShares);
    const avgCost = parseNonNegativeNumber(rawAvgCost);
    const category = parseCategory(readCell(row, indexes.category));
    const broker = parseBroker(readCell(row, indexes.broker));

    if (!/^[A-Z0-9][A-Z0-9.^-]{0,19}$/.test(symbol)) {
      issues.push({ rowNumber, message: '종목코드 형식을 확인할 수 없어 제외했어요.' });
      return;
    }
    if (shares === 'invalid' || avgCost === 'invalid') {
      issues.push({ rowNumber, message: '수량 또는 평균단가가 올바른 숫자가 아니어서 제외했어요.' });
      return;
    }
    if (category === 'invalid') {
      issues.push({ rowNumber, message: '구분 값이 보유·관심·정리 중 하나가 아니어서 제외했어요.' });
      return;
    }
    if (category === 'sold') {
      skippedSold += 1;
      issues.push({ rowNumber, message: '정리 종목은 실수로 재등록되지 않도록 제외했어요.' });
      return;
    }

    const resolvedBroker: Broker | '' = broker === 'invalid' ? '' : broker;
    if (broker === 'invalid') {
      issues.push({ rowNumber, message: '증권사를 인식하지 못했어요. 아래에서 증권사를 선택해주세요.' });
    }

    // 주비가 내보낸 나머지 항목. 손상됐으면 그 열만 빼고 수량·평단은 그대로 가져온다.
    const extraData = parseExtraData(readCell(row, indexes.extra));
    if (extraData === 'invalid') {
      issues.push({ rowNumber, message: '주비데이터 열을 읽지 못해 목표가·손절·메모 같은 추가 정보는 빼고 가져와요.' });
    }
    const extra: ImportHoldingExtra = extraData && extraData !== 'invalid' ? { ...extraData.extra } : {};

    const rawRate = readCell(row, indexes.purchaseRate);
    const purchaseRate = parseNonNegativeNumber(rawRate);
    if (purchaseRate === 'invalid' || (typeof purchaseRate === 'number' && purchaseRate >= 100_000)) {
      issues.push({ rowNumber, message: '매수 시 환율이 올바른 숫자가 아니어서 빼고 가져와요. 종목 수정에서 다시 입력할 수 있어요.' });
    } else if (typeof purchaseRate === 'number' && purchaseRate > 0) {
      extra.purchaseRate = purchaseRate;
    }

    const rawTarget = readCell(row, indexes.targetReturn);
    const targetReturn = parseNonNegativeNumber(rawTarget);
    if (targetReturn === 'invalid' || (typeof targetReturn === 'number' && targetReturn > 10_000)) {
      issues.push({ rowNumber, message: '목표 수익률이 올바른 숫자가 아니어서 기본값으로 가져와요.' });
    } else if (typeof targetReturn === 'number') {
      extra.targetReturn = targetReturn;
    }

    if (!extra.notes) {
      const notes = parseReadableNotes(readCell(row, indexes.notes), importedAt);
      if (notes.length) extra.notes = notes;
    }

    const currency = parseCurrencyCell(readCell(row, indexes.currency))
      ?? (extraData && extraData !== 'invalid' ? extraData.currency : undefined)
      ?? inferCurrency(symbol);

    rows.push({
      rowNumber,
      broker: resolvedBroker,
      category,
      draft: {
        symbol,
        name: readCell(row, indexes.name) || undefined,
        shares,
        avgCost,
        currency,
        ...(Object.keys(extra).length ? { extra } : {}),
      },
    });
  });

  if (rows.length === 0) {
    throw new Error(issues[0]?.message || '가져올 수 있는 종목이 없어요.');
  }

  return { rows, issues, skippedSold, notCarried: notCarriedNotice(indexes, rows) };
}

/**
 * 가져오기 전에 알려줄 점. 파일에 없는 열과 CSV가 원래 담지 않는 기록을 구분해 말한다.
 */
function notCarriedNotice(indexes: Partial<Record<HeaderKey, number>>, rows: PortfolioCsvRow[]): string[] {
  const notes: string[] = [];
  const hasUs = rows.some(row => row.draft.currency === 'USD' && !/^\d{6}/.test(row.draft.symbol));
  if (indexes.purchaseRate == null && hasUs) {
    notes.push('파일에 매수 시 환율 열이 없어요. 미국 종목의 원화 손익은 종목 수정에서 매수 환율을 넣어야 계산돼요.');
  }
  if (indexes.targetReturn == null) notes.push('파일에 목표 수익률 열이 없어 새 종목은 기본값(10%)으로 들어가요.');
  if (indexes.extra == null && indexes.notes == null) notes.push('메모·목표가·손절가는 이 파일에 없어 옮겨지지 않아요.');
  else if (indexes.extra == null) notes.push('목표가·손절가·관심 매수가는 이 파일에 없어 옮겨지지 않아요. 메모는 내용만 옮겨져요.');
  notes.push('이미 있는 종목은 수량·평균단가만 바꾸고, 환율·목표·메모는 그대로 둬요.');
  notes.push('정리(매도 완료) 종목, 일별 기록, 대화·알림 설정은 CSV로 옮겨지지 않아요. 전체를 옮기려면 JSON 백업을 써주세요.');
  return notes;
}

interface ResolvedCsvContext {
  broker: Broker | '';
  targetCategory: CsvTargetCategory;
}

function resolveContext(
  row: PortfolioCsvRow,
  fallbackBroker: Broker | '',
  fallbackCategory: CsvTargetCategory,
): ResolvedCsvContext {
  return {
    broker: row.broker || fallbackBroker,
    targetCategory: row.category || fallbackCategory,
  };
}

function contextKey(context: ResolvedCsvContext): string {
  return `${context.broker || 'unknown'}::${context.targetCategory}`;
}

export function reconcilePortfolioCsvImport(
  csvRows: PortfolioCsvRow[],
  stocks: PortfolioStocks,
  fallbackBroker: Broker | '',
  fallbackCategory: CsvTargetCategory = 'investing',
): PortfolioCsvReconciliationRow[] {
  const groups = new Map<string, Array<{ csvRow: PortfolioCsvRow; inputIndex: number; context: ResolvedCsvContext }>>();
  const identityCounts = new Map<string, number>();

  csvRows.forEach((csvRow, inputIndex) => {
    const context = resolveContext(csvRow, fallbackBroker, fallbackCategory);
    const key = contextKey(context);
    const group = groups.get(key) || [];
    group.push({ csvRow, inputIndex, context });
    groups.set(key, group);
    const identity = `${getStockIdentityKey(csvRow.draft.symbol)}::${context.broker || 'unknown'}`;
    identityCounts.set(identity, (identityCounts.get(identity) || 0) + 1);
  });

  const reconciled: PortfolioCsvReconciliationRow[] = [];
  groups.forEach((group) => {
    const { broker, targetCategory } = group[0].context;
    const rows = reconcilePortfolioImport(
      group.map(({ csvRow }) => csvRow.draft),
      stocks,
      broker,
      targetCategory,
    );
    rows.forEach((row, groupIndex) => {
      const source = group[groupIndex];
      reconciled.push({
        ...row,
        inputIndex: source.inputIndex,
        csvRowNumber: source.csvRow.rowNumber,
        broker,
        targetCategory,
      });
    });
  });

  return reconciled
    .map((row) => {
      const identity = `${getStockIdentityKey(row.draft.symbol)}::${row.broker || 'unknown'}`;
      if ((identityCounts.get(identity) || 0) <= 1) return row;
      return {
        ...row,
        status: 'needs_review' as const,
        reason: 'duplicate_in_upload' as const,
        match: undefined,
        changes: [],
      };
    })
    .sort((left, right) => left.inputIndex - right.inputIndex);
}

export function applyPortfolioCsvImport(
  stocks: PortfolioStocks,
  rows: PortfolioCsvReconciliationRow[],
  selectedInputIndices: ReadonlySet<number>,
  maxHoldings = 50,
): PortfolioCsvApplyResult {
  let next = clonePortfolioStocks(stocks);
  const summary: ReconciliationSummary = {
    added: 0,
    updated: 0,
    unchanged: 0,
    needsReview: 0,
    skippedLimit: 0,
  };
  const groups = new Map<string, PortfolioCsvReconciliationRow[]>();

  rows.forEach((row) => {
    const key = contextKey({ broker: row.broker, targetCategory: row.targetCategory });
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  });

  groups.forEach((group) => {
    const { broker, targetCategory } = group[0];
    const result = applyPortfolioReconciliation(
      next,
      group,
      selectedInputIndices,
      broker,
      targetCategory,
      maxHoldings,
    );
    next = result.stocks;
    summary.added += result.summary.added;
    summary.updated += result.summary.updated;
    summary.unchanged += result.summary.unchanged;
    summary.needsReview += result.summary.needsReview;
    summary.skippedLimit += result.summary.skippedLimit;
  });

  return { stocks: next, summary };
}

export function buildPortfolioImportTemplateCsv(): string {
  return '\uFEFF"구분","종목코드","종목명","증권사","수량","평균단가"\r\n';
}
