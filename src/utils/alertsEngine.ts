// ==========================================
// ALERTS ENGINE -- Smart alert checks (pure functions)
// ==========================================
//
// 정책 SSOT: docs/NOTIFICATION_POLICY.md
// 채널·카테고리는 각 알림에 박혀있고, 라우터(푸시/토스트/사이드바)가
// channels 필드를 보고 분기한다. ALERT_POLICY 맵을 단일 진실 원천으로 둔다.

import type { PortfolioStocks, QuoteData, CandleRaw, MacroEntry } from '@/config/constants';
import { STOCK_KR } from '@/config/constants';
import { calcSMA, calcRSI, detectCross, calcBollingerBands, calcMACD } from '@/utils/technical';
import { computeVolBaseline, computeZScore } from '@/utils/volatility';
import { validateAlertMessage } from '@/utils/alertCompliance';
import { euroRo, iGa, withIGa } from '@/utils/koreanJosa';
import { isSingleStockLeverage } from '@/utils/leverageGuard';
import { ALERT_POLICY, DEFAULT_ALERT_POLICY, type AlertChannel, type AlertCategory } from '@/config/alertPolicy';
import { getStockCurrency } from '@/utils/stockCurrency';
import { fxFromRate, holdingAmounts, holdingTotals, priceInRecordCurrency } from '@/utils/mergedHoldings';
import { formatKrw } from '@/utils/koreanNumber';

export type { AlertChannel, AlertCategory };

/** 일일 급등락 기준(%) — docs/THRESHOLDS.md #3. 급락 알림과 '산 이유 다시 보기'가 같은 값을 쓴다. */
export const DAILY_MOVE_ALERT_PCT = 5;

export interface Alert {
  id: string;           // unique: "symbol-type-condition"
  symbol: string;       // stock symbol
  type: 'urgent' | 'risk' | 'opportunity' | 'insight' | 'celebrate';
  message: string;      // Korean, beginner-friendly
  detail: string;       // one more line of context
  severity: number;     // 1=highest, 5=lowest (for sorting)
  timestamp: number;
  channels: AlertChannel[]; // 정책에 따라 라우팅
  category: AlertCategory;  // 사용자 ON/OFF 단위
}

function kr(symbol: string): string {
  return STOCK_KR[symbol] || symbol;
}

