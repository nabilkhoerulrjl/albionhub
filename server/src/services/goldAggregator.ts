import type { GoldTick, GoldTradeRecord } from '../db/database.js';

export type TimeframeId = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';
export type CandleIntervalId = '1h' | '4h' | '1d' | '1w';

export interface OhlcCandle {
  time: number; // UTC Unix seconds (bucket start)
  open: number;
  high: number;
  low: number;
  close: number;
  samples: number;
}

export interface LinePoint {
  time: number;
  value: number;
}

export type MarketZone = 'buy_zone' | 'neutral' | 'sell_zone';

export interface GoldSummary {
  currentPrice: number | null;
  estimatedBuyPrice: number | null;
  estimatedSellPrice: number | null;
  spreadPercent: number;
  spreadSilver: number | null;
  previousPrice: number | null;
  change: number;
  changePercent: number;
  periodHigh: number | null;
  periodLow: number | null;
  periodAvg: number | null;
  sma30dCurrent: number | null;
  vsSma30dPercent: number | null;
  marketZone: MarketZone | null;
  lastUpdated: number | null;
  tickCount: number;
}

const VALID_TIMEFRAMES: readonly TimeframeId[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];
const VALID_INTERVALS: readonly CandleIntervalId[] = ['1h', '4h', '1d', '1w'];

const TIMEFRAME_SECONDS: Record<Exclude<TimeframeId, 'ALL'>, number> = {
  '1D': 24 * 3600,
  '1W': 7 * 24 * 3600,
  '1M': 30 * 24 * 3600,
  '3M': 90 * 24 * 3600,
  '6M': 180 * 24 * 3600,
  '1Y': 365 * 24 * 3600,
};

const INTERVAL_SECONDS: Record<CandleIntervalId, number> = {
  '1h': 3600,
  '4h': 4 * 3600,
  '1d': 24 * 3600,
  '1w': 7 * 24 * 3600,
};

export const DEFAULT_INTERVAL_BY_TIMEFRAME: Record<TimeframeId, CandleIntervalId> = {
  '1D': '1h',
  '1W': '1h',
  '1M': '4h',
  '3M': '1d',
  '6M': '1d',
  '1Y': '1d',
  ALL: '1w',
};

export function parseTimeframe(value: unknown): TimeframeId {
  if (typeof value === 'string') {
    const upper = value.toUpperCase() as TimeframeId;
    if (VALID_TIMEFRAMES.includes(upper)) return upper;
  }
  return '1M';
}

export function parseInterval(value: unknown, fallbackTimeframe: TimeframeId): CandleIntervalId {
  if (typeof value === 'string') {
    const lower = value.toLowerCase() as CandleIntervalId;
    if (VALID_INTERVALS.includes(lower)) return lower;
  }
  return DEFAULT_INTERVAL_BY_TIMEFRAME[fallbackTimeframe];
}

export function getFromTimestamp(timeframe: TimeframeId, referenceNowSec: number): number | undefined {
  if (timeframe === 'ALL') return undefined;
  return referenceNowSec - TIMEFRAME_SECONDS[timeframe];
}

function getBucketStart(timestampSec: number, interval: CandleIntervalId): number {
  const size = INTERVAL_SECONDS[interval];
  if (interval === '1w') {
    // Align weekly candles to Monday 00:00 UTC (1970-01-01 was Thursday; +4 days = 345600s)
    const mondayOffset = 4 * 86400;
    return Math.floor((timestampSec - mondayOffset) / size) * size + mondayOffset;
  }
  return Math.floor(timestampSec / size) * size;
}

