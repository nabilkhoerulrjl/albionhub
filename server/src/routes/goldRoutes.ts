import { Router } from 'express';
import { ALBION_SERVERS, SERVER_ORDER, parseServer } from '../config/servers.js';
import {
  DEFAULT_SPREAD_PERCENT,
  db,
  type AlertDirection,
  type TradeSide,
} from '../db/database.js';
import { requireAuth } from '../middleware/authContext.js';
import {
  aggregateToCandles,
  buildLineSeries,
  buildRawLineSeries,
  computePortfolioSummary,
  computeSmaSeries,
  computeSummary,
  getFromTimestamp,
  parseInterval,
  parseTimeframe,
} from '../services/goldAggregator.js';
import { syncScheduler } from '../services/syncScheduler.js';

export const goldRouter = Router();

const DISCORD_WEBHOOK_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];

function isValidDiscordWebhook(url: string): boolean {
  return DISCORD_WEBHOOK_PREFIXES.some((prefix) => url.startsWith(prefix));
}

goldRouter.get('/servers', (_req, res) => {
  res.json({
    servers: SERVER_ORDER.map((id) => ({
      ...ALBION_SERVERS[id],
      syncState: db.getSyncState(id, syncScheduler.isBackfillRunning(id)),
    })),
  });
});

goldRouter.get('/chart', (req, res) => {
  const server = parseServer(req.query.server);
  const timeframe = parseTimeframe(req.query.timeframe);
  const interval = parseInterval(req.query.interval, timeframe);

  const latestTick = db.getLatestTick(server);
  const referenceNow = latestTick?.timestamp ?? Math.floor(Date.now() / 1000);
  const fromTs = getFromTimestamp(timeframe, referenceNow);

  // Pull 30 extra days before fromTs so SMA 7D and SMA 30D are warmed up from bar 1
  const smaWarmupFromTs = typeof fromTs === 'number' ? Math.max(0, fromTs - 30 * 86400) : undefined;
  const ticksWithWarmup = db.getGoldTicks(server, smaWarmupFromTs);
  const ticks =
    typeof fromTs === 'number'
      ? ticksWithWarmup.filter((t) => t.timestamp >= fromTs)
      : ticksWithWarmup;

  const candles = aggregateToCandles(ticks, interval);
  const line = buildLineSeries(candles);
  const rawLine = buildRawLineSeries(ticks);
  const sma7d = computeSmaSeries(ticksWithWarmup, 24 * 7, fromTs);
  const sma14d = computeSmaSeries(ticksWithWarmup, 24 * 14, fromTs);
  const sma30d = computeSmaSeries(ticksWithWarmup, 24 * 30, fromTs);
  const calibration = req.userId
    ? db.getCalibration(req.userId, server)
    : {
        userId: 'guest',
        server,
        spreadPercent: DEFAULT_SPREAD_PERCENT,
        lastIngameBuy: null,
        lastIngameSell: null,
        calibratedAt: null,
      };
  const latestSma30d = sma30d.length > 0 ? sma30d[sma30d.length - 1].value : null;
  const summary = computeSummary(ticks, latestTick, {
    spreadPercent: calibration.spreadPercent,
    sma30dCurrent: latestSma30d,
  });
  const syncState = db.getSyncState(server, syncScheduler.isBackfillRunning(server));
  const wallet = req.userId ? db.getWallet(req.userId, server) : null;

  res.json({
    server,
    serverInfo: ALBION_SERVERS[server],
    timeframe,
    interval,
    summary,
    calibration,
    liveQuote: null,
    wallet,
    candles,
    line,
    rawLine,
    sma7d,
    sma14d,
    sma30d,
    syncState,
  });
});

goldRouter.post('/calibration', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const ingameBuy = Number(req.body?.ingameBuy);
  const ingameSell = Number(req.body?.ingameSell);

  if (!Number.isFinite(ingameBuy) || !Number.isFinite(ingameSell) || ingameBuy <= 0 || ingameSell <= 0) {
    res.status(400).json({ error: 'Both in-game Buy and Sell prices must be positive numbers.' });
    return;
  }
  if (ingameBuy < ingameSell) {
    res.status(400).json({ error: 'In-game Buy price must be greater than or equal to Sell price.' });
    return;
  }

  const calibration = db.upsertCalibration(req.userId!, server, ingameBuy, ingameSell);
  res.json({ ok: true, calibration });
});