function formatNativePrice(
  symbol: string,
  value: number,
  currency?: 'KRW' | 'USD',
): string {
  return getStockCurrency(symbol, currency) === 'KRW'
    ? formatKrw(value)
    : `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
}

function makeAlert(
  symbol: string,
  condition: string,
  type: Alert['type'],
  severity: number,
  message: string,
  detail: string
): Alert {
  // 정책 SSOT 조회 — 매핑 누락 시 가장 보수적인 채널만 (config/alertPolicy.ts)
  const policy = ALERT_POLICY[condition] ?? DEFAULT_ALERT_POLICY;

  // 컴플라이언스 검사 — dev에서 console.warn, prod silent (라우터에서도 별도 검사)
  validateAlertMessage(message, detail);

  return {
    id: `${symbol}-${type}-${condition}`,
    symbol,
    type,
    message,
    detail,
    severity,
    timestamp: Date.now(),
    channels: policy.channels,
    category: policy.category,
  };
}

export function checkAllAlerts(
  stocks: PortfolioStocks,
  macroData: Record<string, MacroEntry | QuoteData>,
  rawCandles: Record<string, CandleRaw>,
  _candleCache: Record<string, Record<number, number>>
): Alert[] {
  void _candleCache;
  const alerts: Alert[] = [];

  // '중간 옵션'(2026-05-29): 단일종목 레버리지 보유분도 알림 대상에 포함한다.
  // 단 위험 고지(urgent/risk)만 내보내고 기회·축하·인사이트(매수/매도 시점 유인으로
  // 읽힐 수 있음)는 함수 말미(return 직전)에서 억제한다. 보유 위험을 함께 보는 건
  // 소비자 보호에 부합 — 신규 유인이 아니므로 §6 회색 지대를 넘지 않음.
  const investingStocks = stocks.investing || [];
  const watchingStocks = stocks.watching || [];
  const allStocks = [...investingStocks, ...watchingStocks];
  // leverage 분류용 종목명 — 영속 name 우선, 없으면 STOCK_KR (한국 ETF 16종 키워드 탐지)
  const stockNameOf = new Map(allStocks.map(s => [s.symbol, s.name]));
  // 환율 미수신 시 혼합 통화 비교를 추정하지 않는다(임시 1,400원 금지). 실제 환율만 쓴다.
  const usdKrwRaw = (macroData['USD/KRW'] as { value?: number } | undefined)?.value;
  const usdKrw: number | null = usdKrwRaw && usdKrwRaw > 0 ? Number(usdKrwRaw) : null;
  const fx = fxFromRate(usdKrw);
  const leverageNameOf = (sym: string) => stockNameOf.get(sym) || STOCK_KR[sym];

  // --- Price-based checks ---
  for (const stock of allStocks) {
    const q = macroData[stock.symbol] as QuoteData | undefined;
    if (!q || !q.c) continue;

    // 손절가·목표가·평단·관심 가격은 기록한 통화다. 시세를 그 통화로 맞춘 뒤 비교한다
    // (원화로 기록한 미국 종목은 실제 환율이 있을 때만). 맞출 수 없으면 가격 비교 알림은 건너뛴다.
    const recordPrice = priceInRecordCurrency(stock, q.c, fx);
    const price = recordPrice ?? 0;
    const dp = q.dp || 0;
    const name = kr(stock.symbol);
    const isInvesting = investingStocks.some(s => s.symbol === stock.symbol);
    const fmtPrice = (value: number) =>
      formatNativePrice(stock.symbol, value, stock.currency);
    const priceComparable = recordPrice !== null;
    // 52주 고가·저가는 시세와 같은 상장 통화라 시세 그대로 비교·표시한다.
    const fmtQuote = (value: number) => formatNativePrice(stock.symbol, value);

    // 1. Stop-loss reached
    if (priceComparable && stock.stopLoss && stock.stopLoss > 0 && price <= stock.stopLoss) {
      alerts.push(makeAlert(
        stock.symbol, 'stoploss-hit', 'urgent', 1,
        `${name} 손절가 도달!`,
        // 직접 정한 기준에 닿았다는 사실만 알린다. 서두르게 하거나 팔라고 하지 않는다.
        `현재가 ${withIGa(fmtPrice(price))} 직접 정한 손절가 ${fmtPrice(stock.stopLoss)}에 닿았어요.`
      ));
    }
    // 2. Stop-loss approaching
    else if (priceComparable && stock.stopLoss && stock.stopLoss > 0 && price <= stock.stopLoss * 1.05) {
      alerts.push(makeAlert(
        stock.symbol, 'stoploss-near', 'risk', 2,
        `${name} 손절가 근접`,
        `현재가 ${withIGa(fmtPrice(price))} 손절가 ${fmtPrice(stock.stopLoss)}에 가까워지고 있어요.`
      ));
    }

    // 3. Target price reached
    if (priceComparable && stock.targetSell && stock.targetSell > 0 && price >= stock.targetSell) {
      alerts.push(makeAlert(
        stock.symbol, 'target-hit', 'celebrate', 1,
        `${name} 목표가 달성!`,
        `현재가 ${withIGa(fmtPrice(price))} 목표 매도가 ${fmtPrice(stock.targetSell)}에 도달했어요!`
      ));
    }
    // 4. Target price approaching
    else if (priceComparable && stock.targetSell && stock.targetSell > 0 && price >= stock.targetSell * 0.95) {
      alerts.push(makeAlert(
        stock.symbol, 'target-near', 'opportunity', 3,
        `${name} 목표가 근접`,
        `현재가 ${withIGa(fmtPrice(price))} 목표 매도가 ${fmtPrice(stock.targetSell)}의 95%에 도달했어요.`
      ));
    }

    // 5. Below avg cost (investing only)
    if (priceComparable && isInvesting && stock.avgCost > 0 && stock.shares > 0 && price < stock.avgCost) {
      const lossPct = ((price - stock.avgCost) / stock.avgCost * 100).toFixed(1);
      alerts.push(makeAlert(
        stock.symbol, 'below-avgcost', 'risk', 3,
        `${name} 평단가 하회`,
        `현재가 ${withIGa(fmtPrice(price))} 평단가 ${fmtPrice(stock.avgCost)}보다 낮아요 (${lossPct}%).`
      ));
    }

    // 6. Buy zone entered (watching only)
    if (priceComparable && !isInvesting && stock.buyBelow && stock.buyBelow > 0 && price <= stock.buyBelow) {
      alerts.push(makeAlert(
        stock.symbol, 'buy-zone', 'opportunity', 2,
        `${name} 관심 가격 도달`,
        `현재가 ${withIGa(fmtPrice(price))} 설정 가격 ${fmtPrice(stock.buyBelow)} 이하예요.`
      ));
    }

    // 7. Daily surge
    if (dp > DAILY_MOVE_ALERT_PCT) {
      alerts.push(makeAlert(
        stock.symbol, 'daily-surge', 'insight', 4,
        `${name} +${dp.toFixed(1)}% 급등`,
        `오늘 ${name}${iGa(name)} 큰 폭으로 상승했어요. 이유를 확인해보세요.`
      ));
    }

    // 8. Daily plunge
    if (dp < -DAILY_MOVE_ALERT_PCT) {
      alerts.push(makeAlert(
        stock.symbol, 'daily-plunge', 'risk', 2,
        `${name} ${dp.toFixed(1)}% 급락`,
        // 사실과 이유 확인까지만 말한다. 손절·매도 같은 행동은 지시하지 않는다(§6, 2026-12-02 수정).
        `오늘 ${name}${iGa(name)} 큰 폭으로 하락했어요. 이유를 확인해보세요.`
      ));
    }

    // 9. Near 52-week low (using daily high/low from quote as proxy)
    // We use candle data for better 52-week range
    const candle = rawCandles[stock.symbol];
    if (candle && candle.l && candle.l.length > 0) {
      const low52 = Math.min(...candle.l);
      if (low52 > 0 && q.c <= low52 * 1.02) {
        alerts.push(makeAlert(
          stock.symbol, 'near-52w-low', 'risk', 3,
          `${name} 52주 최저가 근접`,
          `현재가 ${withIGa(fmtQuote(q.c))} 52주 최저가 ${fmtQuote(low52)}에 가까워요. 이후 방향은 알 수 없어요.`
        ));
      }
    }

    // 10. Near 52-week high
    if (candle && candle.h && candle.h.length > 0) {
      const high52 = Math.max(...candle.h);
      if (high52 > 0 && q.c >= high52 * 0.98) {
        alerts.push(makeAlert(
          stock.symbol, 'near-52w-high', 'insight', 4,
          `${name} 52주 최고가 근접`,
          `현재가 ${withIGa(fmtQuote(q.c))} 52주 최고가 ${fmtQuote(high52)}에 가까워요. 이후 방향은 알 수 없어요.`
        ));
      }
    }
  }

  // --- Z-score adaptive alerts (P3) ---
  // 종목별 변동성 베이스라인 대비 이례적 일일 변동 감지.
  // 절대값 기반 RSI/52주 알림이 놓치는 "이 종목엔 이상한 움직임" 잡아냄.
  // 안정주 1.5σ도 신호로 / 변동주 3% 변동도 노이즈면 무시.
  for (const stock of allStocks) {
    const candle = rawCandles[stock.symbol];
    const q = macroData[stock.symbol] as QuoteData | undefined;
    if (!candle?.c?.length || !q?.c || q.dp == null) continue;

    const baseline = computeVolBaseline(candle);
    const z = computeZScore(q.dp, baseline);
    if (z === null) continue; // 표본 < 20 → 신뢰 불가

    const name = kr(stock.symbol);
    const absZ = Math.abs(z);

    // |z| ≥ 2.5: 이례적 (99% 이상치) — severity 2
    // |z| ≥ 3.0: 극단치 — severity 1
    if (absZ >= 2.5) {
      const isUp = z > 0;
      const emoji = isUp ? '🔥' : '🧊';
      const direction = isUp ? '급등' : '급락';
      const severity = absZ >= 3 ? 1 : 2;
      const alertType: Alert['type'] = isUp ? 'opportunity' : 'risk';
      alerts.push(makeAlert(
        stock.symbol, 'zscore-extreme', alertType, severity,
        `${name} ${emoji} 평소보다 ${absZ.toFixed(1)}배 큰 ${direction}`,
        `오늘 ${q.dp >= 0 ? '+' : ''}${q.dp.toFixed(2)}% — 최근 한 달 평소 움직임보다 약 ${absZ.toFixed(1)}배 큰 폭이에요. 평소와 다른 흐름이라 짚어드려요.`
      ));
    }
  }

  // --- Technical checks ---
  for (const stock of allStocks) {
    const candle = rawCandles[stock.symbol];
    if (!candle || !candle.c || candle.c.length < 30) continue;

    const closes = candle.c;
    const name = kr(stock.symbol);
    const q = macroData[stock.symbol] as QuoteData | undefined;
    const price = q?.c || closes[closes.length - 1];
    // 기술 지표(이동평균·밴드)는 시세와 같은 상장 통화다.
    const fmtPrice = (value: number) =>
      formatNativePrice(stock.symbol, value);

    // SMA cross checks
    const sma5 = calcSMA(closes, 5);
    const sma20 = calcSMA(closes, 20);

    // 11. Golden cross
    const cross = detectCross(sma5, sma20);
    if (cross === 'golden') {
      alerts.push(makeAlert(
        stock.symbol, 'golden-cross', 'insight', 3,
        `${name} 최근 5일 평균 가격이 20일 평균보다 높아졌어요`,
        `짧은 기간 평균이 긴 기간 평균을 넘어섰어요(골든크로스). 지나간 가격으로 그린 모양이라 이후에 오를지 내릴지는 알 수 없어요.`
      ));
    }

    // 12. Death cross
    if (cross === 'death') {
      alerts.push(makeAlert(
        stock.symbol, 'death-cross', 'risk', 3,
        `${name} 최근 5일 평균 가격이 20일 평균보다 낮아졌어요`,
        `짧은 기간 평균이 긴 기간 평균 아래로 내려갔어요(데드크로스). 지나간 가격으로 그린 모양이라 이후에 오를지 내릴지는 알 수 없어요.`
      ));
    }

    // RSI checks
    const rsi = calcRSI(closes);
    if (rsi.length > 0) {
      const rsiVal = rsi[rsi.length - 1];

      // 13. RSI oversold
      if (rsiVal < 30) {
        alerts.push(makeAlert(
          stock.symbol, 'rsi-oversold', 'insight', 3,
          `${name} 최근 내린 폭이 오른 폭보다 훨씬 커요 (RSI ${rsiVal.toFixed(0)})`,
          `최근 14거래일의 오른 폭과 내린 폭을 비교한 RSI가 30보다 낮아요. 이 숫자만으로 이후 방향은 알 수 없고, 낮은 채로 더 내려가기도 해요.`
        ));
      }

      // 14. RSI overbought
      if (rsiVal > 70) {
        alerts.push(makeAlert(
          stock.symbol, 'rsi-overbought', 'risk', 4,
          `${name} 최근 오른 폭이 내린 폭보다 훨씬 커요 (RSI ${rsiVal.toFixed(0)})`,
          `최근 14거래일의 오른 폭과 내린 폭을 비교한 RSI가 70보다 높아요. 이 숫자만으로 이후 방향은 알 수 없고, 높은 채로 더 오르기도 해요.`
        ));
      }
    }

    // Bollinger Bands checks
    const bb = calcBollingerBands(closes);
    if (bb.length > 0) {
      const lastBB = bb[bb.length - 1];

      // 15. Bollinger lower band
      if (price <= lastBB.lower) {
        alerts.push(makeAlert(
          stock.symbol, 'bb-lower', 'insight', 4,
          `${name} 가격이 최근 20일의 평소 범위 아래로 내려갔어요`,
          `최근 20일 평균에서 평소 흔들림의 2배만큼 내려 그은 선(볼린저밴드 하단 ${fmtPrice(lastBB.lower)})보다 낮아요. 범위를 벗어났다는 사실만으로 이후 방향은 알 수 없어요.`
        ));
      }

      // 16. Bollinger upper band
      if (price >= lastBB.upper) {
        alerts.push(makeAlert(
          stock.symbol, 'bb-upper', 'risk', 4,
          `${name} 가격이 최근 20일의 평소 범위 위로 올라갔어요`,
          `최근 20일 평균에서 평소 흔들림의 2배만큼 올려 그은 선(볼린저밴드 상단 ${fmtPrice(lastBB.upper)})보다 높아요. 범위를 벗어났다는 사실만으로 이후 방향은 알 수 없어요.`
        ));
      }
    }

    // MACD checks
    const macd = calcMACD(closes);
    if (macd.macd.length >= 2 && macd.signal.length >= 2) {
      const histLen = macd.histogram.length;
      if (histLen >= 2) {
        const prevHist = macd.histogram[histLen - 2];
        const lastHist = macd.histogram[histLen - 1];

        // 17. MACD bullish cross
        if (prevHist < 0 && lastHist >= 0) {
          alerts.push(makeAlert(
            stock.symbol, 'macd-bull', 'insight', 3,
            `${name} 두 가격 평균의 차이가 위쪽으로 돌아섰어요 (MACD)`,
            `짧은 평균과 긴 평균의 차이(MACD)가 그 차이를 다시 평균 낸 선을 위로 넘었어요. 지나간 가격으로 계산한 변화라 이후에 오를지 내릴지는 알 수 없어요.`
          ));
        }

        // 18. MACD bearish cross
        if (prevHist > 0 && lastHist <= 0) {
          alerts.push(makeAlert(
            stock.symbol, 'macd-bear', 'risk', 3,
            `${name} 두 가격 평균의 차이가 아래쪽으로 돌아섰어요 (MACD)`,
            `짧은 평균과 긴 평균의 차이(MACD)가 그 차이를 다시 평균 낸 선 아래로 내려갔어요. 지나간 가격으로 계산한 변화라 이후에 오를지 내릴지는 알 수 없어요.`
          ));
        }
      }
    }
  }

  // --- Composite alerts (Level 1.5) ---
  for (const stock of allStocks) {
    const quote = macroData[stock.symbol] as QuoteData;
    const candle = rawCandles[stock.symbol];
    if (quote?.c) checkCompositeAlerts(stock.symbol, quote, candle, alerts);
  }

  // --- Portfolio-wide checks ---

  // 19. Portfolio down >10%
  // 환율 미수신 시 혼합 통화 비중을 추정하지 않고 포트폴리오 전체 알림은 보류한다.
  // 대상은 예전과 같이 매수가·시세가 있는 보유. 원화 원금은 홈과 같은 규칙(매수 환율이 빈 미국 주식이
  // 있으면 원화 손익률을 만들지 않음)이라, 그런 날에는 이 알림도 보류한다.
  if (usdKrw !== null) {
    const priced = investingStocks.filter(stock => stock.avgCost > 0 && stock.shares > 0
      && ((macroData[stock.symbol] as QuoteData | undefined)?.c ?? 0) > 0);
    const totalPLPct = priced.length ? holdingTotals(priced, macroData, 'KRW', fx).pnlPct : null;
    if (totalPLPct !== null && totalPLPct < -10) {
      alerts.push(makeAlert(
        'PORTFOLIO', 'portfolio-down', 'risk', 1,
        `포트폴리오 ${totalPLPct.toFixed(1)}% 하락`,
        `전체 평가금액이 투자 원금보다 10% 넘게 낮아요. 시장 전체가 함께 내렸는지, 일부 종목에서 손실이 컸는지 나눠 볼 수 있어요.`
      ));
    }
  }

  // 20. Target return / profit / stop-loss% achieved
  // 정합성 결함 H2-calc 수정 — 환율 미수신 시 1400 fallback이 KRW 임계 거짓 트리거 유발
  // null 사용 후 KRW 검사에서 skip 처리
  for (const stock of investingStocks) {
    const q = macroData[stock.symbol] as QuoteData | undefined;
    const quotePrice = q?.c || 0;
    if (stock.avgCost <= 0 || stock.shares <= 0 || quotePrice <= 0) continue;
    // 수익률은 매입가와 같은 통화의 시세로 — 원화로 기록한 미국 종목은 실제 환율이 있을 때만 계산한다.
    const price = priceInRecordCurrency(stock, quotePrice, fx);
    if (price === null) continue;

    const plPct = ((price - stock.avgCost) / stock.avgCost) * 100;
    const plUSD = (price - stock.avgCost) * stock.shares;
    const name = kr(stock.symbol);
    const isKR = getStockCurrency(stock.symbol, stock.currency) === 'KRW';

    // 20a. Target return %
    if (stock.targetReturn > 0 && plPct >= stock.targetReturn) {
      alerts.push(makeAlert(
        stock.symbol, 'target-return', 'celebrate', 2,
        `${name} 목표 수익률 달성!`,
        `현재 수익률 ${plPct.toFixed(1)}%로 목표(${stock.targetReturn}%)를 달성했어요!`
      ));
    }

    // 20b. Target profit USD
    if (!isKR && (stock.targetProfitUSD ?? 0) > 0 && plUSD >= (stock.targetProfitUSD ?? 0)) {
      alerts.push(makeAlert(
        stock.symbol, 'target-profit-usd', 'celebrate', 2,
        `${name} 목표 수익금 달성!`,
        `현재 수익 $${plUSD.toFixed(0)}${euroRo(plUSD.toFixed(0))} 목표($${stock.targetProfitUSD})를 달성했어요!`
      ));
    }

    // 20c. Target profit KRW — 홈과 같은 원화 손익(holdingAmounts). 환율 미수신이거나
    // 미국 주식의 매수 환율이 비어 원화 원금을 모르면 보류한다(현재 환율로 원금을 채우지 않음).
    if ((stock.targetProfitKRW ?? 0) > 0) {
      const plKRW = holdingAmounts(stock, { c: quotePrice }, fx, 'KRW').pnl;
      if (plKRW !== null && plKRW >= (stock.targetProfitKRW ?? 0)) {
        alerts.push(makeAlert(
          stock.symbol, 'target-profit-krw', 'celebrate', 2,
          `${name} 목표 수익금 달성!`,
          `현재 수익 ${formatKrw(plKRW)}${euroRo(formatKrw(plKRW))} 목표(${formatKrw(stock.targetProfitKRW ?? 0)})를 달성했어요!`
        ));
      }
    }

    // 20d. Stop loss %
    if ((stock.stopLossPct ?? 0) > 0 && plPct <= -(stock.stopLossPct ?? 0)) {
      alerts.push(makeAlert(
        stock.symbol, 'stoploss-pct', 'urgent', 1,
        `${name} 손절률 도달!`,
        `현재 손실 ${plPct.toFixed(1)}%로 손절 기준(-${stock.stopLossPct}%)에 도달했어요.`
      ));
    }
  }

  // Sort by severity (lowest number = highest priority), then by timestamp
  alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity - b.severity;
    return b.timestamp - a.timestamp;
  });

  // '중간 옵션': 단일종목 레버리지 보유분은 위험 고지(urgent/risk)만 남기고
  // 기회·축하·인사이트(매수/매도 시점 유인으로 읽힐 수 있음)는 억제한다.
  const directional = alerts.filter(a => {
    if (!isSingleStockLeverage(a.symbol, leverageNameOf(a.symbol))) return true;
    return a.type === 'urgent' || a.type === 'risk';
  });

  // 동적 임계치: severity 1~2 (urgent/risk)는 모두 보장, 나머지는 한도 내 top N
  // 총 상한 25개 — 이보다 많이 나오면 UI 폭주 가능
  const urgentAndRisk = directional.filter(a => a.severity <= 2);
  const lower = directional.filter(a => a.severity > 2);
  const lowerBudget = Math.max(0, 25 - urgentAndRisk.length);
  return [...urgentAndRisk, ...lower.slice(0, lowerBudget)];
}

// ==========================================
// Composite alerts -- Level 1.5 compound conditions
// ==========================================

function checkCompositeAlerts(symbol: string, quote: QuoteData, candle: CandleRaw | undefined, alerts: Alert[]): void {
  if (!candle || !candle.c || candle.c.length < 30) return;

  const closes = candle.c;
  const sma20 = calcSMA(closes, 20);
  const rsi = calcRSI(closes);
  const bb = calcBollingerBands(closes);
  const macd = calcMACD(closes);
  const volumes = candle.v || [];
  const avgVol = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const lastVol = volumes[volumes.length - 1] || 0;
  const volRatio = avgVol ? lastVol / avgVol : 1;
  const price = quote.c;
  const rsiVal = rsi.length ? rsi[rsi.length - 1] : 50;
  const lastBB = bb.length ? bb[bb.length - 1] : null;
  const macdLast = macd.macd.length ? macd.macd[macd.macd.length - 1] : 0;
  const sigLast = macd.signal.length ? macd.signal[macd.signal.length - 1] : 0;
  const cross = detectCross(calcSMA(closes, 5), sma20);
  const name = kr(symbol);

  // 1. RSI 30 미만 + 볼린저 하단 근처 + 거래량 증가 (관찰만 알린다. 같은 가격에서 나온 지표라 겹쳐도 예측력이 늘지 않는다)
  if (rsiVal < 30 && lastBB && price <= lastBB.lower * 1.02 && volRatio > 1.3) {
    alerts.push(makeAlert(symbol, 'composite-strong-bounce', 'insight', 2,
      `${name} 많이 내린 뒤 거래량이 늘었어요`,
      `최근 내린 폭이 큰 상태(RSI ${rsiVal.toFixed(0)})에서 볼린저밴드 하단 근처에 있고, 거래량은 평소의 ${(volRatio * 100).toFixed(0)}%예요. 모두 같은 가격 기록에서 나온 지표라 여러 개가 겹쳐도 이후 방향을 더 알려주지는 않아요.`));
  }

  // 2. 골든크로스 + MACD 위로 교차 + 거래량 증가
  if (cross === 'golden' && macdLast > sigLast && volRatio > 1.3) {
    alerts.push(makeAlert(symbol, 'composite-strong-uptrend', 'insight', 2,
      `${name} 평균 가격 지표 두 개가 함께 위로 바뀌고 거래량이 늘었어요`,
      `5일 평균이 20일 평균을 넘었고(골든크로스) MACD도 위로 교차했어요. 거래량은 평소보다 많아요. 모두 지나간 가격으로 계산해서, 겹쳐도 이후 방향은 알 수 없어요.`));
  }

  // 3. RSI 70 초과 + 볼린저 상단 근처 + 거래량 감소
  if (rsiVal > 70 && lastBB && price >= lastBB.upper * 0.98 && volRatio < 0.7) {
    alerts.push(makeAlert(symbol, 'composite-overheated', 'risk', 2,
      `${name} 많이 오른 뒤 거래량이 줄었어요`,
      `최근 오른 폭이 큰 상태(RSI ${rsiVal.toFixed(0)})에서 볼린저밴드 상단 근처에 있고, 거래량은 평소보다 적어요. 이 조합만으로 이후 방향은 알 수 없어요.`));
  }

  // 4. 데드크로스 + MACD 아래로 교차 + 거래량 증가
  if (cross === 'death' && macdLast < sigLast && volRatio > 1.3) {
    alerts.push(makeAlert(symbol, 'composite-strong-downtrend', 'risk', 2,
      `${name} 평균 가격 지표 두 개가 함께 아래로 바뀌고 거래량이 늘었어요`,
      `5일 평균이 20일 평균 아래로 내려갔고(데드크로스) MACD도 아래로 교차했어요. 거래량은 평소보다 많아요. 모두 지나간 가격으로 계산해서, 겹쳐도 이후 방향은 알 수 없어요.`));
  }

  // 5. 볼린저밴드 폭 축소 + RSI 중간 (흔들림이 줄었다는 관찰. 앞으로의 움직임을 예고하지 않는다)
  if (lastBB) {
    const bbWidth = (lastBB.upper - lastBB.lower) / lastBB.middle;
    const prevBB = bb.length > 20 ? bb[bb.length - 20] : null;
    const prevWidth = prevBB ? (prevBB.upper - prevBB.lower) / prevBB.middle : bbWidth;
    if (bbWidth < prevWidth * 0.6 && rsiVal > 40 && rsiVal < 60) {
      alerts.push(makeAlert(symbol, 'composite-squeeze', 'insight', 3,
        `${name} 최근 가격의 흔들림이 줄었어요`,
        `볼린저밴드 폭이 20거래일 전보다 좁아졌고 RSI는 중간(40~60)이에요. 흔들림이 줄었다는 관찰일 뿐, 앞으로 크게 움직일지와 그 방향은 알 수 없어요.`));
    }
  }
}
