import { Router } from 'express';
import { parseServer } from '../config/servers.js';
import { db } from '../db/database.js';
import { syncScheduler } from '../services/syncScheduler.js';

export const agentRouter = Router();

agentRouter.get('/config', (req, res) => {
  const server = parseServer(req.query.server);
  const token = db.getOrCreateAgentToken(req.userId);
  const liveQuote = db.getLatestLiveQuote(server);
  const wallet = db.getWallet(req.userId, server);

  res.json({
    server,
    agentToken: token,
    ingestPath: '/api/agent/ingest',
    liveQuote,
    wallet,
  });
});

agentRouter.post('/ingest', (req, res) => {
  const headerKey =
    (typeof req.headers['x-agent-key'] === 'string' ? req.headers['x-agent-key'] : '') ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : '');

  // Ensure default token exists before resolving
  db.getOrCreateAgentToken(req.userId);
  const tokenUserId = db.resolveUserByAgentToken(headerKey.trim());
  if (!tokenUserId) {
    res.status(401).json({ error: 'Invalid or missing X-Agent-Key header.' });
    return;
  }

  const server = parseServer(req.body?.server);
  const timestamp =
    typeof req.body?.timestamp === 'number' && req.body.timestamp > 0
      ? Math.floor(req.body.timestamp)
      : Math.floor(Date.now() / 1000);
  const source = typeof req.body?.source === 'string' ? req.body.source.slice(0, 32) : 'agent';

  let calibration = null;
  let wallet = null;

  const liveGoldBuy = Number(req.body?.liveGoldBuy);
  const liveGoldSell = Number(req.body?.liveGoldSell);
  if (
    Number.isFinite(liveGoldBuy) &&
    Number.isFinite(liveGoldSell) &&
    liveGoldBuy > 0 &&
    liveGoldSell > 0 &&
    liveGoldBuy >= liveGoldSell
  ) {
    // Only calibrate real server spread % — never freeze Buy/Sell cards or mutate AODP chart
    calibration = db.upsertCalibration(tokenUserId, server, liveGoldBuy, liveGoldSell);
  }

  const hasGold = typeof req.body?.goldBalance === 'number' && Number.isFinite(req.body.goldBalance);
  const hasSilver =
    typeof req.body?.silverBalance === 'number' && Number.isFinite(req.body.silverBalance);
  const hasChar = typeof req.body?.characterName === 'string';

  if (hasGold || hasSilver || hasChar) {
    wallet = db.upsertWallet({
      userId: tokenUserId,
      server,
      characterName: hasChar ? req.body.characterName : undefined,
      goldBalance: hasGold ? req.body.goldBalance : undefined,
      silverBalance: hasSilver ? req.body.silverBalance : undefined,
      updatedAt: timestamp,
    });
    syncScheduler.broadcastWalletUpdate(server, wallet);
  }

  if (!calibration && !wallet) {
    res.status(400).json({
      error: 'Provide goldBalance/silverBalance and/or liveGoldBuy & liveGoldSell.',
    });
    return;
  }

  res.json({
    ok: true,
    server,
    source,
    calibration,
    wallet,
  });
});
