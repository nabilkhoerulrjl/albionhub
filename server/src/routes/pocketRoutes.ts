import { Router } from 'express';
import { parseServer } from '../config/servers.js';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/authContext.js';

export const pocketRouter = Router();

function computeGoldSellBid(server: ReturnType<typeof parseServer>, userId: string): number {
  const latest = db.getLatestTick(server);
  if (!latest) return 0;
  const cal = db.getCalibration(userId, server);
  return Math.round(latest.price * (1 - cal.spreadPercent / 200));
}

function buildPocketsOverview(userId: string, server: ReturnType<typeof parseServer>) {
  const pockets = db.ensureDefaultPockets(userId, server);
  const wallet = db.getWallet(userId, server);
  const farmStats = db.getFarmingEscrowAndStockStats(userId, server);
  const deltaSession = db.getDeltaSession(userId, server);
  const transactions = db.listPocketTransactions(userId, server, 60);

  const liveSilver = wallet?.silverBalance ?? 0;
  const liveGold = wallet?.goldBalance ?? 0;
  const goldSellBid = computeGoldSellBid(server, userId);
  const goldSafeVaultSilver = liveGold * goldSellBid;

  const totalAllocatedSilver = pockets.reduce((acc, p) => acc + p.balance, 0);
  const unallocatedSilver = liveSilver - totalAllocatedSilver;
  const totalNetWorthSilver =
    liveSilver +
    farmStats.activeCropEscrowSilver +
    farmStats.keptStockValueSilver +
    goldSafeVaultSilver;

  const deltaSilver = deltaSession ? liveSilver - deltaSession.startSilver : null;

  return {
    server,
    wallet,
    goldSellBid,
    summary: {
      liveSilver,
      liveGold,
      goldSafeVaultSilver,
      totalAllocatedSilver,
      unallocatedSilver,
      activeCropEscrowSilver: farmStats.activeCropEscrowSilver,
      keptStockValueSilver: farmStats.keptStockValueSilver,
      totalNetWorthSilver,
    },
    deltaSession: deltaSession
      ? {
          ...deltaSession,
          currentSilver: liveSilver,
          deltaSilver: deltaSilver ?? 0,
        }
      : null,
    pockets,
    transactions,
  };
}

pocketRouter.get('/overview', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  res.json(buildPocketsOverview(req.userId!, server));
});

pocketRouter.post('/', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const icon = typeof req.body?.icon === 'string' ? req.body.icon.trim() : 'bi-wallet2';
  const color = typeof req.body?.color === 'string' ? req.body.color.trim() : '#8b5cf6';
  const initialBalance = Number(req.body?.initialBalance ?? 0);
  const targetAmount =
    req.body?.targetAmount !== undefined && req.body?.targetAmount !== null && req.body?.targetAmount !== ''
      ? Number(req.body.targetAmount)
      : null;

  if (!name) {
    res.status(400).json({ error: 'Pocket name is required.' });
    return;
  }

  try {
    const pocket = db.createPocket({
      userId: req.userId!,
      server,
      name,
      icon,
      color,
      initialBalance: Number.isFinite(initialBalance) ? initialBalance : 0,
      targetAmount: targetAmount && Number.isFinite(targetAmount) ? targetAmount : null,
    });
    res.status(201).json({ pocket, overview: buildPocketsOverview(req.userId!, server) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create pocket.' });
  }
});

pocketRouter.patch('/:id', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Pocket name is required.' });
    return;
  }

  const targetAmount =
    req.body?.targetAmount === null || req.body?.targetAmount === ''
      ? null
      : req.body?.targetAmount !== undefined
        ? Number(req.body.targetAmount)
        : undefined;

  const updated = db.updatePocket(req.userId!, String(req.params.id), {
    name,
    icon: typeof req.body?.icon === 'string' ? req.body.icon.trim() : undefined,
    color: typeof req.body?.color === 'string' ? req.body.color.trim() : undefined,
    targetAmount:
      targetAmount === undefined || targetAmount === null
        ? targetAmount
        : Number.isFinite(targetAmount)
          ? targetAmount
          : null,
  });

  if (!updated) {
    res.status(404).json({ error: 'Pocket not found.' });
    return;
  }

  res.json({ pocket: updated, overview: buildPocketsOverview(req.userId!, server) });
});

pocketRouter.delete('/:id', requireAuth, (req, res) => {
  const server = parseServer(req.query.server);
  const ok = db.deletePocket(req.userId!, String(req.params.id));
  if (!ok) {
    res.status(400).json({
      error: 'Cannot delete system pocket or pocket not found. Custom pockets only.',
    });
    return;
  }
  res.json({ ok: true, overview: buildPocketsOverview(req.userId!, server) });
});

pocketRouter.post('/transact', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const pocketId = String(req.body?.pocketId || '');
  const txType = req.body?.txType as 'allocate' | 'withdraw' | 'expense' | 'income';
  const amount = Number(req.body?.amount);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  if (!['allocate', 'withdraw', 'expense', 'income'].includes(txType)) {
    res.status(400).json({ error: 'Invalid transaction type.' });
    return;
  }

  try {
    const pocket = db.transactPocket({
      userId: req.userId!,
      server,
      pocketId,
      txType,
      amount,
      note,
    });
    res.json({ pocket, overview: buildPocketsOverview(req.userId!, server) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Transaction failed.' });
  }
});

pocketRouter.post('/transfer', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const fromPocketId = String(req.body?.fromPocketId || '');
  const toPocketId = String(req.body?.toPocketId || '');
  const amount = Number(req.body?.amount);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  try {
    const result = db.transferBetweenPockets({
      userId: req.userId!,
      server,
      fromPocketId,
      toPocketId,
      amount,
      note,
    });
    res.json({ ...result, overview: buildPocketsOverview(req.userId!, server) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Transfer failed.' });
  }
});

pocketRouter.post('/delta/start', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const wallet = db.getWallet(req.userId!, server);
  const customStart =
    typeof req.body?.startSilver === 'number' && Number.isFinite(req.body.startSilver)
      ? req.body.startSilver
      : (wallet?.silverBalance ?? 0);

  db.startDeltaSession(req.userId!, server, customStart);
  res.json({ ok: true, overview: buildPocketsOverview(req.userId!, server) });
});

pocketRouter.post('/delta/cancel', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  db.clearDeltaSession(req.userId!, server);
  res.json({ ok: true, overview: buildPocketsOverview(req.userId!, server) });
});

pocketRouter.post('/delta/apply', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const pocketId = String(req.body?.pocketId || '');
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  const session = db.getDeltaSession(req.userId!, server);
  const wallet = db.getWallet(req.userId!, server);
  if (!session || !wallet) {
    res.status(400).json({ error: 'No active Auto-Delta session or synced wallet found.' });
    return;
  }

  const diff = wallet.silverBalance - session.startSilver;
  if (diff === 0) {
    res.status(400).json({
      error: 'Silver delta is 0. Open "Get Gold!" in Albion Online first so Watcher v2.0 syncs your new balance.',
    });
    return;
  }

  try {
    db.transactPocket({
      userId: req.userId!,
      server,
      pocketId,
      txType: diff > 0 ? 'income' : 'expense',
      amount: Math.abs(diff),
      note: note ? `[Auto-Delta] ${note}` : '[Auto-Delta] Synced from in-game transaction',
    });
    db.clearDeltaSession(req.userId!, server);
    res.json({ ok: true, appliedDelta: diff, overview: buildPocketsOverview(req.userId!, server) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to apply delta.' });
  }
});
