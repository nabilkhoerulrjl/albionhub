import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { parseServer } from '../config/servers.js';
import { db } from '../db/database.js';
import { isSecureRequest, requireAuth } from '../middleware/authContext.js';
import { syncScheduler } from '../services/syncScheduler.js';
import { buildZipArchive } from '../utils/zipBuilder.js';

export const agentRouter = Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WATCHER_DIRS = [
  path.resolve('/app/watcher'),
  path.resolve(__dirname, '../../../watcher'),
];

function findWatcherDir(): string | null {
  for (const dir of WATCHER_DIRS) {
    if (fs.existsSync(path.join(dir, 'albionhub-watcher.ps1'))) {
      return dir;
    }
  }
  return null;
}

function getOrigin(req: import('express').Request): string {
  const configured = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = isSecureRequest(req) ? 'https' : 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3001';
  return `${proto}://${Array.isArray(host) ? host[0] : host}`;
}

agentRouter.get('/config', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  const token = db.getOrCreateAgentToken(req.userId!);
  const wallet = db.getWallet(req.userId!, server);

  res.json({
    server,
    agentToken: token,
    ingestPath: '/api/agent/ingest',
    downloadPath: `/api/agent/download?server=${server}`,
    liveQuote: null,
    wallet,
  });
});

agentRouter.post('/rotate-key', requireAuth, (req, res) => {
  const token = db.rotateAgentToken(req.userId!);
  res.json({ ok: true, agentToken: token });
});

agentRouter.get('/download', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  const watcherDir = findWatcherDir();
  if (!watcherDir) {
    res.status(503).json({ error: 'Watcher package files are not available on this server.' });
    return;
  }

  const token = db.getOrCreateAgentToken(req.userId!);
  const ingestUrl = `${getOrigin(req)}/api/agent/ingest`;

  const ps1 = fs.readFileSync(path.join(watcherDir, 'albionhub-watcher.ps1'));
  const bat = fs.readFileSync(path.join(watcherDir, 'start-watcher.bat'));
  const configJson = JSON.stringify(
    {
      url: ingestUrl,
      apiKey: token,
      server,
    },
    null,
    2
  );
  const readme = [
    'AlbionHub Auto Screen Watcher (Windows Built-in OCR)',
    '====================================================',
    `Account : ${req.user?.displayName ?? 'User'} (${req.user?.email ?? ''})`,
    `Server  : ${server}`,
    `Target  : ${ingestUrl}`,
    '',
    'How to use:',
    '1. Extract this ZIP anywhere on your Windows PC.',
    '2. Double-click "start-watcher.bat".',
    '3. Open Albion Online and open the "Get Gold!" window.',
    '   Your personal Gold/Silver balance & server spread will auto-sync!',
    '',
    'Security note: Keep config.json private — it contains your personal API key.',
    'You can rotate your key anytime in AlbionHub -> Wallet & Watcher.',
  ].join('\r\n');

  const zipBuf = buildZipArchive([
    { name: 'albionhub-watcher/albionhub-watcher.ps1', content: ps1 },
    { name: 'albionhub-watcher/start-watcher.bat', content: bat },
    { name: 'albionhub-watcher/config.json', content: configJson },
    { name: 'albionhub-watcher/README.txt', content: readme },
  ]);

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="albionhub-watcher-${server}.zip"`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.send(zipBuf);
});

agentRouter.post('/ingest', (req, res) => {
  const headerKey =
    (typeof req.headers['x-agent-key'] === 'string' ? req.headers['x-agent-key'] : '') ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : '');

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
  const source = typeof req.body?.source === 'string' ? req.body.source.slice(0, 32) : 'ocr-watcher';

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
    syncScheduler.broadcastWalletUpdate(tokenUserId, server, wallet);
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
