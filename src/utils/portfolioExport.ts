import {
  BROKER_LABELS,
  type PortfolioStocks,
  type StockCategory,
  type StockItem,
} from '@/config/constants';
import {
  normalizePortfolioSyncPayload,
  type PortfolioSyncPayload,
} from '@/lib/portfolioSyncOutbox';
import type { PortfolioVersionEntry } from '@/lib/portfolioReconciliation';
import { pruneForLongTerm, type DailySnapshot } from '@/utils/dailySnapshot';
import { getStockCurrency } from '@/utils/stockCurrency';

const CATEGORY_LABELS: Record<Exclude<StockCategory, 'all'>, string> = {
  investing: '보유',
  watching: '관심',
  sold: '정리',
};

/**
 * 사람이 읽는 열 + 다시 가져올 때 쓰는 '주비데이터' 열(나머지 저장 항목 JSON).
 * 2026-12-02 재감사 P-09a: 내보낸 CSV를 다시 가져오면 매수 환율·목표 수익률·메모가 사라졌다.
 * '평균단가통화'는 원화로 기록한 미국 종목(평균단가가 원)을 달러로 잘못 읽지 않게 한다.
 */
const CSV_HEADERS = [
  '구분',
  '종목코드',
  '종목명',
  '증권사',
  '수량',
  '평균단가',
  '평균단가통화',
  '매수시환율',
  '사용자설정목표수익률',
  '메모',
  '주비데이터',
] as const;

/** 읽는 열에 없는 저장 항목. 가져오기(portfolioCsvImport.ts)가 같은 목록을 검증해 되살린다. */
export const CSV_EXTRA_FIELDS = [
  'purchaseDate', 'targetSell', 'targetProfitUSD', 'targetProfitKRW', 'stopLoss', 'stopLossPct',
  'buyZones', 'weight', 'buyBelow', 'notes',
] as const;

function extraData(stock: StockItem): string {
  const extra: Record<string, unknown> = {};
  for (const field of CSV_EXTRA_FIELDS) {
    const value = stock[field];
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    extra[field] = field === 'notes'
      ? (value as StockItem['notes'])!.map(({ date, emoji, text }) => ({ date, emoji, text }))
      : value;
  }
  return Object.keys(extra).length ? JSON.stringify(extra) : '';
}

function neutralizeSpreadsheetFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: string | number | null | undefined): string {
  const safe = neutralizeSpreadsheetFormula(value == null ? '' : String(value));
  return `"${safe.replaceAll('"', '""')}"`;
}

function noteText(stock: StockItem): string {
  return (stock.notes || []).map((note) => `${note.date} ${note.emoji} ${note.text}`).join(' | ');
}

export function buildPortfolioCsv(stocks: PortfolioStocks): string {
  const rows: string[][] = [];
  for (const category of ['investing', 'watching', 'sold'] as const) {
    for (const stock of stocks[category] || []) {
      if (stock.demo) continue;
      rows.push([
        CATEGORY_LABELS[category],
        stock.symbol,
        stock.name || '',
        stock.broker ? BROKER_LABELS[stock.broker] : '',
        String(stock.shares || 0),
        String(stock.avgCost || 0),
        getStockCurrency(stock.symbol, stock.currency),
        stock.purchaseRate == null ? '' : String(stock.purchaseRate),
        String(stock.targetReturn || 0),
        noteText(stock),
        extraData(stock),
      ]);
    }
  }

  return `\uFEFF${[CSV_HEADERS, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export interface ParsedPortfolioBackup {
  sourceSchema: 'joobi-portfolio-export-v1' | 'joobi-portfolio-backup-v2';
  payload: PortfolioSyncPayload;
}

export function buildPortfolioJson(
  stocks: PortfolioStocks,
  dailySnapshots: DailySnapshot[] = [],
  portfolioImportHistory: PortfolioVersionEntry[] = [],
): string {
  const withoutDemo: PortfolioStocks = {
    investing: (stocks.investing || []).filter((stock) => !stock.demo),
    watching: (stocks.watching || []).filter((stock) => !stock.demo),
    sold: (stocks.sold || []).filter((stock) => !stock.demo),
  };
  return JSON.stringify({
    schema: 'joobi-portfolio-backup-v2',
    exportedAt: new Date().toISOString(),
    stocks: withoutDemo,
    dailySnapshots: pruneForLongTerm(dailySnapshots),
    portfolioImportHistory,
  }, null, 2);
}

export function parsePortfolioBackupJson(text: string): ParsedPortfolioBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON 파일 형식이 올바르지 않아요.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('주비 기록 파일을 확인할 수 없어요.');
  }
  const record = parsed as Record<string, unknown>;
  const schema = record.schema;
  if (schema !== 'joobi-portfolio-backup-v2'
    && schema !== 'joobi-portfolio-export-v1') {
    throw new Error('지원하지 않는 주비 기록 파일이에요.');
  }

  const payload = normalizePortfolioSyncPayload({
    stocks: record.stocks,
    snapshots: schema === 'joobi-portfolio-backup-v2'
      ? record.dailySnapshots
      : [],
    history: schema === 'joobi-portfolio-backup-v2'
      ? record.portfolioImportHistory
      : [],
  });
  if (!payload) {
    throw new Error('종목이나 장기 기록이 손상되어 복원할 수 없어요.');
  }
  return {
    sourceSchema: schema,
    payload,
  };
}