goldRouter.post('/quick-update', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const nowSec = Math.floor(Date.now() / 1000);

  let calibration = null;
  let wallet = null;

  const spreadPercent = Number(req.body?.spreadPercent);
  const ingameBuy = Number(req.body?.ingameBuy);
  const ingameSell = Number(req.body?.ingameSell);

  if (Number.isFinite(spreadPercent) && spreadPercent >= 0 && spreadPercent <= 10) {
    calibration = db.setCalibrationSpread(req.userId!, server, spreadPercent);
  } else if (
    Number.isFinite(ingameBuy) &&
    Number.isFinite(ingameSell) &&
    ingameBuy > 0 &&
    ingameSell > 0 &&
    ingameBuy >= ingameSell
  ) {
    calibration = db.upsertCalibration(req.userId!, server, ingameBuy, ingameSell);
  }

  const hasGold = typeof req.body?.goldBalance === 'number' && Number.isFinite(req.body.goldBalance);
  const hasSilver =
    typeof req.body?.silverBalance === 'number' && Number.isFinite(req.body.silverBalance);

  if (hasGold || hasSilver) {
    wallet = db.upsertWallet({
      userId: req.userId!,
      server,
      characterName: null,
      goldBalance: hasGold ? req.body.goldBalance : undefined,
      silverBalance: hasSilver ? req.body.silverBalance : undefined,
      updatedAt: nowSec,
    });
    syncScheduler.broadcastWalletUpdate(req.userId!, server, wallet);
  }

  if (!calibration && !wallet) {
    res.status(400).json({
      error: 'Provide Wallet balances (Gold/Silver) and/or Spread %.',
    });
    return;
  }

  res.json({ ok: true, server, calibration, wallet });
});

goldRouter.get('/stream', (req, res) => {
  const server = parseServer(req.query.server);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const cleanup = syncScheduler.addSseClient(server, res, req.userId);

  req.on('close', () => {
    cleanup();
    res.end();
  });
});

goldRouter.post('/sync', async (req, res) => {
  const server = parseServer(req.query.server ?? req.body?.server);
  const result = await syncScheduler.triggerManualSync(server);

  if (result.throttled) {
    res.status(429).json({
      ok: false,
      message: `Please wait ${result.retryAfterSec}s before refreshing again.`,
      retryAfterSec: result.retryAfterSec,
    });
    return;
  }

  res.json({
    ok: true,
    server,
    inserted: result.inserted,
    latestPrice: result.latestPrice,
    syncState: db.getSyncState(server, syncScheduler.isBackfillRunning(server)),
  });
});

// -----------------------------------------------------------------------------
// Per-User Discord Notification Settings (1x setup, Buy & optional Sell webhook)
// -----------------------------------------------------------------------------
goldRouter.get('/notifications/settings', requireAuth, (req, res) => {
  const settings = db.getNotificationSettings(req.userId!);
  res.json({ settings });
});

function normalizeDiscordMention(raw: unknown): { ok: boolean; value: string | null; error?: string } {
  if (typeof raw !== 'string') return { ok: true, value: null };
  const t = raw.trim();
  if (!t) return { ok: true, value: null };
  if (t === '@everyone' || t === '@here') return { ok: true, value: t };
  // Raw 17-20 digit Discord User ID -> <@ID>
  if (/^\d{17,20}$/.test(t)) return { ok: true, value: `<@${t}>` };
  // Already formatted <@ID>, <@!ID>, or role <@&ID>
  if (/^<@[!&]?\d{17,20}>$/.test(t)) return { ok: true, value: t };
  return {
    ok: false,
    value: null,
    error: 'Use a Discord User ID (17–20 digits), <@UserID>, <@&RoleID>, @everyone, or @here.',
  };
}

