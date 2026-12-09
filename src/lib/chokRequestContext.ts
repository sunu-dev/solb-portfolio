import { PRESET_EVENTS } from '@/config/constants';

/**
 * The 시장 관찰판 result is shared by every user, so request text never reaches its prompt.
 * Only the numbers the client computed (VIX level, S&P 500 / NASDAQ daily change) are read back
 * and the context line is rebuilt on the server; anything else becomes '데이터 없음' (2026-12-09 audit).
 */
export function chokMarketContext(raw: unknown): string {
  if (typeof raw !== 'string') return '데이터 없음';
  const text = raw.slice(0, 300);
  const number = (pattern: RegExp, min: number, max: number) => {
    const value = Number(text.match(pattern)?.[1]);
    return Number.isFinite(value) && value >= min && value <= max ? value : undefined;
  };
  const vix = number(/VIX\s+(\d{1,3}(?:\.\d+)?)/, 1, 150);
  const sp = number(/S&P500\s+([+-]?\d{1,2}(?:\.\d+)?)%/, -50, 50);
  const nq = number(/NASDAQ\s+([+-]?\d{1,2}(?:\.\d+)?)%/, -50, 50);
  const pct = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
  const parts: string[] = [];
  if (vix !== undefined) {
    const regime = vix > 30 ? '극도의 공포' : vix > 25 ? '공포 구간' : vix > 20 ? '불안 구간' : vix < 15 ? '안정/과열' : '적정';
    parts.push(`VIX ${vix.toFixed(1)} (${regime})`);
  }
  if (sp !== undefined) parts.push(`S&P500 ${pct(sp)}`);
  if (nq !== undefined) parts.push(`NASDAQ ${pct(nq)}`);
  return parts.length ? parts.join(' / ') : '데이터 없음';
}

const PRESET_LABELS = new Set(PRESET_EVENTS.map(event => `${event.emoji} ${event.name}`));
/** Only the app's own preset events; a user's custom event text stays out of the shared prompt. */
export function chokCurrentEvent(raw: unknown): string {
  return typeof raw === 'string' && PRESET_LABELS.has(raw) ? raw : '없음';
}
