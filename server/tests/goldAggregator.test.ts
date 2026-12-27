import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateToCandles,
  buildLineSeries,
  computePortfolioSummary,
  computeSmaSeries,
  computeSummary,
  getFromTimestamp,
} from '../src/services/goldAggregator.js';
import type { GoldTick } from '../src/db/database.js';

test('aggregateToCandles groups ticks into chronological OHLC buckets', () => {
  const base = 1700002800; // exact hour boundary (divisible by 3600)
  const ticks: GoldTick[] = [
    { timestamp: base + 1200, price: 3520 },
    { timestamp: base + 100, price: 3500 }, // out of order intentionally
    { timestamp: base + 2400, price: 3480 },
    { timestamp: base + 3500, price: 3510 },
    // Next hour
    { timestamp: base + 3600 + 300, price: 3530 },
    { timestamp: base + 3600 + 1800, price: 3560 },
  ];

  const candles = aggregateToCandles(ticks, '1h');
  assert.equal(candles.length, 2);

  assert.deepEqual(candles[0], {
    time: base,
    open: 3500,
    high: 3520,
    low: 3480,
    close: 3510,
    samples: 4,
  });

  assert.deepEqual(candles[1], {
    time: base + 3600,
    open: 3530,
    high: 3560,
    low: 3530,
    close: 3560,
    samples: 2,
  });

  const line = buildLineSeries(candles);
  assert.deepEqual(line, [
    { time: base, value: 3510 },
    { time: base + 3600, value: 3560 },
  ]);
});

test('computeSummary calculates average trade price, delta, high/low, and period average', () => {
  const ticks: GoldTick[] = [
    { timestamp: 1000, price: 3000 },
    { timestamp: 2000, price: 3300 },
    { timestamp: 3000, price: 2950 },
    { timestamp: 4000, price: 3150 },
  ];

  const summary = computeSummary(ticks);
  assert.equal(summary.currentPrice, 3150);
  assert.equal(summary.previousPrice, 3000);
  assert.equal(summary.change, 150);
  assert.equal(summary.changePercent, 5);
  assert.equal(summary.periodHigh, 3300);
  assert.equal(summary.periodLow, 2950);
  assert.equal(summary.periodAvg, 3100);
  assert.equal(summary.lastUpdated, 4000);
  assert.equal(summary.tickCount, 4);
});

test('getFromTimestamp returns undefined for ALL and correct offsets for bounded timeframes', () => {
  const now = 1_750_000_000;
  assert.equal(getFromTimestamp('ALL', now), undefined);
  assert.equal(getFromTimestamp('1D', now), now - 86400);
  assert.equal(getFromTimestamp('1Y', now), now - 365 * 86400);
});

test('computeSmaSeries computes rolling time-window averages and respects minTimestamp', () => {
  const ticks: GoldTick[] = [
    { timestamp: 0, price: 10000 },
    { timestamp: 3600, price: 10200 },
    { timestamp: 7200, price: 10400 },
    { timestamp: 10800, price: 10600 },
  ];

  // 2-hour window (7200s): at ts=7200 -> avg(10000,10200,10400)=10200; at ts=10800 -> avg(10200,10400,10600)=10400
  const sma = computeSmaSeries(ticks, 2, 7200);
  assert.deepEqual(sma, [
    { time: 7200, value: 10200 },
    { time: 10800, value: 10400 },
  ]);
});

test('computePortfolioSummary tracks weighted-average cost basis, realized and unrealized P/L', () => {
  const trades = [
    { side: 'buy' as const, goldAmount: 100, pricePerGold: 14000, tradedAt: 1000 },
    { side: 'buy' as const, goldAmount: 100, pricePerGold: 15000, tradedAt: 2000 }, // avg 14500, 200 gold
    { side: 'sell' as const, goldAmount: 50, pricePerGold: 15500, tradedAt: 3000 }, // realized +50,000; 150 gold left @ 14500
  ];

  const portfolio = computePortfolioSummary(trades, 15100);
  assert.equal(portfolio.netGold, 150);
  assert.equal(portfolio.avgBuyPrice, 14500);
  assert.equal(portfolio.realizedPnl, 50000);
  assert.equal(portfolio.unrealizedPnl, 90000); // (15100 - 14500) * 150
  assert.equal(portfolio.totalTrades, 3);
});

test('computeSummary calculates calibrated Buy/Sell spread and 30D Market Zone', () => {
  const ticks: GoldTick[] = [
    { timestamp: 1000, price: 15000 },
    { timestamp: 2000, price: 15100 },
  ];

  // Spread 0.4% around 15100 -> +/- 0.2% (~30 silver each side)
  const buyZoneSummary = computeSummary(ticks, null, {
    spreadPercent: 0.4,
    sma30dCurrent: 15600, // ~-3.21% below 30D avg -> buy_zone
  });
  assert.equal(buyZoneSummary.estimatedBuyPrice, 15130);
  assert.equal(buyZoneSummary.estimatedSellPrice, 15070);
  assert.equal(buyZoneSummary.spreadSilver, 60);
  assert.equal(buyZoneSummary.marketZone, 'buy_zone');

  const sellZoneSummary = computeSummary(ticks, null, {
    spreadPercent: 0.3,
    sma30dCurrent: 14500, // ~+4.14% above 30D avg -> sell_zone
  });
  assert.equal(sellZoneSummary.marketZone, 'sell_zone');
});
