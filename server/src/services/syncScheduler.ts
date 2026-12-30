import type { Response } from 'express';
import { FARMING_CATALOG_BY_ID } from '../config/farmingCatalog.js';
import {
  ALBION_SERVERS,
  BACKFILL_CHUNK_DAYS,
  BACKFILL_DAYS,
  MANUAL_SYNC_COOLDOWN_MS,
  POLL_INTERVAL_MS,
  SERVER_ORDER,
  type AlbionServerId,
} from '../config/servers.js';
import {
  db,
  type FarmingCycleRecord,
  type GoldLiveQuoteRecord,
  type PriceAlertRecord,
  type UserWalletRecord,
} from '../db/database.js';
import { fetchGoldRange, fetchLatestGold } from './aodpClient.js';

interface SseClient {
  id: number;
  userId: string | null;
  server: AlbionServerId;
  res: Response;
}

class SyncScheduler {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private clients = new Map<number, SseClient>();
  private nextClientId = 1;
  private backfillRunning = new Set<AlbionServerId>();
  private lastManualSync = new Map<AlbionServerId, number>();

  start(): void {
    console.log('[SyncScheduler] Starting initial live sync & background 1-year backfill...');

    // 1. Immediate live tick fetch for all servers so UI loads fast
    void this.syncAllLatest().then(() => {
      // 2. Non-blocking 1-year backfill prioritized by SERVER_ORDER (east -> west -> europe)
      void this.runBackfillQueue();
    });

    // 3. Smart polling: check every 60s — poll every minute during :00–:10 (hourly rollover)
    // and every 5 minutes otherwise so new hourly AODP candles land quickly without waste
    let minuteTick = 0;
    this.pollTimer = setInterval(() => {
      minuteTick += 1;
      void this.evaluateHarvestReadyCycles();
      const utcMinute = new Date().getUTCMinutes();
      const isRolloverWindow = utcMinute <= 10;
      const pollMinutes = Math.max(1, Math.round(POLL_INTERVAL_MS / 60_000));
      if (isRolloverWindow || minuteTick % pollMinutes === 0) {
        void this.syncAllLatest();
      }
    }, 60_000);

    void this.evaluateHarvestReadyCycles();

    // 4. SSE heartbeat every 30s to keep connections alive through proxies
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        try {
          client.res.write(`event: ping\ndata: {"ts":${Date.now()}}\n\n`);
        } catch {
          this.clients.delete(client.id);
        }
      }
    }, 30_000);
  }

  stop(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    for (const client of this.clients.values()) {
      client.res.end();
    }
    this.clients.clear();
  }

  isBackfillRunning(server: AlbionServerId): boolean {
    return this.backfillRunning.has(server);
  }

  addSseClient(server: AlbionServerId, res: Response, userId: string | null = null): () => void {
    const id = this.nextClientId++;
    this.clients.set(id, { id, userId, server, res });

    const syncState = db.getSyncState(server, this.isBackfillRunning(server));
    const latest = db.getLatestTick(server);
    this.sendEvent(res, 'connected', {
      server,
      latest,
      syncState,
    });

    return () => {
      this.clients.delete(id);
    };
  }

  private sendEvent(res: Response, event: string, payload: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  }

  private broadcast(server: AlbionServerId, event: string, payload: unknown): void {
    for (const client of this.clients.values()) {
      if (client.server !== server) continue;
      try {
        this.sendEvent(client.res, event, payload);
      } catch {
        this.clients.delete(client.id);
      }
    }
  }

  private broadcastToUser(
    userId: string,
    server: AlbionServerId,
    event: string,
    payload: unknown
  ): void {
    for (const client of this.clients.values()) {
      if (client.server !== server || client.userId !== userId) continue;
      try {
        this.sendEvent(client.res, event, payload);
      } catch {
        this.clients.delete(client.id);
      }
    }
  }

  broadcastLiveQuote(server: AlbionServerId, liveQuote: GoldLiveQuoteRecord): void {
    this.broadcast(server, 'live-quote', { server, liveQuote });
    void this.evaluateAlerts(server, liveQuote.midPrice);
  }

  broadcastWalletUpdate(userId: string, server: AlbionServerId, wallet: UserWalletRecord): void {
    this.broadcastToUser(userId, server, 'wallet-update', { server, wallet });
  }

  async syncLatest(server: AlbionServerId, count = 48): Promise<{ inserted: number; latestPrice: number | null }> {
    try {
      const ticks = await fetchLatestGold(server, count);
      const inserted = db.upsertGoldTicks(server, ticks);
      const latest = db.getLatestTick(server);
      const syncState = db.getSyncState(server, this.isBackfillRunning(server));

      this.broadcast(server, 'gold-update', {
        server,
        latest,
        syncState,
      });

      if (latest) {
        await this.evaluateAlerts(server, latest.price);
      }

      return { inserted, latestPrice: latest?.price ?? null };
    } catch (err) {
      console.error(`[SyncScheduler] Failed latest sync for ${server}:`, err);
      return { inserted: 0, latestPrice: db.getLatestTick(server)?.price ?? null };
    }
  }

  async triggerManualSync(server: AlbionServerId): Promise<{
    throttled: boolean;
    retryAfterSec?: number;
    inserted: number;
    latestPrice: number | null;
  }> {
    const now = Date.now();
    const prev = this.lastManualSync.get(server) ?? 0;
    const elapsed = now - prev;
    if (elapsed < MANUAL_SYNC_COOLDOWN_MS) {
      return {
        throttled: true,
        retryAfterSec: Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000),
        inserted: 0,
        latestPrice: db.getLatestTick(server)?.price ?? null,
      };
    }

    this.lastManualSync.set(server, now);
    const result = await this.syncLatest(server, 72);
    return { throttled: false, ...result };
  }

  private async evaluateAlerts(server: AlbionServerId, latestPrice: number): Promise<void> {
    const activeAlerts = db.listActiveAlertsForServer(server);
    if (activeAlerts.length === 0) return;

    for (const alert of activeAlerts) {
      const hit =
        (alert.direction === 'below' && latestPrice <= alert.targetPrice) ||
        (alert.direction === 'above' && latestPrice >= alert.targetPrice);

      if (!hit) continue;

      const updated = db.markAlertTriggered(alert.id);
      if (!updated) continue;

      this.broadcastToUser(updated.userId, server, 'alert-triggered', {
        server,
        currentPrice: latestPrice,
        alert: updated,
      });

      const resolved = db.getResolvedDiscordTarget(updated.userId, updated.direction);
      const webhookUrl = updated.webhookUrl ?? resolved.webhookUrl;
      if (webhookUrl) {
        await this.sendDiscordWebhook(updated, latestPrice, webhookUrl, resolved.mention);
      }
    }
  }

  private async sendDiscordWebhook(
    alert: PriceAlertRecord,
    currentPrice: number,
    resolvedUrl: string,
    mention: string | null
  ): Promise<void> {
    const url = resolvedUrl;
    if (
      !url ||
      (!url.startsWith('https://discord.com/api/webhooks/') &&
        !url.startsWith('https://discordapp.com/api/webhooks/'))
    ) {
      return;
    }

    const serverLabel = ALBION_SERVERS[alert.server].label;
    const isBuy = alert.direction === 'below';
    const title = isBuy
      ? `🟢 Gold Buy Target Hit — ${serverLabel}`
      : `🔴 Gold Sell Target Hit — ${serverLabel}`;

    const description = [
      `**Current Avg Price:** \`1 Gold = ${currentPrice.toLocaleString('en-US')} Silver\``,
      `**Target Condition:** ${isBuy ? 'Drops to / below' : 'Rises to / above'} \`${alert.targetPrice.toLocaleString('en-US')} Silver\``,
      alert.note ? `**Note:** ${alert.note}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const payload: Record<string, unknown> = {
      username: 'AlbionHub Alerts',
      embeds: [
        {
          title,
          description,
          color: isBuy ? 0x16a34a : 0xdc2626,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    if (mention) {
      payload.content = mention;
      payload.allowed_mentions = { parse: ['users', 'roles', 'everyone'] };
    }

    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SyncScheduler] Failed to send Discord webhook:', err);
    }
  }

  private async evaluateHarvestReadyCycles(): Promise<void> {
    const nowSec = Math.floor(Date.now() / 1000);
    const dueCycles = db.listDueHarvestNotifyCycles(nowSec);
    if (dueCycles.length === 0) return;

    for (const cycle of dueCycles) {
      db.markHarvestNotified(cycle.id);
      const spec = FARMING_CATALOG_BY_ID[cycle.cropId];
      const cropName = spec ? `T${spec.tier} ${spec.name}` : cycle.cropId;

      this.broadcastToUser(cycle.userId, cycle.server, 'harvest-ready', {
        server: cycle.server,
        cycle,
        cropName,
      });

      const settings = db.getFarmingSettings(cycle.userId, cycle.server);
      if (!settings.discordHarvestPing) continue;

      const buyTarget = db.getResolvedDiscordTarget(cycle.userId, 'below');
      const sellTarget = db.getResolvedDiscordTarget(cycle.userId, 'above');
      const webhookUrl = buyTarget.webhookUrl ?? sellTarget.webhookUrl;
      const mention = buyTarget.mention ?? sellTarget.mention;
      if (webhookUrl) {
        await this.sendHarvestDiscordWebhook(cycle, cropName, webhookUrl, mention);
      }
    }
  }

  private async sendHarvestDiscordWebhook(
    cycle: FarmingCycleRecord,
    cropName: string,
    url: string,
    mention: string | null
  ): Promise<void> {
    if (
      !url.startsWith('https://discord.com/api/webhooks/') &&
      !url.startsWith('https://discordapp.com/api/webhooks/')
    ) {
      return;
    }

    const serverLabel = ALBION_SERVERS[cycle.server].label;
    const description = [
      `**Island City:** \`${cycle.city}\` (${serverLabel})`,
      `**Crop / Herb:** \`${cropName}\` — **${cycle.plotCount} Plot(s)** (${cycle.seedsPlanted} spots)`,
      cycle.note ? `**Note:** ${cycle.note}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const payload: Record<string, unknown> = {
      username: 'AlbionHub Island Farming',
      embeds: [
        {
          title: `🌱 Island Harvest Ready — ${cycle.city}`,
          description,
          color: 0x22c55e,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    if (mention) {
      payload.content = mention;
      payload.allowed_mentions = { parse: ['users', 'roles', 'everyone'] };
    }

    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SyncScheduler] Failed to send Harvest Discord webhook:', err);
    }
  }

  private async syncAllLatest(): Promise<void> {
    for (const server of SERVER_ORDER) {
      await this.syncLatest(server, 48);
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  private async runBackfillQueue(): Promise<void> {
    for (const server of SERVER_ORDER) {
      const state = db.getSyncState(server);
      const targetOldestSec = Math.floor(Date.now() / 1000) - (BACKFILL_DAYS - 7) * 86400;
      const alreadyHasFullYear =
        state.backfillCompleted &&
        state.oldestTimestamp !== null &&
        state.oldestTimestamp <= targetOldestSec;

      if (alreadyHasFullYear) {
        console.log(
          `[SyncScheduler] ${server} already has 1-year history (${state.totalRecords} ticks). Skipping backfill.`
        );
        continue;
      }

      await this.backfillServer(server);
    }
  }

  private async backfillServer(server: AlbionServerId): Promise<void> {
    if (this.backfillRunning.has(server)) return;
    this.backfillRunning.add(server);
    this.broadcast(server, 'sync-status', {
      server,
      syncState: db.getSyncState(server, true),
    });

    console.log(`[SyncScheduler] Starting ${BACKFILL_DAYS}-day backfill for ${server}...`);

    try {
      const now = new Date();
      const totalChunks = Math.ceil(BACKFILL_DAYS / BACKFILL_CHUNK_DAYS);

      for (let i = 0; i < totalChunks; i++) {
        const endDate = new Date(now.getTime() - i * BACKFILL_CHUNK_DAYS * 86400_000);
        const startDate = new Date(
          now.getTime() - Math.min((i + 1) * BACKFILL_CHUNK_DAYS, BACKFILL_DAYS) * 86400_000
        );

        try {
          const ticks = await fetchGoldRange(server, startDate, endDate);
          if (ticks.length > 0) {
            db.upsertGoldTicks(server, ticks);
            this.broadcast(server, 'gold-update', {
              server,
              latest: db.getLatestTick(server),
              syncState: db.getSyncState(server, true),
              chunkCompleted: i + 1,
              totalChunks,
            });
          }
        } catch (err) {
          console.warn(
            `[SyncScheduler] Chunk ${i + 1}/${totalChunks} failed for ${server}:`,
            err instanceof Error ? err.message : err
          );
        }

        // Polite delay between chunks to stay well under AODP rate limit (100 req/min)
        await new Promise((r) => setTimeout(r, 900));
      }

      db.markBackfillCompleted(server, true);
      console.log(
        `[SyncScheduler] Backfill completed for ${server} (${db.getSyncState(server).totalRecords} ticks).`
      );
    } finally {
      this.backfillRunning.delete(server);
      this.broadcast(server, 'sync-status', {
        server,
        syncState: db.getSyncState(server, false),
      });
    }
  }
}

export const syncScheduler = new SyncScheduler();