export function aggregateToCandles(
  ticks: GoldTick[],
  interval: CandleIntervalId
): OhlcCandle[] {
  if (ticks.length === 0) return [];

  const sorted = [...ticks].sort((a, b) => a.timestamp - b.timestamp);
  const buckets = new Map<number, OhlcCandle>();

  for (const tick of sorted) {
    const bucketTime = getBucketStart(tick.timestamp, interval);
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        samples: 1,
      });
    } else {
      if (tick.price > existing.high) existing.high = tick.price;
      if (tick.price < existing.low) existing.low = tick.price;
      existing.close = tick.price;
      existing.samples += 1;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function buildLineSeries(candles: OhlcCandle[]): LinePoint[] {
  return candles.map((c) => ({
    time: c.time,
    value: c.close,
  }));
}

export function buildRawLineSeries(ticks: GoldTick[]): LinePoint[] {
  if (ticks.length === 0) return [];
  const dedup = new Map<number, number>();
  for (const tick of ticks) {
    dedup.set(tick.timestamp, tick.price);
  }
  return Array.from(dedup.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time, value }));
}

export interface SummaryOptions {
  spreadPercent?: number;
  sma30dCurrent?: number | null;
}

export function classifyMarketZone(
  currentPrice: number | null,
  sma30dCurrent: number | null
): { vsSma30dPercent: number | null; marketZone: MarketZone | null } {
  if (currentPrice === null || sma30dCurrent === null || sma30dCurrent <= 0) {
    return { vsSma30dPercent: null, marketZone: null };
  }
  const diffPct = Number((((currentPrice - sma30dCurrent) / sma30dCurrent) * 100).toFixed(2));
  const marketZone: MarketZone =
    diffPct <= -2 ? 'buy_zone' : diffPct >= 2 ? 'sell_zone' : 'neutral';
  return { vsSma30dPercent: diffPct, marketZone };
}

export function computeSummary(
  ticks: GoldTick[],
  latestGlobalTick?: GoldTick | null,
  options: SummaryOptions = {}
): GoldSummary {
  const spreadPercent =
    typeof options.spreadPercent === 'number' && options.spreadPercent >= 0
      ? options.spreadPercent
      : 0.3;
  const sma30dCurrent = options.sma30dCurrent ?? null;

  const computeBuySell = (price: number | null) => {
    if (price === null) {
      return { estimatedBuyPrice: null, estimatedSellPrice: null, spreadSilver: null };
    }
    const halfRatio = spreadPercent / 200;
    const estimatedBuyPrice = Math.round(price * (1 + halfRatio));
    const estimatedSellPrice = Math.max(1, Math.round(price * (1 - halfRatio)));
    return {
      estimatedBuyPrice,
      estimatedSellPrice,
      spreadSilver: Math.max(0, estimatedBuyPrice - estimatedSellPrice),
    };
  };

  if (ticks.length === 0) {
    const fallbackPrice = latestGlobalTick?.price ?? null;
    const { estimatedBuyPrice, estimatedSellPrice, spreadSilver } = computeBuySell(fallbackPrice);
    const { vsSma30dPercent, marketZone } = classifyMarketZone(fallbackPrice, sma30dCurrent);
    return {
      currentPrice: fallbackPrice,
      estimatedBuyPrice,
      estimatedSellPrice,
      spreadPercent,
      spreadSilver,
      previousPrice: fallbackPrice,
      change: 0,
      changePercent: 0,
      periodHigh: fallbackPrice,
      periodLow: fallbackPrice,
      periodAvg: fallbackPrice,
      sma30dCurrent,
      vsSma30dPercent,
      marketZone,
      lastUpdated: latestGlobalTick?.timestamp ?? null,
      tickCount: 0,
    };
  }

  const sorted = [...ticks].sort((a, b) => a.timestamp - b.timestamp);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  let periodHigh = first.price;
  let periodLow = first.price;
  let sum = 0;
  for (const tick of sorted) {
    if (tick.price > periodHigh) periodHigh = tick.price;
    if (tick.price < periodLow) periodLow = tick.price;
    sum += tick.price;
  }

  const currentPrice = last.price;
  const previousPrice = first.price;
  const change = currentPrice - previousPrice;
  const changePercent =
    previousPrice > 0 ? Number(((change / previousPrice) * 100).toFixed(2)) : 0;
  const { estimatedBuyPrice, estimatedSellPrice, spreadSilver } = computeBuySell(currentPrice);
  const { vsSma30dPercent, marketZone } = classifyMarketZone(currentPrice, sma30dCurrent);

  return {
    currentPrice,
    estimatedBuyPrice,
    estimatedSellPrice,
    spreadPercent,
    spreadSilver,
    previousPrice,
    change,
    changePercent,
    periodHigh,
    periodLow,
    periodAvg: Math.round(sum / sorted.length),
    sma30dCurrent,
    vsSma30dPercent,
    marketZone,
    lastUpdated: last.timestamp,
    tickCount: sorted.length,
  };
}

