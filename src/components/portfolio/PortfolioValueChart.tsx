'use client';

import { useMemo, useState } from 'react';
import FxStaleNotice from '@/components/common/FxStaleNotice';
import { usePortfolioStore } from '@/store/portfolioStore';
import { formatDisplayAmount, resolveUsdKrw, resolveUsdKrwState } from '@/utils/koreanNumber';
import { amountIn, quoteCurrencyOf } from '@/utils/mergedHoldings';
import { useNow } from '@/hooks/useNow';
import {
  MIN_PRICE_CHANGE_COVERAGE,
  candleTradingDay,
  candlesFor,
  chapterHoldings,
  closeAtOrBefore,
  coverageNote,
  periodPriceChange,
} from '@/utils/monthlyChapter';

type RangeKey = '1m' | '3m' | '6m' | '1y';
// 1개월은 홈 '최근 31일'과 같은 기간·같은 계산(periodPriceChange)이라 두 숫자가 같다.
const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: '1m', label: '1개월', days: 31 },
  { key: '3m', label: '3개월', days: 90 },
  { key: '6m', label: '6개월', days: 180 },
  { key: '1y', label: '1년',   days: 365 },
];

/**
 * 포트폴리오 총 가치 시계열 차트 (retrospective)
 * - 지금 보유 수량 × 과거 일별 종가 = 가설적 포트폴리오 가치. 과거 매매 이력은 반영하지 않는다.
 * - 기간 숫자는 홈 '최근 7일·31일'과 같은 규칙(N일 전 시각까지의 마지막 종가 → 지금 시세, 현재 환율).
 * - 선은 기간 숫자에 들어간 같은 종목들만으로 그린다. 휴장일·자료 빈 날은 직전 종가를 쓴다.
 *   (예전에는 날마다 자료가 있는 종목만 더해 종목 수가 바뀌는 날 값이 튀었다.)
 */
