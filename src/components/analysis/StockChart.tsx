'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useDarkMode } from '@/hooks/useDarkMode';
import type { Time, UTCTimestamp, ISeriesApi } from 'lightweight-charts';
import type { CandleRaw } from '@/config/constants';
import type { ChartView } from '@/lib/chartTechnicalContext';
import styles from './StockChart.module.css';
import { stockQuoteZone } from '@/lib/stockDetailQuote';
import { tradingDate } from '@/lib/intradayCandles';

// 차트 캔버스 테마 — lightweight-charts는 CSS 변수를 못 받으므로 모드별 concrete hex.
// 보더는 실행 시 CSS 토큰의 실제 색을 읽는다. CSS 변수 문자열을 캔버스에 넘기지 않는다.
// 캔들 상승=빨강/하락=파랑(한국 컨벤션)은 테마와 무관하게 고정.
const CHART_THEME = {
  light: { bg: '#FFFFFF', text: '#667180', grid: '#F2F4F6', line: '#4E5968' },
  dark: { bg: '#1A1D2E', text: '#ADB3BF', grid: '#2A2D3D', line: '#E8E8ED' },
} as const;

// 기준선 색 — 중립 회색(손익색·브랜드색 아님, 신호 오인 차단). 테마 무관 가독.
const GUIDE_COLOR = 'rgba(139, 149, 161, 0.5)';

const fmtPrice = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const fmtVol = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : `${n}`;

type ChartLegend = { date: string; o: number; h: number; l: number; c: number; v: number; chgPct: number | null };

interface StockChartProps {
  raw: CandleRaw;
  sma5: number[];
  sma20: number[];
  sma60: number[];
  level?: 'basic' | 'detail';
  bollingerBands?: { middle: number; upper: number; lower: number }[];
  macdData?: { macd: number[]; signal: number[]; histogram: number[] };
  rsiData?: number[];
  visibleBars?: number; // 0 = fit all
  currency?: 'KRW' | 'USD';
  intradayTimeZone?: string;
  sessionEnd?: number;
  previousClose?: number;
  analysisViews?: readonly ChartView[];
  referencePrices?: { price: number; title: string }[];
}

/** Required by the Lightweight Charts license (Apache-2.0 attribution + a link to TradingView). */
export const TRADINGVIEW_CREDIT = (
  <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" title="TradingView Lightweight Charts™ Copyright (c) TradingView, Inc." style={{ color: 'inherit' }}>
    차트 TradingView
  </a>
);

