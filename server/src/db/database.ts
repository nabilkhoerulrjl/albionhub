import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { AlbionServerId } from '../config/servers.js';
import { decryptSecret, encryptSecret, generateToken, sha256 } from '../utils/crypto.js';

export interface PublicUserRecord {
  id: string;
  provider: 'local' | 'google';
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  createdAt: number;
}

export interface UserWithPasswordRecord extends PublicUserRecord {
  passwordHash: string | null;
}

export interface GoldTick {
  timestamp: number; // UTC Unix seconds
  price: number;
}

export interface SyncStateRecord {
  server: AlbionServerId;
  lastSyncedAt: number | null;
  backfillCompleted: boolean;
  backfillInProgress: boolean;
  oldestTimestamp: number | null;
  newestTimestamp: number | null;
  totalRecords: number;
}

export type AlertDirection = 'above' | 'below';

export interface PriceAlertRecord {
  id: string;
  userId: string;
  server: AlbionServerId;
  direction: AlertDirection;
  targetPrice: number;
  note: string | null;
  webhookUrl: string | null;
  active: boolean;
  triggeredAt: number | null;
  createdAt: number;
}

export type TradeSide = 'buy' | 'sell';

export interface GoldTradeRecord {
  id: string;
  userId: string;
  server: AlbionServerId;
  side: TradeSide;
  goldAmount: number;
  pricePerGold: number;
  tradedAt: number;
  note: string | null;
  createdAt: number;
}

export interface ServerCalibrationRecord {
  userId: string;
  server: AlbionServerId;
  spreadPercent: number;
  lastIngameBuy: number | null;
  lastIngameSell: number | null;
  calibratedAt: number | null;
}

export interface NotificationSettingsPublic {
  hasBuyWebhook: boolean;
  sellSameAsBuy: boolean;
  hasSellWebhook: boolean;
  discordMention: string | null;
  updatedAt: number | null;
}

export interface GoldLiveQuoteRecord {
  id: number;
  server: AlbionServerId;
  buyPrice: number;
  sellPrice: number;
  midPrice: number;
  source: string;
  capturedAt: number;
}

export interface UserWalletRecord {
  userId: string;
  server: AlbionServerId;
  characterName: string | null;
  goldBalance: number;
  silverBalance: number;
  updatedAt: number;
}

export const DEFAULT_SPREAD_PERCENT = 0.3;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'albionhub.db');

