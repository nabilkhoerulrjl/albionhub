import { useEffect, useRef, useState } from 'react';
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

interface GoldChartProps {
  candles: OhlcCandle[];
  line: LinePoint[];
  rawLine: LinePoint[];
  sma7d: LinePoint[];
  sma14d: LinePoint[];
  sma30d: LinePoint[];
  activeAlerts: PriceAlert[];
  basePrice: number | null;
  timeframe: TimeframeId;
  interval: CandleIntervalId;
  chartMode: ChartMode;
  theme: ThemeMode;
  loading: boolean;
  onTimeframeChange: (tf: TimeframeId) => void;
  onIntervalChange: (iv: CandleIntervalId) => void;
  onChartModeChange: (mode: ChartMode) => void;
}

interface HoverOhlc {
  kind: 'ohlc';
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface HoverPoint {
  kind: 'point';
  time: number;
  value: number;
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

  const candleLookupRef = useRef<Map<number, OhlcCandle>>(new Map());
  const rawLookupRef = useRef<Map<number, number>>(new Map());
  const lineLookupRef = useRef<Map<number, number>>(new Map());
  const chartModeRef = useRef<ChartMode>(chartMode);
  const latestReadoutRef = useRef<HoverReadout | null>(null);

  const [hoverData, setHoverData] = useState<HoverReadout | null>(null);
  const [showSma7d, setShowSma7d] = useState(false);
  const [showSma14d, setShowSma14d] = useState(false);
  const [showSma30d, setShowSma30d] = useState(false);

  const activeBaselineData = rawLine.length > 0 ? rawLine : line;
  const effectiveBasePrice =
    basePrice ?? (activeBaselineData.length > 0 ? activeBaselineData[0].value : 0);

  useEffect(() => {
    chartModeRef.current = chartMode;
  }, [chartMode]);

  // Build lookup maps & default readout
  useEffect(() => {
    const cMap = new Map<number, OhlcCandle>();
    for (const c of candles) cMap.set(c.time, c);
    candleLookupRef.current = cMap;

    const rMap = new Map<number, number>();
    for (const pt of activeBaselineData) rMap.set(pt.time, pt.value);
    rawLookupRef.current = rMap;

    const lMap = new Map<number, number>();
    for (const pt of line) lMap.set(pt.time, pt.value);
    lineLookupRef.current = lMap;

    let nextLatest: HoverReadout | null = null;
    if (chartMode === 'candlestick' && candles.length > 0) {
      const last = candles[candles.length - 1];
      nextLatest = {
        kind: 'ohlc',
        time: last.time,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
      };
    } else if (chartMode === 'baseline' && activeBaselineData.length > 0) {
      const last = activeBaselineData[activeBaselineData.length - 1];
      nextLatest = { kind: 'point', time: last.time, value: last.value };
    } else if (chartMode === 'area' && line.length > 0) {
      const last = line[line.length - 1];
      nextLatest = { kind: 'point', time: last.time, value: last.value };
    }

    latestReadoutRef.current = nextLatest;
    setHoverData(nextLatest);
  }, [candles, line, activeBaselineData, chartMode]);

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
          });
        }
      } else if (mode === 'baseline') {
        const val = rawLookupRef.current.get(ts);
        if (val !== undefined) {
          setHoverData({ kind: 'point', time: ts, value: val });
        }
      } else {
        const val = lineLookupRef.current.get(ts);
        if (val !== undefined) {
          setHoverData({ kind: 'point', time: ts, value: val });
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
      activeBaselineData.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value }))
    );

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    areaSeries.setData(line.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma7dSeries.setData(sma7d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma14dSeries.setData(sma14d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));
    sma30dSeries.setData(sma30d.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })));

    if (candles.length > 0 || activeBaselineData.length > 0) {
      chart.timeScale().fitContent();
    }
  }, [candles, line, activeBaselineData, sma7d, sma14d, sma30d, effectiveBasePrice, theme]);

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

  const hasData = candles.length > 0 || activeBaselineData.length > 0;

  return (
    <section className="metis-card overflow-hidden">
      {/* Stockbit-style Toolbar */}
      <div className="chart-toolbar">
        {/* Timeframe Selector */}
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

        {/* Interval & 3-Type Chart Mode Selector */}
        <div className="d-flex flex-wrap align-items-center gap-2">
          {chartMode !== 'baseline' ? (
            <>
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
            </>
          ) : (
            <span
              className="badge text-bg-secondary bg-opacity-10 text-body-secondary border"
              style={{ fontSize: '0.72rem', fontWeight: 500 }}
              title="Baseline chart plots every recorded AODP price tick against the period open reference line"
            >
              Base {effectiveBasePrice > 0 ? effectiveBasePrice.toLocaleString('en-US') : '—'}
            </span>
          )}

          <div className="pill-group ms-1" role="group" aria-label="Chart style">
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
          </div>
        )}

        {hoverData && hoverData.kind === 'point' && (
          <div className="ohlc-legend font-mono">
            <span className="text-body-secondary">{formatCrosshairTime(hoverData.time)}</span>
            <span>
              1 Gold ={' '}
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
                {hoverData.value.toLocaleString('en-US')} Silver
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