export default function StockChart({
  raw, sma5, sma20, sma60,
  level = 'basic',
  bollingerBands,
  macdData,
  rsiData,
  visibleBars = 60,
  currency = 'USD',
  intradayTimeZone,
  sessionEnd,
  previousClose,
  analysisViews,
  referencePrices,
}: StockChartProps) {
  const showCandles = level === 'detail' || !!analysisViews?.includes('candles');
  const showVolume = level === 'detail' || !!analysisViews?.includes('volume');
  const showAverages = level === 'detail' || !!analysisViews?.includes('trend');
  const showBollinger = level === 'detail' || !!analysisViews?.includes('bollinger');
  const showMacd = level === 'detail' || !!analysisViews?.includes('macd');
  const showRsi = level === 'detail' || !!analysisViews?.includes('rsi');
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof import('lightweight-charts').createChart> | null>(null);
  const macdContainerRef = useRef<HTMLDivElement>(null);
  const macdChartRef = useRef<ReturnType<typeof import('lightweight-charts').createChart> | null>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const rsiChartRef = useRef<ReturnType<typeof import('lightweight-charts').createChart> | null>(null);
  const observersRef = useRef<ResizeObserver[]>([]);
  const { darkMode } = useDarkMode();
  const [legend, setLegend] = useState<ChartLegend | null>(null);
  const [spoken, setSpoken] = useState('');
  const keyboard = useRef<((event: KeyboardEvent<HTMLDivElement>) => void) | null>(null);
  const helpId = useId();
  const smallVolume = level === 'basic' && !showVolume && !analysisViews?.length && raw.v.some(value => value > 0);
  const dailyDate = useMemo(() => raw.t.length && !intradayTimeZone
    ? tradingDate(raw.t[raw.t.length - 1], stockQuoteZone(currency)) : null, [raw.t, intradayTimeZone, currency]);

  useEffect(() => {
    if (!containerRef.current || !raw?.t?.length) return;
    const fallbackTheme = darkMode ? CHART_THEME.dark : CHART_THEME.light;
    const css = getComputedStyle(containerRef.current);
    const color = (token: string, fallback: string) => css.getPropertyValue(token).trim() || fallback;
    const theme = { bg: color('--surface', fallbackTheme.bg), text: color('--text-secondary', fallbackTheme.text), grid: color('--border-light', fallbackTheme.grid), line: color('--brand-primary', fallbackTheme.line) };
    const borderColor = theme.grid;
    const chartHeight = (width: number) => level === 'detail' ? 220 : width <= 460 ? 190 : 248;

    const dailyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: stockQuoteZone(currency), year:'numeric', month:'2-digit', day:'2-digit' });
    const clockFormat = intradayTimeZone ? new Intl.DateTimeFormat('ko-KR', {
      timeZone: intradayTimeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }) : null;
    const toTime = (timestamp: number): Time => intradayTimeZone ? timestamp as UTCTimestamp : dailyFormat.format(timestamp * 1000);
    const timeLabel = (time: Time) => typeof time === 'number' && clockFormat ? clockFormat.format(time * 1000) : String(time);
    let isMounted = true;

    import('lightweight-charts').then((LightweightCharts) => {
      if (!isMounted || !containerRef.current) return;

      // Clean up previous charts & observers
      if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }
      if (macdChartRef.current) { macdChartRef.current.remove(); macdChartRef.current = null; }
      if (rsiChartRef.current) { rsiChartRef.current.remove(); rsiChartRef.current = null; }
      observersRef.current.forEach(ro => ro.disconnect());
      observersRef.current = [];

      const chartOpts = {
        width: containerRef.current.clientWidth,
        height: chartHeight(containerRef.current.clientWidth),
        layout: {
          background: { type: LightweightCharts.ColorType.Solid, color: theme.bg },
          textColor: theme.text,
          fontFamily: "'Pretendard Variable', sans-serif",
          fontSize: 11,
          // The logo sat on top of the price line; the license's TradingView link is in TRADINGVIEW_CREDIT.
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: theme.grid, visible: level === 'detail' },
          horzLines: { color: theme.grid },
        },
        crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
        rightPriceScale: { borderColor, borderVisible: false },
        timeScale: { borderColor, lockVisibleTimeRangeOnResize: true, timeVisible: !!intradayTimeZone, secondsVisible: false, ...(intradayTimeZone ? { tickMarkFormatter: timeLabel } : {}) },
        localization: { locale: 'ko-KR', ...(intradayTimeZone ? { timeFormatter: timeLabel } : {}), priceFormatter: (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: currency === 'KRW' ? 0 : 2 }) },
        handleScroll: { vertTouchDrag: false },
      };

      const chart = LightweightCharts.createChart(containerRef.current, chartOpts);
      chartRef.current = chart;

      const priceFormat = { type: 'price' as const, precision: currency === 'KRW' ? 0 : 2, minMove: currency === 'KRW' ? 1 : 0.01 };
      // The basic view answers how the closing price changed. Technical detail is opt-in.
      const candleData = raw.t.map((t, i) => ({
        time: toTime(t),
        open: raw.o[i], high: raw.h[i], low: raw.l[i], close: raw.c[i],
      }));
      const markReferences = (series: Pick<ISeriesApi<'Line'>, 'createPriceLine'>) => referencePrices?.forEach(point => series.createPriceLine({ price: point.price,
        color: theme.text, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: point.title }));
      let primary: ISeriesApi<'Line'> | ISeriesApi<'Candlestick'>;
      if (!showCandles) {
        const closingSeries = chart.addSeries(LightweightCharts.LineSeries, {
          color: theme.line, lineWidth: 2, pointMarkersVisible: raw.t.length === 1, priceLineVisible: false, lastValueVisible: false, priceFormat,
        });
        const closes: { time: Time; value?: number }[] = candleData.map(day => ({ time: day.time, value: day.close }));
        // The provider's dated session boundary can reserve space for trading still to come.
        // Whitespace has a time but no price. It must never enter OHLC, return or volume calculations.
        const last = raw.t[raw.t.length - 1];
        if (intradayTimeZone && sessionEnd && sessionEnd > last && sessionEnd - last <= 12 * 3600) {
          for (let t = (Math.floor(last / 300) + 1) * 300; t < sessionEnd; t += 300) closes.push({ time: toTime(t) });
          closes.push({ time: toTime(sessionEnd) });
        }
        closingSeries.setData(closes);
        markReferences(closingSeries);
        primary = closingSeries;
      } else {
      const candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, {
        upColor: '#EF4452',
        downColor: '#3182F6',
        borderUpColor: '#EF4452',
        borderDownColor: '#3182F6',
        wickUpColor: '#EF4452',
        wickDownColor: '#3182F6',
        priceFormat,
      });
      candleSeries.setData(candleData);
      markReferences(candleSeries);
      primary = candleSeries;
      }
      if (intradayTimeZone && previousClose !== undefined) primary.createPriceLine({
        price: previousClose, color: GUIDE_COLOR, lineStyle: LightweightCharts.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '',
      });

      // Volume
      if (showVolume || smallVolume) {
      const volSeries = chart.addSeries(LightweightCharts.HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
        priceLineVisible: false,
        lastValueVisible: !smallVolume,
      });
      volSeries.priceScale().applyOptions({
        scaleMargins: { top: smallVolume ? 0.94 : 0.85, bottom: 0 },
      });
      const volData = raw.t.map((t, i) => ({
        time: toTime(t),
        value: raw.v[i],
        color: smallVolume || raw.c[i] === raw.o[i] ? color('--text-disabled', '#B0B8C1') : raw.c[i] > raw.o[i] ? 'rgba(239,68,82,0.3)' : 'rgba(49,130,246,0.3)',
      }));
      volSeries.setData(volData);
      }

      // 크로스헤어 OHLC 판독(학습용) — 캔들 호버 시 그날 시/고/저/종·거래량·전일대비.
      // logical index로 매칭(string/BusinessDay time 포맷 차이에 안전).
      let keyboardIndex: number | null = null;
      function legendAt(index: number) {
        const day = candleData[index];
        const prev = candleData[index - 1]?.close;
        return { date: timeLabel(day.time), o: day.open, h: day.high, l: day.low, c: day.close,
          v: raw.v[index] ?? 0, chgPct: prev > 0 ? (day.close / prev - 1) * 100 : null };
      }
      keyboard.current = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const range = chart.timeScale().getVisibleLogicalRange();
        const first = Math.max(0, Math.min(candleData.length - 1, Math.ceil(range?.from ?? 0)));
        const last = Math.max(first, Math.min(candleData.length - 1, Math.floor(range?.to ?? candleData.length - 1)));
        const step = event.key === 'ArrowLeft' ? -1 : 1;
        keyboardIndex = event.key === 'Home' ? first : event.key === 'End' ? last :
          Math.max(first, Math.min(last, keyboardIndex === null ? last : keyboardIndex + step));
        const point = candleData[keyboardIndex];
        chart.setCrosshairPosition(point.close, point.time, primary);
        const selected = legendAt(keyboardIndex);
        setLegend(selected);
        setSpoken(selected.date + ' ' + fmtPrice(selected.c) + (currency === 'KRW' ? '원' : '달러'));
      };
      chart.subscribeCrosshairMove((param) => {
        if (!isMounted) return;
        const li = param.logical;
        if (li == null || !param.point || li < 0 || li >= candleData.length) {
          setLegend(null);
          return;
        }
        const idx = Math.round(li);
        if (idx < 0 || idx >= candleData.length) { setLegend(null); return; }
        setLegend(legendAt(idx));
      });

      // SMA lines helper
      const addLine = (arr: number[], startIdx: number, color: string, width: number = 1) => {
        const line = chart.addSeries(LightweightCharts.LineSeries, {
          color,
          lineWidth: width as 1 | 2 | 3 | 4,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          pointMarkersVisible: arr.length === 1,
        });
        const data = arr.map((v, i) => ({
          time: toTime(raw.t[startIdx + i]),
          value: v,
        }));
        line.setData(data);
      };

      if (showAverages && sma20.length && !(intradayTimeZone && showBollinger && bollingerBands?.length)) addLine(sma20, raw.t.length - sma20.length, '#ffa726', 1);
      if (showAverages && sma60.length) addLine(sma60, raw.t.length - sma60.length, '#a29bfe', 1);

      // Detail: also show MA 5
      if (showAverages && sma5.length) {
        addLine(sma5, raw.t.length - sma5.length, '#4fc3f7', 1);
      }

      // Detail: Bollinger Bands
      if (showBollinger && bollingerBands && bollingerBands.length) {
        const startIdx = raw.t.length - bollingerBands.length;
        const upperLine = chart.addSeries(LightweightCharts.LineSeries, {
          color: 'rgba(139, 149, 161, 0.4)',
          lineWidth: 1,
          lineStyle: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        const lowerLine = chart.addSeries(LightweightCharts.LineSeries, {
          color: 'rgba(139, 149, 161, 0.4)',
          lineWidth: 1,
          lineStyle: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        upperLine.setData(bollingerBands.map((b, i) => ({
          time: toTime(raw.t[startIdx + i]),
          value: b.upper,
        })));
        lowerLine.setData(bollingerBands.map((b, i) => ({
          time: toTime(raw.t[startIdx + i]),
          value: b.lower,
        })));
        // 볼린저 중심선(20일 이동평균 기준) — 학습 스캐폴딩, 중립 회색 점선
        const midLine = chart.addSeries(LightweightCharts.LineSeries, {
          color: intradayTimeZone && showAverages ? '#ffa726' : GUIDE_COLOR, lineWidth: 1, lineStyle: 2,
          priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        midLine.setData(bollingerBands.map((b, i) => ({
          time: toTime(raw.t[startIdx + i]),
          value: b.middle,
        })));
      }

      // Set visible range: default 3M (60 bars), 0 = fit all
      const dataLength = candleData.length;
      if (visibleBars > 0 && dataLength > visibleBars) {
        chart.timeScale().setVisibleLogicalRange({
          from: dataLength - visibleBars,
          to: dataLength - 1,
        });
      } else if (dataLength > 1) {
        // Leave room on both sides so the first and last time labels are not cut in half
        // (2026-12-08: ":00"/"15:(" at 390px, then "9:00" at 320px). Sized in pixels, since a label is
        // ~36px wide whatever the bar count: half a label is ~18px of the plot (width minus the price scale).
        const plotWidth = Math.max(120, (containerRef.current?.clientWidth ?? 360) - 64);
        const pad = Math.max(2, Math.ceil(dataLength * 0.05), Math.ceil(22 * dataLength / plotWidth));
        chart.timeScale().setVisibleLogicalRange({ from: -pad, to: dataLength - 1 + pad });
      } else {
        chart.timeScale().fitContent();
      }

      // Resize observer for main chart
      const ro = new ResizeObserver(entries => {
        for (const e of entries) {
          if (chartRef.current) chartRef.current.resize(e.contentRect.width, chartHeight(e.contentRect.width));
        }
      });
      ro.observe(containerRef.current!);
      observersRef.current.push(ro);

      // MACD sub-chart (detail only)
      if (showMacd && macdData && macdContainerRef.current) {
        const macdChart = LightweightCharts.createChart(macdContainerRef.current, {
          width: macdContainerRef.current.clientWidth,
          height: 100,
          layout: {
            background: { type: LightweightCharts.ColorType.Solid, color: theme.bg },
            textColor: theme.text,
            fontFamily: "'Pretendard Variable', sans-serif",
            fontSize: 10,
            attributionLogo: false,
          },
          grid: { vertLines: { color: theme.grid }, horzLines: { color: theme.grid } },
          rightPriceScale: { borderColor },
          timeScale: { borderColor, lockVisibleTimeRangeOnResize: true, timeVisible: false },
        });
        macdChartRef.current = macdChart;

        const histStart = raw.t.length - macdData.histogram.length;
        const histSeries = macdChart.addSeries(LightweightCharts.HistogramSeries, {
          priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
        });
        histSeries.setData(macdData.histogram.map((v, i) => ({
          time: toTime(raw.t[histStart + i]),
          value: v,
          color: v >= 0 ? 'rgba(239,68,82,0.4)' : 'rgba(49,130,246,0.4)',
        })));

        const macdStart = raw.t.length - macdData.macd.length;
        const macdLineSeries = macdChart.addSeries(LightweightCharts.LineSeries, {
          color: '#3182F6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        macdLineSeries.setData(macdData.macd.map((v, i) => ({
          time: toTime(raw.t[macdStart + i]), value: v,
        })));
        // 0 기준선 — MACD가 0 위/아래(추세 전환 참고). 중립 회색 점선.
        macdLineSeries.createPriceLine({ price: 0, color: GUIDE_COLOR, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '0' });

        const signalStart = raw.t.length - macdData.signal.length;
        const signalLineSeries = macdChart.addSeries(LightweightCharts.LineSeries, {
          color: '#ffa726', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        signalLineSeries.setData(macdData.signal.map((v, i) => ({
          time: toTime(raw.t[signalStart + i]), value: v,
        })));

        // Sync visible range with main chart
        if (visibleBars > 0 && dataLength > visibleBars) {
          macdChart.timeScale().setVisibleLogicalRange({ from: dataLength - visibleBars, to: dataLength - 1 });
        } else {
          macdChart.timeScale().fitContent();
        }

        const ro2 = new ResizeObserver(entries => {
          for (const e of entries) {
            if (macdChartRef.current) macdChartRef.current.resize(e.contentRect.width, 100);
          }
        });
        ro2.observe(macdContainerRef.current!);
        observersRef.current.push(ro2);
      }

      // RSI sub-chart (detail only)
      if (showRsi && rsiData && rsiData.length && rsiContainerRef.current) {
        const rsiChart = LightweightCharts.createChart(rsiContainerRef.current, {
          width: rsiContainerRef.current.clientWidth,
          height: 80,
          layout: {
            background: { type: LightweightCharts.ColorType.Solid, color: theme.bg },
            textColor: theme.text,
            fontFamily: "'Pretendard Variable', sans-serif",
            fontSize: 10,
            attributionLogo: false,
          },
          grid: { vertLines: { color: theme.grid }, horzLines: { color: theme.grid } },
          rightPriceScale: { borderColor },
          timeScale: { borderColor, lockVisibleTimeRangeOnResize: true, timeVisible: false },
        });
        rsiChartRef.current = rsiChart;

        const rsiStart = raw.t.length - rsiData.length;
        const rsiLineSeries = rsiChart.addSeries(LightweightCharts.LineSeries, {
          color: '#a29bfe', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        rsiLineSeries.setData(rsiData.map((v, i) => ({
          time: toTime(raw.t[rsiStart + i]), value: v,
        })));
        // 과열 70 / 과매도 30 기준선 — 중립 회색 점선, 임계값 명칭만(행동 유발 표현 금지)
        rsiLineSeries.createPriceLine({ price: 70, color: GUIDE_COLOR, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '과열 70' });
        rsiLineSeries.createPriceLine({ price: 30, color: GUIDE_COLOR, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '과매도 30' });

        // Sync visible range
        if (visibleBars > 0 && dataLength > visibleBars) {
          rsiChart.timeScale().setVisibleLogicalRange({ from: dataLength - visibleBars, to: dataLength - 1 });
        } else {
          rsiChart.timeScale().fitContent();
        }

        const ro3 = new ResizeObserver(entries => {
          for (const e of entries) {
            if (rsiChartRef.current) rsiChartRef.current.resize(e.contentRect.width, 80);
          }
        });
        ro3.observe(rsiContainerRef.current!);
        observersRef.current.push(ro3);
      }
    });

    return () => {
      isMounted = false; keyboard.current = null;
      if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }
      if (macdChartRef.current) { macdChartRef.current.remove(); macdChartRef.current = null; }
      if (rsiChartRef.current) { rsiChartRef.current.remove(); rsiChartRef.current = null; }
      observersRef.current.forEach(ro => ro.disconnect());
      observersRef.current = [];
    };
  }, [raw, sma5, sma20, sma60, level, bollingerBands, macdData, rsiData, visibleBars, darkMode, currency, intradayTimeZone, sessionEnd, previousClose, showCandles, showVolume, smallVolume, showAverages, showBollinger, showMacd, showRsi, referencePrices]);

  return (
    <div className={styles.plot}>
      <div className="relative">
        <span className="sr-only" id={helpId}>왼쪽·오른쪽 화살표로 가격을 확인할 수 있어요. Home과 End 키로 처음과 마지막 가격으로 이동해요.</span>
        <span className="sr-only" role="status">{spoken}</span>
        <div ref={containerRef} role="img" tabIndex={0} aria-describedby={helpId} onKeyDown={event => keyboard.current?.(event)}
          onBlur={() => { chartRef.current?.clearCrosshairPosition(); setLegend(null); setSpoken(''); }} aria-label={intradayTimeZone ? `거래소 현지 시각 기준 5분 간격 ${showCandles ? '캔들' : '가격 흐름'}${showVolume ? '·거래량' : ''} 차트` : level === 'basic' ? '날짜별 종가 추이. 아래에서 기간과 가격 범위를 확인할 수 있어요.' : '일별 캔들 및 거래량 차트'} className={styles.canvas} />
        {legend && (
          <div
            className="absolute pointer-events-none"
            style={{
              top: 8, left: 8, zIndex: 2,
              background: 'var(--surface, #FFFFFF)',
              border: '1px solid var(--border-light, #F2F4F6)',
              borderRadius: 8, padding: '6px 10px',
              fontSize: 11, lineHeight: 1.5,
              color: 'var(--text-secondary, #8B95A1)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <div style={{ color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 2 }}>{legend.date}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {showCandles && <><span>시가 {fmtPrice(legend.o)}</span><span>고가 {fmtPrice(legend.h)}</span><span>저가 {fmtPrice(legend.l)}</span></>}
              <span style={{ color: 'var(--text-primary, #191F28)', fontWeight: 700 }}>{intradayTimeZone ? '가격' : '종가'} {fmtPrice(legend.c)}</span>
              {legend.chgPct != null && (
                <span style={{ color: legend.chgPct === 0 ? 'var(--text-secondary)' : legend.chgPct > 0 ? 'var(--color-gain, #EF4452)' : 'var(--color-loss, #3182F6)', fontWeight: 700 }}>
                  {legend.chgPct > 0 ? '+' : ''}{legend.chgPct.toFixed(2)}%{intradayTimeZone ? ' · 직전 구간 대비' : ''}
                </span>
              )}
            </div>
            {showVolume && <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>거래량 {fmtVol(legend.v)}</div>}
          </div>
        )}
      </div>

      {showMacd && macdData && (
        <>
          <div className="text-[11px] text-[#B0B8C1] mt-3 mb-1 font-medium">MACD</div>
          <div ref={macdContainerRef} className="w-full rounded-lg overflow-hidden" />
        </>
      )}

      {showRsi && rsiData && rsiData.length > 0 && (
        <>
          <div className="text-[11px] text-[#B0B8C1] mt-3 mb-1 font-medium">RSI</div>
          <div ref={rsiContainerRef} className="w-full rounded-lg overflow-hidden" />
        </>
      )}

      {intradayTimeZone ? null : level === 'basic' ? <p className={styles.source}>일별 가격 · {dailyDate} 거래일까지 · Yahoo Finance · {TRADINGVIEW_CREDIT}</p> : <div className="flex gap-4 mt-2 text-[11px] text-[#8B95A1] justify-center flex-wrap">
        {sma20.length > 0 && <span><span className="text-[#ffa726]">━</span> 20일</span>}
        {sma60.length > 0 && <span><span className="text-[#a29bfe]">━</span> 60일</span>}
        {level === 'detail' && sma5.length > 0 && <span><span className="text-[#4fc3f7]">━</span> 5일</span>}
        {level === 'detail' && !!bollingerBands?.length && (
          <span><span className="text-[#8B95A1]">┄</span> 볼린저</span>
        )}
        <span>{TRADINGVIEW_CREDIT}</span>
      </div>}
    </div>
  );
}