goldRouter.put('/notifications/settings', requireAuth, (req, res) => {
  const sellSameAsBuy = req.body?.sellSameAsBuy !== false;
  const hasBuyField = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'buyWebhookUrl');
  const hasSellField = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'sellWebhookUrl');
  const hasMentionField = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'discordMention');

  const buyWebhookUrl = hasBuyField
    ? typeof req.body?.buyWebhookUrl === 'string' && req.body.buyWebhookUrl.trim().length > 0
      ? req.body.buyWebhookUrl.trim()
      : null
    : undefined;

  const sellWebhookUrl = hasSellField
    ? typeof req.body?.sellWebhookUrl === 'string' && req.body.sellWebhookUrl.trim().length > 0
      ? req.body.sellWebhookUrl.trim()
      : null
    : undefined;

  let discordMention: string | null | undefined = undefined;
  if (hasMentionField) {
    const parsed = normalizeDiscordMention(req.body?.discordMention);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    discordMention = parsed.value;
  }

  if (buyWebhookUrl && !isValidDiscordWebhook(buyWebhookUrl)) {
    res.status(400).json({
      error: 'Buy Webhook URL must start with https://discord.com/api/webhooks/',
    });
    return;
  }
  if (!sellSameAsBuy && sellWebhookUrl && !isValidDiscordWebhook(sellWebhookUrl)) {
    res.status(400).json({
      error: 'Sell Webhook URL must start with https://discord.com/api/webhooks/',
    });
    return;
  }

  const settings = db.saveNotificationSettings(req.userId!, {
    buyWebhookUrl,
    sellSameAsBuy,
    sellWebhookUrl,
    discordMention,
  });
  res.json({ ok: true, settings });
});

goldRouter.post('/notifications/test', requireAuth, async (req, res) => {
  const target = req.body?.target === 'sell' ? 'above' : 'below';
  const resolved = db.getResolvedDiscordTarget(req.userId!, target);
  const url = resolved.webhookUrl;
  if (!url || !isValidDiscordWebhook(url)) {
    res.status(400).json({
      error: `No ${target === 'above' ? 'Sell' : 'Buy'} Discord Webhook saved yet.`,
    });
    return;
  }

  try {
    const isBuy = target === 'below';
    const payload: Record<string, unknown> = {
      username: 'AlbionHub Alerts',
      embeds: [
        {
          title: isBuy
            ? '🟢 Test Alert — Buy Gold Channel Connected!'
            : '🔴 Test Alert — Sell Gold Channel Connected!',
          description:
            'Your AlbionHub Discord Webhook is working! You will receive 24/7 Gold price alerts here automatically.',
          color: isBuy ? 0x16a34a : 0xdc2626,
          timestamp: new Date().toISOString(),
        },
      ],
    };
    if (resolved.mention) {
      payload.content = resolved.mention;
      payload.allowed_mentions = { parse: ['users', 'roles', 'everyone'] };
    }

    const discordRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!discordRes.ok) {
      res.status(502).json({
        error: `Discord returned HTTP ${discordRes.status}. Check that the webhook still exists.`,
      });
      return;
    }

    res.json({ ok: true });
  } catch {
    res.status(502).json({ error: 'Could not reach Discord webhook URL.' });
  }
});

// -----------------------------------------------------------------------------
// Price Alerts (SQLite persisted, strictly scoped by authenticated req.userId)
// -----------------------------------------------------------------------------
goldRouter.get('/alerts', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  const alerts = db.listAlerts(req.userId!, server);
  res.json({ server, alerts });
});

goldRouter.post('/alerts', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const direction = req.body?.direction as AlertDirection;
  const targetPrice = Number(req.body?.targetPrice);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 120) : null;
  const webhookUrl =
    typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim().length > 0
      ? req.body.webhookUrl.trim()
      : null;

  if (direction !== 'above' && direction !== 'below') {
    res.status(400).json({ error: 'Invalid direction. Use "above" or "below".' });
    return;
  }
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    res.status(400).json({ error: 'Target price must be a positive number.' });
    return;
  }
  if (webhookUrl && !isValidDiscordWebhook(webhookUrl)) {
    res.status(400).json({
      error: 'Webhook URL must start with https://discord.com/api/webhooks/',
    });
    return;
  }

  const alert = db.createAlert({
    userId: req.userId!,
    server,
    direction,
    targetPrice,
    note,
    webhookUrl,
  });

  res.status(201).json({ alert });
});