/**
 * Computes a time-window Simple Moving Average (SMA) over raw ticks.
 * Uses a sliding pointer in O(N) time so 1-year history computes in <2ms.
 */
export function computeSmaSeries(
  ticks: GoldTick[],
  windowHours: number,
  minTimestamp?: number
): LinePoint[] {
  if (ticks.length === 0 || windowHours <= 0) return [];
  const sorted = [...ticks].sort((a, b) => a.timestamp - b.timestamp);
  const windowSec = windowHours * 3600;
  const result: LinePoint[] = [];

  let left = 0;
  let sum = 0;

  for (let right = 0; right < sorted.length; right++) {
    const cur = sorted[right];
    sum += cur.price;

    while (left < right && cur.timestamp - sorted[left].timestamp > windowSec) {
      sum -= sorted[left].price;
      left += 1;
    }

    const count = right - left + 1;
    if (typeof minTimestamp === 'number' && cur.timestamp < minTimestamp) {
      continue;
    }

    // Require at least 2 points so the line is meaningful
    if (count >= 2) {
      result.push({
        time: cur.timestamp,
        value: Math.round(sum / count),
      });
    }
  }

  return result;
}

export interface PortfolioSummary {
  netGold: number;
  avgBuyPrice: number | null;
  costBasisSilver: number;
  marketValueSilver: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPercent: number | null;
  realizedPnl: number;
  totalTrades: number;
}

/**
 * Computes weighted-average Gold holdings, realized P/L, and live unrealized P/L.
 */
export function computePortfolioSummary(
  trades: Pick<GoldTradeRecord, 'side' | 'goldAmount' | 'pricePerGold' | 'tradedAt'>[],
  currentPrice: number | null
): PortfolioSummary {
  if (trades.length === 0) {
    return {
      netGold: 0,
      avgBuyPrice: null,
      costBasisSilver: 0,
      marketValueSilver: currentPrice !== null ? 0 : null,
      unrealizedPnl: currentPrice !== null ? 0 : null,
      unrealizedPnlPercent: null,
      realizedPnl: 0,
      totalTrades: 0,
    };
  }

  const chronological = [...trades].sort((a, b) => a.tradedAt - b.tradedAt);
  let netGold = 0;
  let costBasis = 0;
  let realizedPnl = 0;

  for (const t of chronological) {
    if (t.side === 'buy') {
      netGold += t.goldAmount;
      costBasis += t.goldAmount * t.pricePerGold;
    } else {
      const avgCost = netGold > 0 ? costBasis / netGold : 0;
      const soldQty = Math.min(t.goldAmount, netGold);
      if (soldQty > 0) {
        realizedPnl += Math.round((t.pricePerGold - avgCost) * soldQty);
        netGold -= soldQty;
        costBasis = netGold > 0 ? avgCost * netGold : 0;
      }
    }
  }

  const avgBuyPrice = netGold > 0 ? Math.round(costBasis / netGold) : null;
  const roundedCostBasis = Math.round(costBasis);
  const marketValueSilver =
    currentPrice !== null ? Math.round(netGold * currentPrice) : null;
  const unrealizedPnl =
    marketValueSilver !== null && netGold > 0
      ? marketValueSilver - roundedCostBasis
      : currentPrice !== null
        ? 0
        : null;
  const unrealizedPnlPercent =
    unrealizedPnl !== null && roundedCostBasis > 0
      ? Number(((unrealizedPnl / roundedCostBasis) * 100).toFixed(2))
      : null;

  return {
    netGold,
    avgBuyPrice,
    costBasisSilver: roundedCostBasis,
    marketValueSilver,
    unrealizedPnl,
    unrealizedPnlPercent,
    realizedPnl,
    totalTrades: trades.length,
  };
}