export default function PortfolioValueChart() {
  const { stocks, macroData, rawCandles, currency } = usePortfolioStore();
  const [range, setRange] = useState<RangeKey>('3m');
  const currentTime = useNow();
  const usdKrw = resolveUsdKrw(macroData);

  const chartData = useMemo(() => {
    if (currentTime === 0) return null;
    // 홈과 같은 보유 범위 — 등록한 보유가 있으면 그것만, 없을 때만 체험용 샘플.
    const { holdings } = chapterHoldings(stocks.investing);
    if (holdings.length === 0) return null;
    // 현재 환율을 모르면(임시값) 표시 통화와 다른 시세를 환산하지 않는다 — 홈과 같은 보류 규칙.
    const fx = resolveUsdKrwState(macroData);
    if (fx.stale && holdings.some(s => quoteCurrencyOf(s.symbol) !== currency)) return null;

    const rangeDays = RANGES.find(r => r.key === range)!.days;
    const change = periodPriceChange({ holdings, rawCandles, quotes: macroData, fx, nowMs: currentTime, days: rangeDays });
    if (!change || change.covered / change.total < MIN_PRICE_CHANGE_COVERAGE) return null;
    const cutoff = currentTime / 1000 - rangeDays * 86400;

    // 같은 종목들의 기준 시각 이후 일봉(거래소 현지 거래일로 묶음)
    const series: Array<{ symbol: string; shares: number; start: number; points: Array<{ day: string; ts: number; close: number }> }> = [];
    for (const row of change.rows) {
      const candles = candlesFor(rawCandles, row.holding.symbol);
      const points: Array<{ day: string; ts: number; close: number }> = [];
      const times = candles?.t ?? [];
      for (let index = 0; index < times.length; index += 1) {
        const ts = times[index];
        const close = candles!.c[index];
        if (ts > cutoff && Number.isFinite(close) && close > 0) points.push({ day: candleTradingDay(row.holding.symbol, ts), ts, close });
      }
      series.push({ symbol: row.holding.symbol, shares: row.holding.shares, start: closeAtOrBefore(candles, cutoff) ?? 0, points });
    }
    const dayTs = new Map<string, number>();
    for (const item of series) {
      for (const point of item.points) {
        const known = dayTs.get(point.day);
        if (known === undefined || point.ts < known) dayTs.set(point.day, point.ts);
      }
    }

    const values: Array<{ ts: number; value: number }> = [{ ts: cutoff, value: change.baseKrw }];
    const cursor: number[] = series.map(() => -1);
    for (const day of [...dayTs.keys()].sort()) {
      let total = 0;
      for (let i = 0; i < series.length; i += 1) {
        const item = series[i];
        while (cursor[i] + 1 < item.points.length && item.points[cursor[i] + 1].day <= day) cursor[i] += 1;
        const price = cursor[i] >= 0 ? item.points[cursor[i]].close : item.start;
        total += amountIn(price * item.shares, quoteCurrencyOf(item.symbol), 'KRW', fx) ?? 0;
      }
      values.push({ ts: dayTs.get(day)!, value: total });
    }
    // 지금 시세 — 기간 숫자의 끝 값과 같다.
    values.push({ ts: currentTime / 1000, value: change.baseKrw + change.amountKrw });
    if (values.length < 2) return null;

    const startValue = change.baseKrw;
    const endValue = change.baseKrw + change.amountKrw;
    const minValue = Math.min(...values.map(v => v.value));
    const maxValue = Math.max(...values.map(v => v.value));

    return {
      values,
      startValue,
      endValue,
      minValue,
      maxValue,
      totalReturn: change.pct,
      totalDelta: change.amountKrw,
      coverage: change.covered / change.total,
      coverageText: coverageNote(change.covered, change.total),
    };
  }, [stocks.investing, macroData, rawCandles, range, currentTime, currency]);

  if (!chartData) return null;

  const isGain = chartData.totalReturn >= 0;
  const accent = isGain ? 'var(--color-gain, #EF4452)' : 'var(--color-loss, #3182F6)';
  const accentBg = isGain ? 'var(--color-gain-bg, rgba(239,68,82,0.06))' : 'var(--color-loss-bg, rgba(49,130,246,0.06))';

  const fmt = (krw: number) => formatDisplayAmount(krw, currency, usdKrw);

  // SVG 파라미터
  const svgWidth = 600;
  const svgHeight = 180;
  const padX = 0;
  const padY = 12;

  const xScale = (i: number) => padX + (i / (chartData.values.length - 1)) * (svgWidth - padX * 2);
  const yRange = chartData.maxValue - chartData.minValue || 1;
  const yScale = (v: number) => padY + (1 - (v - chartData.minValue) / yRange) * (svgHeight - padY * 2);

  const pathD = chartData.values
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i).toFixed(2)} ${yScale(p.value).toFixed(2)}`)
    .join(' ');

  // 영역 fill path (하단 x축 포함)
  const fillPath = `${pathD} L ${xScale(chartData.values.length - 1).toFixed(2)} ${svgHeight - padY} L ${xScale(0).toFixed(2)} ${svgHeight - padY} Z`;

  // 시작/종료 날짜 라벨
  const startDate = new Date(chartData.values[0].ts * 1000);
  const endDate = new Date(chartData.values[chartData.values.length - 1].ts * 1000);
  const fmtDate = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

  return (
    <div
      style={{
        marginBottom: 32,
        padding: '20px',
        borderRadius: 16,
        background: 'var(--surface, #FFFFFF)',
        border: '1px solid var(--border-light, #F2F4F6)',
      }}
    >
      {/* 헤더 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 8, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary, #191F28)', marginBottom: 2 }}>
            📈 포트폴리오 가치 흐름
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-tertiary, #B0B8C1)' }}>
            지금 보유 수량 기준 · 과거에 사고판 내역은 반영하지 않아요{chartData.coverageText ? ` · ${chartData.coverageText}` : ''}
          </div>
        </div>
        {/* 기간 선택 */}
        <div className="flex scrollbar-hide" style={{ gap: 4, overflowX: 'auto' }}>
          {RANGES.map(r => {
            const active = range === r.key;
            return (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                style={{
                  padding: '5px 11px', borderRadius: 16, fontSize: 11,
                  fontWeight: active ? 700 : 500,
                  color: active ? 'var(--pill-active-fg, #fff)' : 'var(--text-secondary, #8B95A1)',
                  background: active ? 'var(--text-primary, #191F28)' : 'transparent',
                  border: `1px solid ${active ? 'var(--text-primary, #191F28)' : 'var(--border-light, #F2F4F6)'}`,
                  cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                }}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 주요 수치 */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary, #191F28)' }}>
          {fmt(chartData.endValue)}
        </span>
        <span style={{
          fontSize: 13, fontWeight: 700, color: accent,
          padding: '3px 10px', borderRadius: 10, background: accentBg,
        }}>
          {isGain ? '+' : '-'}{fmt(chartData.totalDelta)} ({isGain ? '+' : ''}{chartData.totalReturn.toFixed(2)}%)
        </span>
      </div>

      {/* SVG 차트 */}
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} style={{ width: '100%', height: 180, display: 'block' }} preserveAspectRatio="none">
          <defs>
            <linearGradient id="pv-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity="0.25" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 영역 */}
          <path d={fillPath} fill="url(#pv-grad)" />

          {/* 라인 */}
          <path
            d={pathD}
            fill="none"
            stroke={accent}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 시작 / 종료 dot */}
          <circle
            cx={xScale(0)}
            cy={yScale(chartData.values[0].value)}
            r="3"
            fill="var(--surface, #FFFFFF)"
            stroke={accent}
            strokeWidth="2"
          />
          <circle
            cx={xScale(chartData.values.length - 1)}
            cy={yScale(chartData.endValue)}
            r="4"
            fill={accent}
          >
            <animate attributeName="r" values="4;6;4" dur="1.8s" repeatCount="indefinite" />
          </circle>

          {/* 제로 라인 (시작가) — 점선 */}
          <line
            x1={0}
            x2={svgWidth}
            y1={yScale(chartData.startValue)}
            y2={yScale(chartData.startValue)}
            stroke="var(--border-light, #F2F4F6)"
            strokeDasharray="3,3"
            strokeWidth="1"
          />
        </svg>

        {/* X축 라벨 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 10, color: 'var(--text-tertiary, #B0B8C1)' }}>
          <span>{fmtDate(startDate)}</span>
          <span>{fmtDate(endDate)} (오늘)</span>
        </div>
      </div>

      {/* 하단 정보 */}
      <div style={{ display: 'flex', gap: 16, marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--border-light, #F2F4F6)', fontSize: 11, flexWrap: 'wrap' }}>
        <div>
          <div style={{ color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 2 }}>최고점</div>
          <div style={{ fontWeight: 700, color: 'var(--text-primary, #191F28)' }}>{fmt(chartData.maxValue)}</div>
        </div>
        <div>
          <div style={{ color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 2 }}>최저점</div>
          <div style={{ fontWeight: 700, color: 'var(--text-primary, #191F28)' }}>{fmt(chartData.minValue)}</div>
        </div>
        <div>
          <div style={{ color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 2 }}>데이터 포인트</div>
          <div style={{ fontWeight: 700, color: 'var(--text-primary, #191F28)' }}>{chartData.values.length}일</div>
        </div>
        {chartData.coverage < 1 && (
          <div>
            <div style={{ color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 2 }}>계산한 종목</div>
            <div style={{ fontWeight: 700, color: 'var(--color-warning, #FF9500)' }}>{chartData.coverageText}</div>
          </div>
        )}
      </div>
      <FxStaleNotice style={{ marginTop: 8 }} />
    </div>
  );
}