goldRouter.patch('/alerts/:id', requireAuth, (req, res) => {
  const direction = req.body?.direction as AlertDirection;
  const targetPrice = Number(req.body?.targetPrice);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 120) : null;
  const hasWebhookField = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'webhookUrl');
  const webhookUrl = hasWebhookField
    ? typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim().length > 0
      ? req.body.webhookUrl.trim()
      : null
    : undefined;

  if (direction !== 'above' && direction !== 'below') {
    res.status(400).json({ error: 'Invalid direction. Use "above" or "below".' });
    return;
  }
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    res.status(400).json({ error: 'Target price must be a positive number.' });
    return;
  }
  if (webhookUrl && !isValidDiscordWebhook(webhookUrl)) {
    res.status(400).json({
      error: 'Webhook URL must start with https://discord.com/api/webhooks/',
    });
    return;
  }

  const alert = db.updateAlert(req.userId!, String(req.params.id), {
    direction,
    targetPrice,
    note,
    webhookUrl,
  });
  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  res.json({ alert });
});

goldRouter.patch('/alerts/:id/rearm', requireAuth, (req, res) => {
  const alert = db.rearmAlert(req.userId!, String(req.params.id));
  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  res.json({ alert });
});

goldRouter.delete('/alerts/:id', requireAuth, (req, res) => {
  const deleted = db.deleteAlert(req.userId!, String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  res.json({ ok: true });
});

// -----------------------------------------------------------------------------
// Gold Trade Journal (SQLite persisted, strictly scoped by authenticated req.userId)
// -----------------------------------------------------------------------------
goldRouter.get('/trades', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  const trades = db.listTrades(req.userId!, server);
  const latest = db.getLatestTick(server);
  const portfolio = computePortfolioSummary(trades, latest?.price ?? null);

  res.json({
    server,
    currentPrice: latest?.price ?? null,
    portfolio,
    trades,
  });
});

goldRouter.post('/trades', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const side = req.body?.side as TradeSide;
  const goldAmount = Number(req.body?.goldAmount);
  const pricePerGold = Number(req.body?.pricePerGold);
  const tradedAt = req.body?.tradedAt ? Number(req.body.tradedAt) : undefined;
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  if (side !== 'buy' && side !== 'sell') {
    res.status(400).json({ error: 'Invalid trade side. Use "buy" or "sell".' });
    return;
  }
  if (!Number.isFinite(goldAmount) || goldAmount <= 0) {
    res.status(400).json({ error: 'Gold amount must be a positive number.' });
    return;
  }
  if (!Number.isFinite(pricePerGold) || pricePerGold <= 0) {
    res.status(400).json({ error: 'Price per Gold must be a positive number.' });
    return;
  }

  const trade = db.createTrade({
    userId: req.userId!,
    server,
    side,
    goldAmount,
    pricePerGold,
    tradedAt,
    note,
  });

  const trades = db.listTrades(req.userId!, server);
  const latest = db.getLatestTick(server);
  const portfolio = computePortfolioSummary(trades, latest?.price ?? null);

  res.status(201).json({ trade, portfolio });
});

goldRouter.patch('/trades/:id', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const side = req.body?.side as TradeSide;
  const goldAmount = Number(req.body?.goldAmount);
  const pricePerGold = Number(req.body?.pricePerGold);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  if (side !== 'buy' && side !== 'sell') {
    res.status(400).json({ error: 'Invalid trade side. Use "buy" or "sell".' });
    return;
  }
  if (!Number.isFinite(goldAmount) || goldAmount <= 0) {
    res.status(400).json({ error: 'Gold amount must be a positive number.' });
    return;
  }
  if (!Number.isFinite(pricePerGold) || pricePerGold <= 0) {
    res.status(400).json({ error: 'Price per Gold must be a positive number.' });
    return;
  }

  const trade = db.updateTrade(req.userId!, String(req.params.id), {
    side,
    goldAmount,
    pricePerGold,
    note,
  });
  if (!trade) {
    res.status(404).json({ error: 'Trade not found.' });
    return;
  }

  const trades = db.listTrades(req.userId!, server);
  const latest = db.getLatestTick(server);
  const portfolio = computePortfolioSummary(trades, latest?.price ?? null);
  res.json({ trade, portfolio });
});

goldRouter.delete('/trades/:id', requireAuth, (req, res) => {
  const deleted = db.deleteTrade(req.userId!, String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Trade not found.' });
    return;
  }
  res.json({ ok: true });
});
