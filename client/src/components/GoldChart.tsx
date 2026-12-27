import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  INTERVAL_OPTIONS,
  TIMEFRAME_OPTIONS,
  type CandleIntervalId,
  type ChartMode,
  type LinePoint,
  type OhlcCandle,
  type PriceAlert,
  type ThemeMode,
  type TimeframeId,
} from '../types/gold';

type ChartPriceView = 'avg' | 'buy' | 'sell';

interface GoldChartProps {
  candles: OhlcCandle[];
  line: LinePoint[];
  rawLine: LinePoint[];
  sma7d: LinePoint[];
  sma14d: LinePoint[];
  sma30d: LinePoint[];
  activeAlerts: PriceAlert[];
  basePrice: number | null;
  spreadPercent: number;
  timeframe: TimeframeId;
  interval: CandleIntervalId;
  chartMode: ChartMode;
  theme: ThemeMode;
  loading: boolean;
  onTimeframeChange: (tf: TimeframeId) => void;
  onIntervalChange: (iv: CandleIntervalId) => void;
  onChartModeChange: (mode: ChartMode) => void;
}

function calcBuyFromAvg(avg: number, spreadPct: number): number {
  return Math.round(avg * (1 + spreadPct / 200));
}

function calcSellFromAvg(avg: number, spreadPct: number): number {
  return Math.round(avg * (1 - spreadPct / 200));
}

function shiftPrice(avg: number, view: ChartPriceView, spreadPct: number): number {
  if (view === 'buy') return calcBuyFromAvg(avg, spreadPct);
  if (view === 'sell') return calcSellFromAvg(avg, spreadPct);
  return avg;
}

interface HoverOhlc {
  kind: 'ohlc';
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  avgClose: number;
}

interface HoverPoint {
  kind: 'point';
  time: number;
  value: number;
  avgValue: number;
}

type HoverReadout = HoverOhlc | HoverPoint;

function formatCrosshairTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function GoldChart({
  candles,
  line,
  rawLine,
  sma7d,
  sma14d,
  sma30d,
  activeAlerts,
  basePrice,
  spreadPercent,
  timeframe,
  interval,
  chartMode,
  theme,
  loading,
  onTimeframeChange,
  onIntervalChange,
  onChartModeChange,
}: GoldChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const baselineSeriesRef = useRef<ISeriesApi<'Baseline'> | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const areaSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const sma7dSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const sma14dSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const sma30dSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const basePriceLineRef = useRef<IPriceLine | null>(null);
  const alertPriceLinesRef = useRef<Array<{ series: ISeriesApi<'Baseline' | 'Candlestick' | 'Area'>; line: IPriceLine }>>([]);

  const candleLookupRef = useRef<Map<number, OhlcCandle & { avgClose: number }>>(new Map());
  const rawLookupRef = useRef<Map<number, { value: number; avgValue: number }>>(new Map());
  const lineLookupRef = useRef<Map<number, { value: number; avgValue: number }>>(new Map());
  const chartModeRef = useRef<ChartMode>(chartMode);
  const latestReadoutRef = useRef<HoverReadout | null>(null);

  const [hoverData, setHoverData] = useState<HoverReadout | null>(null);
  const [priceView, setPriceView] = useState<ChartPriceView>('avg');
  const [showSma7d, setShowSma7d] = useState(false);
  const [showSma14d, setShowSma14d] = useState(false);
  const [showSma30d, setShowSma30d] = useState(false);

  const rawBaselineSource = rawLine.length > 0 ? rawLine : line;

  const displayBaselineData = useMemo(
    () =>
      rawBaselineSource.map((pt) => ({
        time: pt.time,
        value: shiftPrice(pt.value, priceView, spreadPercent),
        avgValue: pt.value,
      })),
    [rawBaselineSource, priceView, spreadPercent]
  );

  const displayLineData = useMemo(
    () =>
      line.map((pt) => ({
        time: pt.time,
        value: shiftPrice(pt.value, priceView, spreadPercent),
        avgValue: pt.value,
      })),
    [line, priceView, spreadPercent]
  );

  const displayCandles = useMemo(
    () =>
      candles.map((c) => ({
        time: c.time,
        open: shiftPrice(c.open, priceView, spreadPercent),
        high: shiftPrice(c.high, priceView, spreadPercent),
        low: shiftPrice(c.low, priceView, spreadPercent),
        close: shiftPrice(c.close, priceView, spreadPercent),
        samples: c.samples,
        avgClose: c.close,
      })),
    [candles, priceView, spreadPercent]
  );

  const displaySma7d = useMemo(
    () => sma7d.map((pt) => ({ time: pt.time, value: shiftPrice(pt.value, priceView, spreadPercent) })),
    [sma7d, priceView, spreadPercent]
  );
  const displaySma14d = useMemo(
    () => sma14d.map((pt) => ({ time: pt.time, value: shiftPrice(pt.value, priceView, spreadPercent) })),
    [sma14d, priceView, spreadPercent]
  );
  const displaySma30d = useMemo(
    () => sma30d.map((pt) => ({ time: pt.time, value: shiftPrice(pt.value, priceView, spreadPercent) })),
    [sma30d, priceView, spreadPercent]
  );

  const effectiveBasePrice =
    basePrice !== null
      ? shiftPrice(basePrice, priceView, spreadPercent)
      : displayBaselineData.length > 0
        ? displayBaselineData[0].value
        : 0;

  useEffect(() => {
    chartModeRef.current = chartMode;
  }, [chartMode]);

  // Build lookup maps & default readout
  useEffect(() => {
    const cMap = new Map<number, OhlcCandle & { avgClose: number }>();
    for (const c of displayCandles) cMap.set(c.time, c);
    candleLookupRef.current = cMap;

    const rMap = new Map<number, { value: number; avgValue: number }>();
    for (const pt of displayBaselineData) rMap.set(pt.time, { value: pt.value, avgValue: pt.avgValue });
    rawLookupRef.current = rMap;

    const lMap = new Map<number, { value: number; avgValue: number }>();
    for (const pt of displayLineData) lMap.set(pt.time, { value: pt.value, avgValue: pt.avgValue });
    lineLookupRef.current = lMap;

    let nextLatest: HoverReadout | null = null;
    if (chartMode === 'candlestick' && displayCandles.length > 0) {
      const last = displayCandles[displayCandles.length - 1];
      nextLatest = {
        kind: 'ohlc',
        time: last.time,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        avgClose: last.avgClose,
      };
    } else if (chartMode === 'baseline' && displayBaselineData.length > 0) {
      const last = displayBaselineData[displayBaselineData.length - 1];
      nextLatest = { kind: 'point', time: last.time, value: last.value, avgValue: last.avgValue };
    } else if (chartMode === 'area' && displayLineData.length > 0) {
      const last = displayLineData[displayLineData.length - 1];
      nextLatest = { kind: 'point', time: last.time, value: last.value, avgValue: last.avgValue };
    }

    latestReadoutRef.current = nextLatest;
    setHoverData(nextLatest);
  }, [displayCandles, displayLineData, displayBaselineData, chartMode]);

  // Create chart once & handle ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isDark = theme === 'dark';
    const isBaseline = chartMode === 'baseline';
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 480,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#18181b' : '#ffffff' },
        textColor: isDark ? '#a1a1aa' : '#52525b',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        fontSize: 12,
      },
      grid: {
        vertLines: { visible: !isBaseline, color: isDark ? '#27272a' : '#f4f4f5' },
        horzLines: { visible: !isBaseline, color: isDark ? '#27272a' : '#f4f4f5' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: isDark ? '#52525b' : '#a1a1aa',
          labelBackgroundColor: '#00ab6b',
        },
        horzLine: {
          color: isDark ? '#52525b' : '#a1a1aa',
          labelBackgroundColor: '#00ab6b',
        },
      },
      rightPriceScale: {
        borderVisible: !isBaseline,
        borderColor: isDark ? '#27272a' : '#e4e4e7',
        scaleMargins: { top: 0.14, bottom: 0.1 },
      },
      timeScale: {
        borderColor: isDark ? '#27272a' : '#e4e4e7',
        timeVisible: true,
        secondsVisible: false,
      },
      localization: {
        priceFormatter: (price: number) => `${Math.round(price).toLocaleString('en-US')}`,
      },
    });

    const baselineSeries = chart.addBaselineSeries({
      baseValue: { type: 'price', price: effectiveBasePrice },
      topLineColor: '#00ab6b',
      topFillColor1: 'rgba(0, 171, 107, 0.16)',
      topFillColor2: 'rgba(0, 171, 107, 0.02)',
      bottomLineColor: '#ef4444',
      bottomFillColor1: 'rgba(239, 68, 68, 0.02)',
      bottomFillColor2: 'rgba(239, 68, 68, 0.16)',
      lineWidth: 2,
      priceLineVisible: true,
      priceLineStyle: LineStyle.Dotted,
      lastValueVisible: true,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 4,
      visible: chartMode === 'baseline',
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#16a34a',
      downColor: '#dc2626',
      borderVisible: false,
      wickUpColor: '#16a34a',
      wickDownColor: '#dc2626',
      visible: chartMode === 'candlestick',
    });

    const areaSeries = chart.addAreaSeries({
      lineColor: '#2563eb',
      topColor: 'rgba(37, 99, 235, 0.28)',
      bottomColor: 'rgba(37, 99, 235, 0.01)',
      lineWidth: 2,
      visible: chartMode === 'area',
    });

    const sma7dSeries = chart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: showSma7d,
    });

    const sma14dSeries = chart.addLineSeries({
      color: '#06b6d4',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: showSma14d,
    });

    const sma30dSeries = chart.addLineSeries({
      color: '#8b5cf6',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: showSma30d,
    });

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverData(latestReadoutRef.current);
        return;
      }

      const ts = Number(param.time as Time);
      const mode = chartModeRef.current;

      if (mode === 'candlestick') {
        const found = candleLookupRef.current.get(ts);
        if (found) {
          setHoverData({
            kind: 'ohlc',
            time: found.time,
            open: found.open,
            high: found.high,
            low: found.low,
            close: found.close,
            avgClose: found.avgClose,
          });
        }
      } else if (mode === 'baseline') {
        const pt = rawLookupRef.current.get(ts);
        if (pt !== undefined) {
          setHoverData({ kind: 'point', time: ts, value: pt.value, avgValue: pt.avgValue });
        }
      } else {
        const pt = lineLookupRef.current.get(ts);
        if (pt !== undefined) {
          setHoverData({ kind: 'point', time: ts, value: pt.value, avgValue: pt.avgValue });
        }
      }
    });

    chartRef.current = chart;
    baselineSeriesRef.current = baselineSeries;
    candleSeriesRef.current = candleSeries;
    areaSeriesRef.current = areaSeries;
    sma7dSeriesRef.current = sma7dSeries;
    sma14dSeriesRef.current = sma14dSeries;
    sma30dSeriesRef.current = sma30dSeries;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      baselineSeriesRef.current = null;
      candleSeriesRef.current = null;
      areaSeriesRef.current = null;
      sma7dSeriesRef.current = null;
      sma14dSeriesRef.current = null;
      sma30dSeriesRef.current = null;
      basePriceLineRef.current = null;
      alertPriceLinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync theme & grid style
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isDark = theme === 'dark';
    const isBaseline = chartMode === 'baseline';

    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#18181b' : '#ffffff' },
        textColor: isDark ? '#a1a1aa' : '#52525b',
      },
      grid: {
        vertLines: { visible: !isBaseline, color: isDark ? '#27272a' : '#f4f4f5' },
        horzLines: { visible: !isBaseline, color: isDark ? '#27272a' : '#f4f4f5' },
      },
      rightPriceScale: {
        borderVisible: !isBaseline,
        borderColor: isDark ? '#27272a' : '#e4e4e7',
      },
      timeScale: {
        borderColor: isDark ? '#27272a' : '#e4e4e7',
      },
    });
  }, [theme, chartMode]);

  // Toggle series & SMA visibility
  useEffect(() => {
    baselineSeriesRef.current?.applyOptions({ visible: chartMode === 'baseline' });
    candleSeriesRef.current?.applyOptions({ visible: chartMode === 'candlestick' });
    areaSeriesRef.current?.applyOptions({ visible: chartMode === 'area' });
    sma7dSeriesRef.current?.applyOptions({ visible: showSma7d });
    sma14dSeriesRef.current?.applyOptions({ visible: showSma14d });
    sma30dSeriesRef.current?.applyOptions({ visible: showSma30d });
  }, [chartMode, showSma7d, showSma14d, showSma30d]);

  // Update series data & reference baseline
  useEffect(() => {
    const baselineSeries = baselineSeriesRef.current;
    const candleSeries = candleSeriesRef.current;
    const areaSeries = areaSeriesRef.current;
    const sma7dSeries = sma7dSeriesRef.current;
    const sma14dSeries = sma14dSeriesRef.current;
    const sma30dSeries = sma30dSeriesRef.current;
    const chart = chartRef.current;
    if (
      !baselineSeries ||
      !candleSeries ||
      !areaSeries ||
      !sma7dSeries ||
      !sma14dSeries ||
      !sma30dSeries ||
      !chart
    ) {
      return;
    }

    baselineSeries.applyOptions({
      baseValue: { type: 'price', price: effectiveBasePrice },
    });

    if (basePriceLineRef.current) {
      baselineSeries.removePriceLine(basePriceLineRef.current);
      basePriceLineRef.current = null;
    }
    if (effectiveBasePrice > 0) {
      basePriceLineRef.current = baselineSeries.createPriceLine({
        price: effectiveBasePrice,
        color: theme === 'dark' ? 'rgba(161, 161, 170, 0.45)' : 'rgba(113, 113, 122, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: '',
      });
    }

    baselineSeries.setData(
      displayBaselineData.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value }))
    );

    candleSeries.setData(
      displayCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    areaSeries.setData(displayLineData.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma7dSeries.setData(displaySma7d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma14dSeries.setData(displaySma14d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma30dSeries.setData(displaySma30d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));

    if (displayCandles.length > 0 || displayBaselineData.length > 0) {
      chart.timeScale().fitContent();
    }
  }, [displayCandles, displayLineData, displayBaselineData, displaySma7d, displaySma14d, displaySma30d, effectiveBasePrice, theme]);

  // Draw active Price Alert horizontal target lines directly on the active main series
  useEffect(() => {
    for (const entry of alertPriceLinesRef.current) {
      try {
        entry.series.removePriceLine(entry.line);
      } catch {
        // ignore if already removed
      }
    }
    alertPriceLinesRef.current = [];

    const activeSeries =
      chartMode === 'baseline'
        ? baselineSeriesRef.current
        : chartMode === 'candlestick'
          ? candleSeriesRef.current
          : areaSeriesRef.current;

    if (!activeSeries) return;

    for (const alert of activeAlerts) {
      if (!alert.active) continue;
      const isBuy = alert.direction === 'below';
      const priceLine = activeSeries.createPriceLine({
        price: alert.targetPrice,
        color: isBuy ? '#16a34a' : '#ef4444',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: isBuy ? `Buy ≤ ${alert.targetPrice.toLocaleString('en-US')}` : `Sell ≥ ${alert.targetPrice.toLocaleString('en-US')}`,
      });
      alertPriceLinesRef.current.push({ series: activeSeries, line: priceLine });
    }
  }, [activeAlerts, chartMode]);

  const hasData = displayCandles.length > 0 || displayBaselineData.length > 0;

  return (
    <section className="metis-card overflow-hidden">
      {/* Stockbit-style Toolbar */}
      <div className="chart-toolbar flex-column align-items-stretch gap-2">
        {/* Row 1: Range + SMA (left) | Avg/Buy/Sell + Chart Type (right, always stays on top row) */}
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="text-body-secondary fw-semibold" style={{ fontSize: '0.75rem' }}>
              Range
            </span>
            <div className="pill-group" role="group" aria-label="Chart timeframe">
              {TIMEFRAME_OPTIONS.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`pill-btn ${timeframe === tf ? 'active' : ''}`}
                  onClick={() => onTimeframeChange(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Moving Average Overlay Toggles */}
            <div className="d-inline-flex align-items-center gap-1 ms-1">
              <button
                type="button"
                className={`btn btn-sm py-0 px-2 ${showSma7d ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
                style={{ fontSize: '0.73rem', height: '28px' }}
                onClick={() => setShowSma7d((v) => !v)}
                title="Toggle 7-day (1 week) Simple Moving Average"
              >
                SMA 7D
              </button>
              <button
                type="button"
                className={`btn btn-sm py-0 px-2 ${showSma14d ? 'text-dark' : 'btn-outline-secondary'}`}
                style={{
                  fontSize: '0.73rem',
                  height: '28px',
                  ...(showSma14d ? { backgroundColor: '#06b6d4', borderColor: '#06b6d4' } : {}),
                }}
                onClick={() => setShowSma14d((v) => !v)}
                title="Toggle 14-day (2 weeks) Simple Moving Average"
              >
                SMA 14D
              </button>
              <button
                type="button"
                className={`btn btn-sm py-0 px-2 ${showSma30d ? 'text-white' : 'btn-outline-secondary'}`}
                style={{
                  fontSize: '0.73rem',
                  height: '28px',
                  ...(showSma30d ? { backgroundColor: '#8b5cf6', borderColor: '#8b5cf6' } : {}),
                }}
                onClick={() => setShowSma30d((v) => !v)}
                title="Toggle 30-day (~4 weeks) Simple Moving Average"
              >
                SMA 30D
              </button>
            </div>
          </div>

          {/* Right: Price View (Avg | Buy | Sell) + Chart Type (Baseline | Candle | Area) */}
          <div className="d-flex flex-wrap align-items-center gap-2">
            {chartMode === 'baseline' && (
              <span
                className="badge text-bg-secondary bg-opacity-10 text-body-secondary border d-none d-xl-inline-block"
                style={{ fontSize: '0.72rem', fontWeight: 500 }}
                title="Baseline chart plots every recorded AODP price tick against the period open reference line"
              >
                Base {effectiveBasePrice > 0 ? effectiveBasePrice.toLocaleString('en-US') : '—'}
              </span>
            )}

            <div className="pill-group" role="group" aria-label="Chart price view">
              {(
                [
                  { id: 'avg', label: 'Avg', title: 'Plot AODP Average Trade Price' },
                  { id: 'buy', label: 'Buy', title: 'Plot Estimated Buy Gold (Ask) curve' },
                  { id: 'sell', label: 'Sell', title: 'Plot Estimated Sell Gold (Bid) curve' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pill-btn ${priceView === opt.id ? 'active' : ''}`}
                  onClick={() => setPriceView(opt.id)}
                  title={opt.title}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="pill-group" role="group" aria-label="Chart style">
              <button
                type="button"
                className={`pill-btn d-inline-flex align-items-center gap-1 ${
                  chartMode === 'baseline' ? 'active' : ''
                }`}
                onClick={() => onChartModeChange('baseline')}
                title="Stockbit Baseline chart (default)"
              >
                <i className="bi bi-activity" />
                <span>Baseline</span>
              </button>
              <button
                type="button"
                className={`pill-btn d-inline-flex align-items-center gap-1 ${
                  chartMode === 'candlestick' ? 'active' : ''
                }`}
                onClick={() => onChartModeChange('candlestick')}
                title="Candlestick OHLC chart"
              >
                <i className="bi bi-bar-chart-steps" />
                <span>Candle</span>
              </button>
              <button
                type="button"
                className={`pill-btn d-inline-flex align-items-center gap-1 ${
                  chartMode === 'area' ? 'active' : ''
                }`}
                onClick={() => onChartModeChange('area')}
                title="Area / Line chart"
              >
                <i className="bi bi-graph-up" />
                <span>Area</span>
              </button>
            </div>
          </div>
        </div>

        {/* Row 2 (Candle / Area only): Interval sits cleanly below Range */}
        {chartMode !== 'baseline' && (
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="text-body-secondary fw-semibold" style={{ fontSize: '0.75rem' }}>
              Interval
            </span>
            <div className="pill-group" role="group" aria-label="Candle interval">
              {INTERVAL_OPTIONS.map((iv) => (
                <button
                  key={iv.id}
                  type="button"
                  className={`pill-btn ${interval === iv.id ? 'active' : ''}`}
                  onClick={() => onIntervalChange(iv.id)}
                >
                  {iv.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Chart Canvas Stage */}
      <div className="chart-stage">
        {hoverData && hoverData.kind === 'ohlc' && (
          <div className="ohlc-legend font-mono">
            <span className="text-body-secondary">{formatCrosshairTime(hoverData.time)}</span>
            <span>
              O{' '}
              <strong
                style={{
                  color: hoverData.close >= hoverData.open ? 'var(--bullish)' : 'var(--bearish)',
                }}
              >
                {hoverData.open.toLocaleString('en-US')}
              </strong>
            </span>
            <span>
              H{' '}
              <strong
                style={{
                  color: hoverData.close >= hoverData.open ? 'var(--bullish)' : 'var(--bearish)',
                }}
              >
                {hoverData.high.toLocaleString('en-US')}
              </strong>
            </span>
            <span>
              L{' '}
              <strong
                style={{
                  color: hoverData.close >= hoverData.open ? 'var(--bullish)' : 'var(--bearish)',
                }}
              >
                {hoverData.low.toLocaleString('en-US')}
              </strong>
            </span>
            <span>
              C{' '}
              <strong
                style={{
                  color: hoverData.close >= hoverData.open ? 'var(--bullish)' : 'var(--bearish)',
                }}
              >
                {hoverData.close.toLocaleString('en-US')}
              </strong>
            </span>
            <span className="text-body-secondary">|</span>
            <span style={{ color: 'var(--bullish)' }}>
              Buy ~{calcBuyFromAvg(hoverData.avgClose, spreadPercent).toLocaleString('en-US')}
            </span>
            <span style={{ color: 'var(--bearish)' }}>
              Sell ~{calcSellFromAvg(hoverData.avgClose, spreadPercent).toLocaleString('en-US')}
            </span>
          </div>
        )}

        {hoverData && hoverData.kind === 'point' && (
          <div className="ohlc-legend font-mono">
            <span className="text-body-secondary">{formatCrosshairTime(hoverData.time)}</span>
            <span>
              {priceView === 'buy' ? 'Est. Buy' : priceView === 'sell' ? 'Est. Sell' : 'Avg'}{' '}
              <strong
                style={{
                  color:
                    effectiveBasePrice > 0
                      ? hoverData.value >= effectiveBasePrice
                        ? 'var(--bullish)'
                        : 'var(--bearish)'
                      : 'var(--ink-primary)',
                }}
              >
                {hoverData.value.toLocaleString('en-US')}
              </strong>
            </span>
            {effectiveBasePrice > 0 && (
              <span
                style={{
                  color:
                    hoverData.value >= effectiveBasePrice ? 'var(--bullish)' : 'var(--bearish)',
                }}
              >
                {hoverData.value - effectiveBasePrice >= 0 ? '+' : ''}
                {(hoverData.value - effectiveBasePrice).toLocaleString('en-US')} (
                {hoverData.value - effectiveBasePrice >= 0 ? '+' : ''}
                {(((hoverData.value - effectiveBasePrice) / effectiveBasePrice) * 100).toFixed(2)}
                %)
              </span>
            )}
            <span className="text-body-secondary">|</span>
            <span style={{ color: 'var(--bullish)' }}>
              Buy ~{calcBuyFromAvg(hoverData.avgValue, spreadPercent).toLocaleString('en-US')}
            </span>
            <span style={{ color: 'var(--bearish)' }}>
              Sell ~{calcSellFromAvg(hoverData.avgValue, spreadPercent).toLocaleString('en-US')}
            </span>
          </div>
        )}

        {loading && !hasData && (
          <div className="position-absolute inset-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-2">
            <div className="spinner-border text-primary" role="status" />
            <span className="text-body-secondary small">Loading Gold market history...</span>
          </div>
        )}

        {!loading && !hasData && (
          <div className="position-absolute inset-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-2 text-body-secondary">
            <i className="bi bi-database-slash fs-2" />
            <span>No Gold price data available for this range yet. Syncing from AODP...</span>
          </div>
        )}

        <div ref={containerRef} className="w-100 h-100" />
      </div>
    </section>
  );
}