export class AlbionDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string = DB_PATH) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL DEFAULT 'local',
        provider_id TEXT,
        email TEXT,
        password_hash TEXT,
        display_name TEXT NOT NULL,
        avatar_url TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
        ON users (email) WHERE email IS NOT NULL;

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user
        ON sessions (user_id);

      CREATE TABLE IF NOT EXISTS gold_prices (
        server TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        price INTEGER NOT NULL,
        PRIMARY KEY (server, timestamp)
      );

      CREATE INDEX IF NOT EXISTS idx_gold_prices_server_ts
        ON gold_prices (server, timestamp DESC);

      CREATE TABLE IF NOT EXISTS sync_state (
        server TEXT PRIMARY KEY,
        last_synced_at INTEGER,
        backfill_completed INTEGER NOT NULL DEFAULT 0,
        oldest_timestamp INTEGER,
        newest_timestamp INTEGER,
        total_records INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS price_alerts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('above', 'below')),
        target_price INTEGER NOT NULL,
        note TEXT,
        webhook_url TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        triggered_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_price_alerts_user_server
        ON price_alerts (user_id, server, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_price_alerts_active_server
        ON price_alerts (server, active);

      CREATE TABLE IF NOT EXISTS gold_trades (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
        gold_amount INTEGER NOT NULL,
        price_per_gold INTEGER NOT NULL,
        traded_at INTEGER NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_gold_trades_user_server
        ON gold_trades (user_id, server, traded_at DESC);

      CREATE TABLE IF NOT EXISTS server_calibration (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        spread_percent REAL NOT NULL DEFAULT 0.30,
        last_ingame_buy INTEGER,
        last_ingame_sell INTEGER,
        calibrated_at INTEGER,
        PRIMARY KEY (user_id, server)
      );

      CREATE TABLE IF NOT EXISTS gold_live_quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        server TEXT NOT NULL,
        buy_price INTEGER NOT NULL,
        sell_price INTEGER NOT NULL,
        mid_price INTEGER NOT NULL,
        source TEXT NOT NULL DEFAULT 'agent',
        captured_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_gold_live_quotes_server_ts
        ON gold_live_quotes (server, captured_at DESC);

      CREATE TABLE IF NOT EXISTS user_wallets (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        character_name TEXT,
        gold_balance INTEGER NOT NULL DEFAULT 0,
        silver_balance INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, server)
      );

      CREATE TABLE IF NOT EXISTS agent_tokens (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_notification_settings (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        buy_webhook_url TEXT,
        sell_same_as_buy INTEGER NOT NULL DEFAULT 1,
        sell_webhook_url TEXT,
        discord_mention TEXT,
        updated_at INTEGER NOT NULL
      );
    `);

    // Safe migration for existing databases created before password_hash column existed
    const userCols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    if (!userCols.some((c) => c.name === 'password_hash')) {
      this.db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
    }

    // Safe migration for discord_mention column on user_notification_settings
    const notifCols = this.db
      .prepare('PRAGMA table_info(user_notification_settings)')
      .all() as Array<{ name: string }>;
    if (!notifCols.some((c) => c.name === 'discord_mention')) {
      this.db.exec('ALTER TABLE user_notification_settings ADD COLUMN discord_mention TEXT;');
    }

    // Ensure gold_prices remains 100% pure AODP hourly snapshots (remove any non-hourly manual ticks)
    const cleanup = this.db.prepare('DELETE FROM gold_prices WHERE (timestamp % 3600) != 0').run();
    if (Number(cleanup.changes) > 0) {
      this.refreshSyncStats('east', false);
      this.refreshSyncStats('west', false);
      this.refreshSyncStats('europe', false);
    }

    // Purge expired sessions on startup
    const nowSec = Math.floor(Date.now() / 1000);
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowSec);
  }

  // ---------------------------------------------------------------------------
  // Users & Sessions (Local + Google SSO)
  // ---------------------------------------------------------------------------
  private mapPublicUser(row: Record<string, unknown>): PublicUserRecord {
    return {
      id: String(row.id),
      provider: (row.provider === 'google' ? 'google' : 'local') as 'local' | 'google',
      email: row.email ? String(row.email) : null,
      displayName: String(row.display_name),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      createdAt: Number(row.created_at),
    };
  }

  createLocalUser(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): PublicUserRecord {
    const id = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const normalizedEmail = input.email.trim().toLowerCase();
    this.db
      .prepare(
        `
        INSERT INTO users (id, provider, email, password_hash, display_name, created_at)
        VALUES (?, 'local', ?, ?, ?, ?)
      `
      )
      .run(id, normalizedEmail, input.passwordHash, input.displayName.trim(), nowSec);

    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapPublicUser(row);
  }

  findUserByEmail(email: string): UserWithPasswordRecord | null {
    const normalizedEmail = email.trim().toLowerCase();
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalizedEmail) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      ...this.mapPublicUser(row),
      passwordHash: row.password_hash ? String(row.password_hash) : null,
    };
  }

  findOrCreateGoogleUser(input: {
    providerId: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
  }): PublicUserRecord {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existingByProvider = this.db
      .prepare("SELECT * FROM users WHERE provider = 'google' AND provider_id = ?")
      .get(input.providerId) as Record<string, unknown> | undefined;

    if (existingByProvider) {
      this.db
        .prepare('UPDATE users SET display_name = ?, avatar_url = ? WHERE id = ?')
        .run(input.displayName.trim(), input.avatarUrl ?? null, String(existingByProvider.id));
      const updated = this.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(String(existingByProvider.id)) as Record<string, unknown>;
      return this.mapPublicUser(updated);
    }

    const existingByEmail = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalizedEmail) as Record<string, unknown> | undefined;

    if (existingByEmail) {
      this.db
        .prepare(
          "UPDATE users SET provider = 'google', provider_id = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?"
        )
        .run(input.providerId, input.avatarUrl ?? null, String(existingByEmail.id));
      const updated = this.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(String(existingByEmail.id)) as Record<string, unknown>;
      return this.mapPublicUser(updated);
    }

    const id = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO users (id, provider, provider_id, email, display_name, avatar_url, created_at)
        VALUES (?, 'google', ?, ?, ?, ?, ?)
      `
      )
      .run(id, input.providerId, normalizedEmail, input.displayName.trim(), input.avatarUrl ?? null, nowSec);

    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapPublicUser(row);
  }

  createSession(userId: string, ttlSeconds = 30 * 24 * 3600): string {
    const rawToken = generateToken(32);
    const tokenHash = sha256(rawToken);
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = nowSec + ttlSeconds;

    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, expiresAt, nowSec);

    return rawToken;
  }

  getUserBySessionToken(rawToken: string): PublicUserRecord | null {
    if (!rawToken) return null;
    const tokenHash = sha256(rawToken);
    const nowSec = Math.floor(Date.now() / 1000);
    const row = this.db
      .prepare(
        `
        SELECT u.*
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?
      `
      )
      .get(tokenHash, nowSec) as Record<string, unknown> | undefined;

    if (!row) return null;
    return this.mapPublicUser(row);
  }

  deleteSession(rawToken: string): void {
    if (!rawToken) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(rawToken));
  }

  // ---------------------------------------------------------------------------
  // Gold Prices & Sync State
  // ---------------------------------------------------------------------------
  upsertGoldTicks(server: AlbionServerId, ticks: GoldTick[]): number {
    if (ticks.length === 0) return 0;

    const stmt = this.db.prepare(`
      INSERT INTO gold_prices (server, timestamp, price)
      VALUES (?, ?, ?)
      ON CONFLICT(server, timestamp) DO UPDATE SET price = excluded.price
    `);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const tick of ticks) {
        stmt.run(server, tick.timestamp, tick.price);
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    this.refreshSyncStats(server);
    return ticks.length;
  }

  refreshSyncStats(server: AlbionServerId, markSyncedNow = true): void {
    const agg = this.db
      .prepare(
        `
        SELECT
          MIN(timestamp) AS oldest_ts,
          MAX(timestamp) AS newest_ts,
          COUNT(*) AS total
        FROM gold_prices
        WHERE server = ?
      `
      )
      .get(server) as
      | { oldest_ts: number | null; newest_ts: number | null; total: number }
      | undefined;

    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO sync_state (server, last_synced_at, oldest_timestamp, newest_timestamp, total_records)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(server) DO UPDATE SET
          last_synced_at = CASE WHEN ? = 1 THEN excluded.last_synced_at ELSE sync_state.last_synced_at END,
          oldest_timestamp = excluded.oldest_timestamp,
          newest_timestamp = excluded.newest_timestamp,
          total_records = excluded.total_records
      `
      )
      .run(
        server,
        nowSec,
        agg?.oldest_ts ?? null,
        agg?.newest_ts ?? null,
        agg?.total ?? 0,
        markSyncedNow ? 1 : 0
      );
  }

  markBackfillCompleted(server: AlbionServerId, completed = true): void {
    this.db
      .prepare(
        `
        INSERT INTO sync_state (server, backfill_completed)
        VALUES (?, ?)
        ON CONFLICT(server) DO UPDATE SET backfill_completed = excluded.backfill_completed
      `
      )
      .run(server, completed ? 1 : 0);
  }

  getSyncState(server: AlbionServerId, backfillInProgress = false): SyncStateRecord {
    const row = this.db
      .prepare(
        `
        SELECT server, last_synced_at, backfill_completed, oldest_timestamp, newest_timestamp, total_records
        FROM sync_state
        WHERE server = ?
      `
      )
      .get(server) as
      | {
          server: AlbionServerId;
          last_synced_at: number | null;
          backfill_completed: number;
          oldest_timestamp: number | null;
          newest_timestamp: number | null;
          total_records: number;
        }
      | undefined;

    return {
      server,
      lastSyncedAt: row?.last_synced_at ?? null,
      backfillCompleted: Boolean(row?.backfill_completed),
      backfillInProgress,
      oldestTimestamp: row?.oldest_timestamp ?? null,
      newestTimestamp: row?.newest_timestamp ?? null,
      totalRecords: row?.total_records ?? 0,
    };
  }

  getGoldTicks(server: AlbionServerId, fromTimestamp?: number): GoldTick[] {
    if (typeof fromTimestamp === 'number' && fromTimestamp > 0) {
      const rows = this.db
        .prepare(
          `
          SELECT timestamp, price
          FROM gold_prices
          WHERE server = ? AND timestamp >= ?
          ORDER BY timestamp ASC
        `
        )
        .all(server, fromTimestamp) as unknown as GoldTick[];
      return rows;
    }

    const rows = this.db
      .prepare(
        `
        SELECT timestamp, price
        FROM gold_prices
        WHERE server = ?
        ORDER BY timestamp ASC
      `
      )
      .all(server) as unknown as GoldTick[];
    return rows;
  }

  getLatestTick(server: AlbionServerId): GoldTick | null {
    const row = this.db
      .prepare(
        `
        SELECT timestamp, price
        FROM gold_prices
        WHERE server = ?
        ORDER BY timestamp DESC
        LIMIT 1
      `
      )
      .get(server) as unknown as GoldTick | undefined;

    return row ?? null;
  }

  // ---------------------------------------------------------------------------
  // Price Alerts (user_id scoped, SSO-ready)
  // ---------------------------------------------------------------------------
  private mapAlertRow(row: Record<string, unknown>): PriceAlertRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      server: row.server as AlbionServerId,
      direction: row.direction as AlertDirection,
      targetPrice: Number(row.target_price),
      note: row.note ? String(row.note) : null,
      webhookUrl: row.webhook_url ? decryptSecret(String(row.webhook_url)) : null,
      active: Boolean(row.active),
      triggeredAt: row.triggered_at !== null && row.triggered_at !== undefined ? Number(row.triggered_at) : null,
      createdAt: Number(row.created_at),
    };
  }

  listAlerts(userId: string, server: AlbionServerId): PriceAlertRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM price_alerts
        WHERE user_id = ? AND server = ?
        ORDER BY active DESC, created_at DESC
      `
      )
      .all(userId, server) as Record<string, unknown>[];
    return rows.map((r) => this.mapAlertRow(r));
  }

  listActiveAlertsForServer(server: AlbionServerId): PriceAlertRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM price_alerts
        WHERE server = ? AND active = 1
      `
      )
      .all(server) as Record<string, unknown>[];
    return rows.map((r) => this.mapAlertRow(r));
  }

  createAlert(input: {
    userId: string;
    server: AlbionServerId;
    direction: AlertDirection;
    targetPrice: number;
    note?: string | null;
    webhookUrl?: string | null;
  }): PriceAlertRecord {
    const id = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const encryptedWebhook = input.webhookUrl?.trim()
      ? encryptSecret(input.webhookUrl.trim())
      : null;

    this.db
      .prepare(
        `
        INSERT INTO price_alerts (id, user_id, server, direction, target_price, note, webhook_url, active, triggered_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)
      `
      )
      .run(
        id,
        input.userId,
        input.server,
        input.direction,
        Math.round(input.targetPrice),
        input.note?.trim() || null,
        encryptedWebhook,
        nowSec
      );

    const row = this.db
      .prepare('SELECT * FROM price_alerts WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapAlertRow(row);
  }

  markAlertTriggered(id: string): PriceAlertRecord | null {
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        UPDATE price_alerts
        SET active = 0, triggered_at = ?
        WHERE id = ?
      `
      )
      .run(nowSec, id);

    const row = this.db
      .prepare('SELECT * FROM price_alerts WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAlertRow(row) : null;
  }

  rearmAlert(userId: string, id: string): PriceAlertRecord | null {
    this.db
      .prepare(
        `
        UPDATE price_alerts
        SET active = 1, triggered_at = NULL
        WHERE id = ? AND user_id = ?
      `
      )
      .run(id, userId);

    const row = this.db
      .prepare('SELECT * FROM price_alerts WHERE id = ? AND user_id = ?')
      .get(id, userId) as Record<string, unknown> | undefined;
    return row ? this.mapAlertRow(row) : null;
  }

  updateAlert(
    userId: string,
    id: string,
    input: {
      direction: AlertDirection;
      targetPrice: number;
      note?: string | null;
      webhookUrl?: string | null;
    }
  ): PriceAlertRecord | null {
    const existing = this.db
      .prepare('SELECT * FROM price_alerts WHERE id = ? AND user_id = ?')
      .get(id, userId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const nextWebhook =
      input.webhookUrl === undefined
        ? (existing.webhook_url as string | null)
        : input.webhookUrl && input.webhookUrl.trim().length > 0
          ? encryptSecret(input.webhookUrl.trim())
          : null;

    this.db
      .prepare(
        `
        UPDATE price_alerts
        SET direction = ?, target_price = ?, note = ?, webhook_url = ?, active = 1, triggered_at = NULL
        WHERE id = ? AND user_id = ?
      `
      )
      .run(
        input.direction,
        Math.round(input.targetPrice),
        input.note?.trim() || null,
        nextWebhook,
        id,
        userId
      );

    const row = this.db
      .prepare('SELECT * FROM price_alerts WHERE id = ? AND user_id = ?')
      .get(id, userId) as Record<string, unknown> | undefined;
    return row ? this.mapAlertRow(row) : null;
  }

  deleteAlert(userId: string, id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM price_alerts WHERE id = ? AND user_id = ?')
      .run(id, userId);
    return Number(res.changes) > 0;
  }

  // ---------------------------------------------------------------------------
  // Gold Trade Journal (user_id scoped, SSO-ready)
  // ---------------------------------------------------------------------------
  private mapTradeRow(row: Record<string, unknown>): GoldTradeRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      server: row.server as AlbionServerId,
      side: row.side as TradeSide,
      goldAmount: Number(row.gold_amount),
      pricePerGold: Number(row.price_per_gold),
      tradedAt: Number(row.traded_at),
      note: row.note ? String(row.note) : null,
      createdAt: Number(row.created_at),
    };
  }

  listTrades(userId: string, server: AlbionServerId): GoldTradeRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM gold_trades
        WHERE user_id = ? AND server = ?
        ORDER BY traded_at DESC, created_at DESC
      `
      )
      .all(userId, server) as Record<string, unknown>[];
    return rows.map((r) => this.mapTradeRow(r));
  }

  createTrade(input: {
    userId: string;
    server: AlbionServerId;
    side: TradeSide;
    goldAmount: number;
    pricePerGold: number;
    tradedAt?: number;
    note?: string | null;
  }): GoldTradeRecord {
    const id = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const tradedAt = input.tradedAt && input.tradedAt > 0 ? Math.floor(input.tradedAt) : nowSec;
    this.db
      .prepare(
        `
        INSERT INTO gold_trades (id, user_id, server, side, gold_amount, price_per_gold, traded_at, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        id,
        input.userId,
        input.server,
        input.side,
        Math.round(input.goldAmount),
        Math.round(input.pricePerGold),
        tradedAt,
        input.note?.trim() || null,
        nowSec
      );

    const row = this.db
      .prepare('SELECT * FROM gold_trades WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapTradeRow(row);
  }

  deleteTrade(userId: string, id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM gold_trades WHERE id = ? AND user_id = ?')
      .run(id, userId);
    return Number(res.changes) > 0;
  }

  updateTrade(
    userId: string,
    id: string,
    input: {
      side: TradeSide;
      goldAmount: number;
      pricePerGold: number;
      note?: string | null;
    }
  ): GoldTradeRecord | null {
    const res = this.db
      .prepare(
        `
        UPDATE gold_trades
        SET side = ?, gold_amount = ?, price_per_gold = ?, note = ?
        WHERE id = ? AND user_id = ?
      `
      )
      .run(
        input.side,
        Math.round(input.goldAmount),
        Math.round(input.pricePerGold),
        input.note?.trim() || null,
        id,
        userId
      );

    if (Number(res.changes) === 0) return null;
    const row = this.db
      .prepare('SELECT * FROM gold_trades WHERE id = ? AND user_id = ?')
      .get(id, userId) as Record<string, unknown> | undefined;
    return row ? this.mapTradeRow(row) : null;
  }

  // ---------------------------------------------------------------------------
  // Per-User Discord Notification Settings (encrypted at rest)
  // ---------------------------------------------------------------------------
  getNotificationSettings(userId: string): NotificationSettingsPublic {
    const row = this.db
      .prepare('SELECT * FROM user_notification_settings WHERE user_id = ?')
      .get(userId) as Record<string, unknown> | undefined;

    if (!row) {
      return {
        hasBuyWebhook: false,
        sellSameAsBuy: true,
        hasSellWebhook: false,
        discordMention: null,
        updatedAt: null,
      };
    }

    const hasBuy = Boolean(row.buy_webhook_url && String(row.buy_webhook_url).length > 0);
    const sellSame = Number(row.sell_same_as_buy) === 1;
    const hasSell = sellSame
      ? hasBuy
      : Boolean(row.sell_webhook_url && String(row.sell_webhook_url).length > 0);

    return {
      hasBuyWebhook: hasBuy,
      sellSameAsBuy: sellSame,
      hasSellWebhook: hasSell,
      discordMention: row.discord_mention ? String(row.discord_mention) : null,
      updatedAt: Number(row.updated_at),
    };
  }

  saveNotificationSettings(
    userId: string,
    input: {
      buyWebhookUrl?: string | null;
      sellSameAsBuy: boolean;
      sellWebhookUrl?: string | null;
      discordMention?: string | null;
    }
  ): NotificationSettingsPublic {
    const existing = this.db
      .prepare('SELECT * FROM user_notification_settings WHERE user_id = ?')
      .get(userId) as Record<string, unknown> | undefined;

    const nextBuy =
      input.buyWebhookUrl === undefined
        ? ((existing?.buy_webhook_url as string | null) ?? null)
        : input.buyWebhookUrl && input.buyWebhookUrl.trim().length > 0
          ? encryptSecret(input.buyWebhookUrl.trim())
          : null;

    const nextSell = input.sellSameAsBuy
      ? null
      : input.sellWebhookUrl === undefined
        ? ((existing?.sell_webhook_url as string | null) ?? null)
        : input.sellWebhookUrl && input.sellWebhookUrl.trim().length > 0
          ? encryptSecret(input.sellWebhookUrl.trim())
          : null;

    const nextMention =
      input.discordMention === undefined
        ? ((existing?.discord_mention as string | null) ?? null)
        : input.discordMention && input.discordMention.trim().length > 0
          ? input.discordMention.trim()
          : null;

    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO user_notification_settings (user_id, buy_webhook_url, sell_same_as_buy, sell_webhook_url, discord_mention, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          buy_webhook_url = excluded.buy_webhook_url,
          sell_same_as_buy = excluded.sell_same_as_buy,
          sell_webhook_url = excluded.sell_webhook_url,
          discord_mention = excluded.discord_mention,
          updated_at = excluded.updated_at
      `
      )
      .run(userId, nextBuy, input.sellSameAsBuy ? 1 : 0, nextSell, nextMention, nowSec);

    return this.getNotificationSettings(userId);
  }

  getResolvedDiscordTarget(
    userId: string,
    direction: AlertDirection
  ): { webhookUrl: string | null; mention: string | null } {
    const row = this.db
      .prepare('SELECT * FROM user_notification_settings WHERE user_id = ?')
      .get(userId) as Record<string, unknown> | undefined;
    if (!row) return { webhookUrl: null, mention: null };

    const sellSame = Number(row.sell_same_as_buy) === 1;
    const rawEncrypted =
      direction === 'below'
        ? (row.buy_webhook_url as string | null)
        : sellSame
          ? (row.buy_webhook_url as string | null)
          : (row.sell_webhook_url as string | null);

    return {
      webhookUrl: rawEncrypted ? decryptSecret(rawEncrypted) : null,
      mention: row.discord_mention ? String(row.discord_mention) : null,
    };
  }

  getResolvedWebhookUrl(userId: string, direction: AlertDirection): string | null {
    return this.getResolvedDiscordTarget(userId, direction).webhookUrl;
  }

  // ---------------------------------------------------------------------------
  // Per-Server Spread Calibration (user_id scoped, SSO-ready)
  // ---------------------------------------------------------------------------
  getCalibration(userId: string, server: AlbionServerId): ServerCalibrationRecord {
    const row = this.db
      .prepare(
        `
        SELECT user_id, server, spread_percent, last_ingame_buy, last_ingame_sell, calibrated_at
        FROM server_calibration
        WHERE user_id = ? AND server = ?
      `
      )
      .get(userId, server) as
      | {
          user_id: string;
          server: AlbionServerId;
          spread_percent: number;
          last_ingame_buy: number | null;
          last_ingame_sell: number | null;
          calibrated_at: number | null;
        }
      | undefined;

    if (!row) {
      return {
        userId,
        server,
        spreadPercent: DEFAULT_SPREAD_PERCENT,
        lastIngameBuy: null,
        lastIngameSell: null,
        calibratedAt: null,
      };
    }

    return {
      userId: row.user_id,
      server: row.server,
      spreadPercent: Number(row.spread_percent),
      lastIngameBuy: row.last_ingame_buy !== null ? Number(row.last_ingame_buy) : null,
      lastIngameSell: row.last_ingame_sell !== null ? Number(row.last_ingame_sell) : null,
      calibratedAt: row.calibrated_at !== null ? Number(row.calibrated_at) : null,
    };
  }

  upsertCalibration(
    userId: string,
    server: AlbionServerId,
    ingameBuy: number,
    ingameSell: number
  ): ServerCalibrationRecord {
    const mid = (ingameBuy + ingameSell) / 2;
    const rawPct = mid > 0 ? ((ingameBuy - ingameSell) / mid) * 100 : DEFAULT_SPREAD_PERCENT;
    const spreadPercent = Number(Math.max(0, Math.min(10, rawPct)).toFixed(3));
    const nowSec = Math.floor(Date.now() / 1000);

    this.db
      .prepare(
        `
        INSERT INTO server_calibration (user_id, server, spread_percent, last_ingame_buy, last_ingame_sell, calibrated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, server) DO UPDATE SET
          spread_percent = excluded.spread_percent,
          last_ingame_buy = excluded.last_ingame_buy,
          last_ingame_sell = excluded.last_ingame_sell,
          calibrated_at = excluded.calibrated_at
      `
      )
      .run(userId, server, spreadPercent, Math.round(ingameBuy), Math.round(ingameSell), nowSec);

    return this.getCalibration(userId, server);
  }

  setCalibrationSpread(
    userId: string,
    server: AlbionServerId,
    spreadPercent: number
  ): ServerCalibrationRecord {
    const clamped = Number(Math.max(0, Math.min(10, spreadPercent)).toFixed(3));
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO server_calibration (user_id, server, spread_percent, calibrated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, server) DO UPDATE SET
          spread_percent = excluded.spread_percent,
          calibrated_at = excluded.calibrated_at
      `
      )
      .run(userId, server, clamped, nowSec);
    return this.getCalibration(userId, server);
  }

  // ---------------------------------------------------------------------------
  // Live Agent Quotes, Wallets & Tokens (SSO-ready)
  // ---------------------------------------------------------------------------
  getOrCreateAgentToken(userId: string): string {
    const existing = this.db
      .prepare('SELECT token FROM agent_tokens WHERE user_id = ?')
      .get(userId) as { token: string } | undefined;

    if (existing?.token) return existing.token;

    const token = `ah_${crypto.randomBytes(20).toString('hex')}`;
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare('INSERT INTO agent_tokens (user_id, token, created_at) VALUES (?, ?, ?)')
      .run(userId, token, nowSec);
    return token;
  }

  rotateAgentToken(userId: string): string {
    const token = `ah_${crypto.randomBytes(20).toString('hex')}`;
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO agent_tokens (user_id, token, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at
      `
      )
      .run(userId, token, nowSec);
    return token;
  }

  resolveUserByAgentToken(token: string): string | null {
    if (!token) return null;
    const row = this.db
      .prepare('SELECT user_id FROM agent_tokens WHERE token = ?')
      .get(token) as { user_id: string } | undefined;
    return row?.user_id ?? null;
  }

  insertLiveQuote(
    server: AlbionServerId,
    buyPrice: number,
    sellPrice: number,
    source = 'agent',
    capturedAt?: number
  ): GoldLiveQuoteRecord {
    const ts = capturedAt && capturedAt > 0 ? Math.floor(capturedAt) : Math.floor(Date.now() / 1000);
    const buy = Math.round(buyPrice);
    const sell = Math.round(sellPrice);
    const mid = Math.round((buy + sell) / 2);

    const res = this.db
      .prepare(
        `
        INSERT INTO gold_live_quotes (server, buy_price, sell_price, mid_price, source, captured_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      )
      .run(server, buy, sell, mid, source, ts);

    return {
      id: Number(res.lastInsertRowid),
      server,
      buyPrice: buy,
      sellPrice: sell,
      midPrice: mid,
      source,
      capturedAt: ts,
    };
  }

  getLatestLiveQuote(server: AlbionServerId, maxAgeSec = 2 * 3600): GoldLiveQuoteRecord | null {
    const minTs = Math.floor(Date.now() / 1000) - maxAgeSec;
    const row = this.db
      .prepare(
        `
        SELECT id, server, buy_price, sell_price, mid_price, source, captured_at
        FROM gold_live_quotes
        WHERE server = ? AND captured_at >= ?
        ORDER BY captured_at DESC, id DESC
        LIMIT 1
      `
      )
      .get(server, minTs) as
      | {
          id: number;
          server: AlbionServerId;
          buy_price: number;
          sell_price: number;
          mid_price: number;
          source: string;
          captured_at: number;
        }
      | undefined;

    if (!row) return null;
    return {
      id: Number(row.id),
      server: row.server,
      buyPrice: Number(row.buy_price),
      sellPrice: Number(row.sell_price),
      midPrice: Number(row.mid_price),
      source: row.source,
      capturedAt: Number(row.captured_at),
    };
  }

  upsertWallet(input: {
    userId: string;
    server: AlbionServerId;
    characterName?: string | null;
    goldBalance?: number;
    silverBalance?: number;
    updatedAt?: number;
  }): UserWalletRecord {
    const existing = this.getWallet(input.userId, input.server);
    const nowSec =
      input.updatedAt && input.updatedAt > 0
        ? Math.floor(input.updatedAt)
        : Math.floor(Date.now() / 1000);

    const characterName =
      input.characterName !== undefined
        ? input.characterName?.trim() || null
        : existing?.characterName ?? null;
    const goldBalance =
      typeof input.goldBalance === 'number' && Number.isFinite(input.goldBalance)
        ? Math.max(0, Math.round(input.goldBalance))
        : existing?.goldBalance ?? 0;
    const silverBalance =
      typeof input.silverBalance === 'number' && Number.isFinite(input.silverBalance)
        ? Math.max(0, Math.round(input.silverBalance))
        : existing?.silverBalance ?? 0;

    this.db
      .prepare(
        `
        INSERT INTO user_wallets (user_id, server, character_name, gold_balance, silver_balance, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, server) DO UPDATE SET
          character_name = excluded.character_name,
          gold_balance = excluded.gold_balance,
          silver_balance = excluded.silver_balance,
          updated_at = excluded.updated_at
      `
      )
      .run(input.userId, input.server, characterName, goldBalance, silverBalance, nowSec);

    return {
      userId: input.userId,
      server: input.server,
      characterName,
      goldBalance,
      silverBalance,
      updatedAt: nowSec,
    };
  }

  getWallet(userId: string, server: AlbionServerId): UserWalletRecord | null {
    const row = this.db
      .prepare(
        `
        SELECT user_id, server, character_name, gold_balance, silver_balance, updated_at
        FROM user_wallets
        WHERE user_id = ? AND server = ?
      `
      )
      .get(userId, server) as
      | {
          user_id: string;
          server: AlbionServerId;
          character_name: string | null;
          gold_balance: number;
          silver_balance: number;
          updated_at: number;
        }
      | undefined;

    if (!row) return null;
    return {
      userId: row.user_id,
      server: row.server,
      characterName: row.character_name,
      goldBalance: Number(row.gold_balance),
      silverBalance: Number(row.silver_balance),
      updatedAt: Number(row.updated_at),
    };
  }

  close(): void {
    this.db.close();
  }
}

export const db = new AlbionDatabase();
