/**
 * 시계열 사전 추출 — AI 프롬프트용 narrative snippet 빌더.
 *
 * 핵심 철학: LLM이 raw candle을 보고 패턴을 추론하면 토큰·정확도 모두 손해.
 * 클라이언트에서 명확한 시간적 패턴(N일째, 누적, 거리)을 텍스트로 미리 추출 → 정확도 + 토큰 효율 ↑
 *
 * 예: "RSI 71" → "RSI 71 (과매수 4거래일째)"
 *     "20일선 위" → "20일선 위 12거래일째 (직전 5거래일 누적 +8.2%)"
 *     "고점 근처" → "확인된 30거래일 중 최고 종가 대비 -3.2%"
 */

import type { CandleRaw } from '@/config/constants';
import { calcSMA, calcRSI } from './technical';
import { formatKrw } from './koreanNumber';
import type { StockCurrency } from './stockCurrency';

/**
 * 마지막 일봉 가격과 같은 날의 20일 이동평균을 비교한다.
 */
export function extractMaPosition(candles: CandleRaw | undefined): string | null {
  if (!candles?.c?.length || candles.c.length < 20) return null;
  const closes = candles.c;
  if (!closes.every(value => Number.isFinite(value) && value > 0)) return null;
  const sma20 = calcSMA(closes, 20);
  const offset = closes.length - sma20.length;
  const direction = Math.sign(closes.at(-1)! - sma20.at(-1)!);
  if (direction === 0) return '마지막 일봉 가격은 20일 평균과 같음';
  let streak = 0;
  for (let i = sma20.length - 1; i >= 0; i--) {
    if (Math.sign(closes[i + offset] - sma20[i]) !== direction) break;
    streak++;
  }
  return `마지막 일봉 기준 20일선 ${direction > 0 ? '위' : '아래'} ${streak}거래일째`;
}

/**
 * RSI 현재값 + 과매수/과매도 연속 일수
 */
export function extractRsiTrend(candles: CandleRaw | undefined): string | null {
  if (!candles?.c?.length || candles.c.length < 16) return null;
  const closes = candles.c;
  const rsi = calcRSI(closes, 14);
  const lastIdx = rsi.length - 1;
  const current = rsi[lastIdx];
  if (current === null || current === undefined || isNaN(current)) return null;

  // 상세 화면과 같은 70 초과, 30 미만 기준.
  let overboughtDays = 0;
  let oversoldDays = 0;
  for (let i = lastIdx; i >= 0; i--) {
    const v = rsi[i];
    if (v === null || v === undefined || isNaN(v)) break;
    if (v > 70) {
      if (oversoldDays > 0) break;
      overboughtDays++;
    } else if (v < 30) {
      if (overboughtDays > 0) break;
      oversoldDays++;
    } else break;
  }

  if (overboughtDays >= 1) return `RSI ${current.toFixed(2)} (과매수 ${overboughtDays}거래일째)`;
  if (oversoldDays >= 1) return `RSI ${current.toFixed(2)} (과매도 ${oversoldDays}거래일째)`;
  return `RSI ${current.toFixed(2)} (중간 구간)`;
}

/**
 * 받은 일봉의 종가끼리 비교한다. 관측 수만으로 52주 전체의 장중 고저를 알 수 없다.
 */
export function extract52wPosition(
  candles: CandleRaw | undefined,
  currency: StockCurrency = 'USD',
): string | null {
  if (!candles?.c || candles.c.length < 2) return null;
  const window = candles.c.slice(-252);
  if (!window.every(value => Number.isFinite(value) && value > 0)) return null;
  const high = Math.max(...window);
  const low = Math.min(...window);
  const current = window.at(-1)!;
  const label = `확인된 최근 ${window.length}거래일의 종가`;
  const money = (price: number) => currency === 'KRW' ? formatKrw(price, {short: false, suffix: '원', prefix: false}) : `$${price.toLocaleString('en-US', {maximumSignificantDigits: 10})}`;
  if (high === low) return `${label}는 변동 없음 (모두 ${money(current)})`;
  const changeFrom = (reference: number) => {
    if (current === reference) return '0.0%';
    const percent = (current - reference) / reference * 100;
    return `${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`;
  };
  return `${label} 중 최고 ${money(high)}, 최저 ${money(low)}. 마지막 일봉 ${money(current)}은 최고 종가 대비 ${changeFrom(high)}, 최저 종가 대비 ${changeFrom(low)}`;
}

/**
 * 최근 N거래일 누적 수익률
 */
export function extractRecentMomentum(candles: CandleRaw | undefined, days = 5): string | null {
  if (!candles?.c?.length || candles.c.length < days + 1) return null;
  const closes = candles.c;
  const start = closes[closes.length - 1 - days];
  const end = closes[closes.length - 1];
  if (start <= 0) return null;
  const cumPct = ((end - start) / start) * 100;
  if (Math.abs(cumPct) < 1) return null; // 노이즈 수준은 스킵
  return `최근 ${days}거래일 누적 ${cumPct >= 0 ? '+' : ''}${cumPct.toFixed(1)}%`;
}

/**
 * 거래량 스파이크 — 최근 거래량 vs 20일 평균
 */
export function extractVolumeSpike(candles: CandleRaw | undefined): string | null {
  if (!candles?.v?.length || candles.v.length < 21) return null;
  const vols = candles.v;
  const recent = vols[vols.length - 1];
  const avg20 = vols.slice(-21, -1).reduce((s, v) => s + v, 0) / 20;
  if (recent <= 0 || avg20 <= 0) return null;
  const ratio = recent / avg20;
  if (ratio >= 2) return `거래량 평소의 ${ratio.toFixed(1)}배 (강한 관심)`;
  if (ratio >= 1.5) return `거래량 평소의 ${ratio.toFixed(1)}배 (관심 증가)`;
  if (ratio < 0.5) return `거래량 평소의 ${ratio.toFixed(1)}배 (관심 저하)`;
  return null; // 평소 범위는 노이즈
}

/**
 * 종합 — AI 프롬프트에 주입할 시계열 컨텍스트 텍스트 빌드
 * 신호 있는 라인만 모아서 bullet list로 반환.
 */
export function buildTimeSeriesContext(
  candles: CandleRaw | undefined,
  currency: StockCurrency = 'USD',
): string {
  if (!candles) return '';
  const lines: string[] = [];
  const ma = extractMaPosition(candles);
  const rsi = extractRsiTrend(candles);
  const pos52 = extract52wPosition(candles, currency);
  const momentum = extractRecentMomentum(candles, 5);
  const vol = extractVolumeSpike(candles);
  if (ma) lines.push(`- ${ma}`);
  if (rsi) lines.push(`- ${rsi}`);
  if (pos52) lines.push(`- ${pos52}`);
  if (momentum) lines.push(`- ${momentum}`);
  if (vol) lines.push(`- ${vol}`);
  if (lines.length === 0) return '';
  return `## 시계열 사전 분석\n${lines.join('\n')}`;
}
