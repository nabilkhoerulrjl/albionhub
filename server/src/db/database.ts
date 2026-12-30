import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_ISLAND_CITY,
  isValidIslandCity,
  type IslandCityId,
} from '../config/farmingCatalog.js';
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

export type PocketRole = 'working_capital' | 'business_cash' | 'profit_vault' | 'custom';

export type PocketTxType =
  | 'allocate'
  | 'withdraw'
  | 'transfer_in'
  | 'transfer_out'
  | 'expense'
  | 'income'
  | 'crop_plant'
  | 'crop_refund'
  | 'principal_return'
  | 'profit_split';

export interface VirtualPocketRecord {
  id: string;
  userId: string;
  server: AlbionServerId;
  name: string;
  slugRole: PocketRole;
  icon: string;
  color: string;
  balance: number;
  targetAmount: number | null;
  sortOrder: number;
  isSystem: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PocketTransactionRecord {
  id: string;
  userId: string;
  server: AlbionServerId;
  pocketId: string;
  pocketName: string;
  cycleId: string | null;
  txType: PocketTxType;
  amount: number;
  balanceAfter: number;
  note: string | null;
  createdAt: number;
}

export interface WalletDeltaSessionRecord {
  userId: string;
  server: AlbionServerId;
  startSilver: number;
  startedAt: number;
}

export interface ProfitSplitRule {
  pocketId: string;
  percent: number;
}

export interface FarmingSettingsRecord {
  userId: string;
  server: AlbionServerId;
  islandCity: IslandCityId;
  maxPlots: number;
  isPremium: boolean;
  capitalPocketId: string | null;
  profitSplits: ProfitSplitRule[];
  discordHarvestPing: boolean;
  updatedAt: number;
}

export type FarmingCycleStatus = 'PLANTED' | 'HARVESTED' | 'SETTLED';

export interface FarmingCycleRecord {
  id: string;
  userId: string;
  server: AlbionServerId;
  city: IslandCityId;
  cropId: string;
  plotCount: number;
  seedsPlanted: number;
  seedsBought: number;
  useFocus: boolean;
  isPremium: boolean;
  capitalPocketId: string | null;
  seedCostSilver: number;
  extraCostSilver: number;
  status: FarmingCycleStatus;
  plantedAt: number;
  harvestReadyAt: number;
  harvestNotifySent: boolean;
  harvestQty: number;
  seedReturned: number;
  soldQty: number;
  soldRevenueSilver: number;
  keptQty: number;
  keptEstValueSilver: number;
  principalReturnedSilver: number;
  netCashProfitSilver: number;
  note: string | null;
  settledAt: number | null;
}

export interface AodpCachedPriceEntry {
  sellPriceMin: number;
  buyPriceMax: number;
  updatedAt: string | null;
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

      CREATE TABLE IF NOT EXISTS virtual_pockets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        name TEXT NOT NULL,
        slug_role TEXT NOT NULL DEFAULT 'custom',
        icon TEXT NOT NULL DEFAULT 'bi-wallet2',
        color TEXT NOT NULL DEFAULT '#2563eb',
        balance INTEGER NOT NULL DEFAULT 0,
        target_amount INTEGER,
        sort_order INTEGER NOT NULL DEFAULT 10,
        is_system INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_virtual_pockets_user_server
        ON virtual_pockets (user_id, server, sort_order ASC, created_at ASC);

      CREATE TABLE IF NOT EXISTS pocket_transactions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        pocket_id TEXT NOT NULL REFERENCES virtual_pockets(id) ON DELETE CASCADE,
        cycle_id TEXT,
        tx_type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pocket_tx_user_server
        ON pocket_transactions (user_id, server, created_at DESC);

      CREATE TABLE IF NOT EXISTS wallet_delta_sessions (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        start_silver INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, server)
      );

      CREATE TABLE IF NOT EXISTS farming_settings (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        island_city TEXT NOT NULL DEFAULT 'Bridgewatch',
        max_plots INTEGER NOT NULL DEFAULT 16,
        is_premium INTEGER NOT NULL DEFAULT 1,
        capital_pocket_id TEXT,
        profit_split_json TEXT NOT NULL DEFAULT '[]',
        discord_harvest_ping INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, server)
      );

      CREATE TABLE IF NOT EXISTS farming_cycles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT 'Bridgewatch',
        crop_id TEXT NOT NULL,
        plot_count INTEGER NOT NULL,
        seeds_planted INTEGER NOT NULL,
        seeds_bought INTEGER NOT NULL DEFAULT 0,
        use_focus INTEGER NOT NULL DEFAULT 0,
        is_premium INTEGER NOT NULL DEFAULT 1,
        capital_pocket_id TEXT,
        seed_cost_silver INTEGER NOT NULL DEFAULT 0,
        extra_cost_silver INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PLANTED' CHECK (status IN ('PLANTED', 'HARVESTED', 'SETTLED')),
        planted_at INTEGER NOT NULL,
        harvest_ready_at INTEGER NOT NULL,
        harvest_notify_sent INTEGER NOT NULL DEFAULT 0,
        harvest_qty INTEGER NOT NULL DEFAULT 0,
        seed_returned INTEGER NOT NULL DEFAULT 0,
        sold_qty INTEGER NOT NULL DEFAULT 0,
        sold_revenue_silver INTEGER NOT NULL DEFAULT 0,
        kept_qty INTEGER NOT NULL DEFAULT 0,
        kept_est_value_silver INTEGER NOT NULL DEFAULT 0,
        principal_returned_silver INTEGER NOT NULL DEFAULT 0,
        net_cash_profit_silver INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        settled_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_farming_cycles_user_server
        ON farming_cycles (user_id, server, planted_at DESC);

      CREATE INDEX IF NOT EXISTS idx_farming_cycles_due_notify
        ON farming_cycles (status, harvest_notify_sent, harvest_ready_at);

      CREATE TABLE IF NOT EXISTS aodp_item_price_cache (
        server TEXT NOT NULL,
        city TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY (server, city)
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

  // ---------------------------------------------------------------------------
  // Virtual Pockets (Dynamic Multi-Pocket System) & Auto-Delta Sessions
  // ---------------------------------------------------------------------------
  private mapPocketRow(row: Record<string, unknown>): VirtualPocketRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      server: row.server as AlbionServerId,
      name: String(row.name),
      slugRole: (row.slug_role as PocketRole) || 'custom',
      icon: String(row.icon || 'bi-wallet2'),
      color: String(row.color || '#2563eb'),
      balance: Number(row.balance),
      targetAmount:
        row.target_amount !== null && row.target_amount !== undefined
          ? Number(row.target_amount)
          : null,
      sortOrder: Number(row.sort_order),
      isSystem: Number(row.is_system) === 1,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  ensureDefaultPockets(userId: string, server: AlbionServerId): VirtualPocketRecord[] {
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM virtual_pockets WHERE user_id = ? AND server = ?')
      .get(userId, server) as { cnt: number };

    if (Number(countRow.cnt) === 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const defaults: Array<{
        name: string;
        role: PocketRole;
        icon: string;
        color: string;
        order: number;
      }> = [
        {
          name: 'Modal Berputar',
          role: 'working_capital',
          icon: 'bi-arrow-repeat',
          color: '#2563eb',
          order: 1,
        },
        {
          name: 'Kas Perusahaan',
          role: 'business_cash',
          icon: 'bi-safe2',
          color: '#0891b2',
          order: 2,
        },
        {
          name: 'Tabungan Keuntungan',
          role: 'profit_vault',
          icon: 'bi-piggy-bank',
          color: '#16a34a',
          order: 3,
        },
      ];

      const stmt = this.db.prepare(`
        INSERT INTO virtual_pockets (id, user_id, server, name, slug_role, icon, color, balance, target_amount, sort_order, is_system, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 1, ?, ?)
      `);
      for (const d of defaults) {
        stmt.run(
          crypto.randomUUID(),
          userId,
          server,
          d.name,
          d.role,
          d.icon,
          d.color,
          d.order,
          nowSec,
          nowSec
        );
      }
    }

    return this.listPockets(userId, server);
  }

  listPockets(userId: string, server: AlbionServerId): VirtualPocketRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM virtual_pockets
        WHERE user_id = ? AND server = ?
        ORDER BY sort_order ASC, created_at ASC
      `
      )
      .all(userId, server) as Record<string, unknown>[];
    return rows.map((r) => this.mapPocketRow(r));
  }

  getPocketById(userId: string, pocketId: string): VirtualPocketRecord | null {
    const row = this.db
      .prepare('SELECT * FROM virtual_pockets WHERE id = ? AND user_id = ?')
      .get(pocketId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapPocketRow(row) : null;
  }

  createPocket(input: {
    userId: string;
    server: AlbionServerId;
    name: string;
    icon?: string;
    color?: string;
    initialBalance?: number;
    targetAmount?: number | null;
  }): VirtualPocketRecord {
    this.ensureDefaultPockets(input.userId, input.server);
    const id = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const initial = Math.max(0, Math.round(input.initialBalance ?? 0));
    const target =
      input.targetAmount && input.targetAmount > 0 ? Math.round(input.targetAmount) : null;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `
          INSERT INTO virtual_pockets (id, user_id, server, name, slug_role, icon, color, balance, target_amount, sort_order, is_system, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'custom', ?, ?, ?, ?, 10, 0, ?, ?)
        `
        )
        .run(
          id,
          input.userId,
          input.server,
          input.name.trim().slice(0, 60),
          (input.icon || 'bi-wallet2').slice(0, 40),
          (input.color || '#8b5cf6').slice(0, 20),
          initial,
          target,
          nowSec,
          nowSec
        );

      if (initial > 0) {
        this.db
          .prepare(
            `
            INSERT INTO pocket_transactions (id, user_id, server, pocket_id, cycle_id, tx_type, amount, balance_after, note, created_at)
            VALUES (?, ?, ?, ?, NULL, 'allocate', ?, ?, 'Initial pocket allocation', ?)
          `
          )
          .run(crypto.randomUUID(), input.userId, input.server, id, initial, initial, nowSec);
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return this.getPocketById(input.userId, id)!;
  }

  updatePocket(
    userId: string,
    pocketId: string,
    input: {
      name: string;
      icon?: string;
      color?: string;
      targetAmount?: number | null;
    }
  ): VirtualPocketRecord | null {
    const existing = this.getPocketById(userId, pocketId);
    if (!existing) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const target =
      input.targetAmount === undefined
        ? existing.targetAmount
        : input.targetAmount && input.targetAmount > 0
          ? Math.round(input.targetAmount)
          : null;

    this.db
      .prepare(
        `
        UPDATE virtual_pockets
        SET name = ?, icon = ?, color = ?, target_amount = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `
      )
      .run(
        input.name.trim().slice(0, 60),
        (input.icon || existing.icon).slice(0, 40),
        (input.color || existing.color).slice(0, 20),
        target,
        nowSec,
        pocketId,
        userId
      );

    return this.getPocketById(userId, pocketId);
  }

  deletePocket(userId: string, pocketId: string): boolean {
    const existing = this.getPocketById(userId, pocketId);
    if (!existing || existing.isSystem) return false;
    const res = this.db
      .prepare('DELETE FROM virtual_pockets WHERE id = ? AND user_id = ? AND is_system = 0')
      .run(pocketId, userId);
    return Number(res.changes) > 0;
  }

  private adjustPocketBalanceInTx(params: {
    userId: string;
    server: AlbionServerId;
    pocketId: string;
    delta: number;
    txType: PocketTxType;
    cycleId?: string | null;
    note?: string | null;
    nowSec: number;
  }): VirtualPocketRecord {
    const pocket = this.getPocketById(params.userId, params.pocketId);
    if (!pocket || pocket.server !== params.server) {
      throw new Error('Selected Virtual Pocket not found.');
    }
    const nextBalance = pocket.balance + Math.round(params.delta);
    if (nextBalance < 0) {
      throw new Error(
        `Insufficient balance in pocket "${pocket.name}" (available: ${pocket.balance.toLocaleString('en-US')} Silver).`
      );
    }

    this.db
      .prepare('UPDATE virtual_pockets SET balance = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(nextBalance, params.nowSec, pocket.id, params.userId);

    this.db
      .prepare(
        `
        INSERT INTO pocket_transactions (id, user_id, server, pocket_id, cycle_id, tx_type, amount, balance_after, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        crypto.randomUUID(),
        params.userId,
        params.server,
        pocket.id,
        params.cycleId ?? null,
        params.txType,
        Math.round(params.delta),
        nextBalance,
        params.note?.trim() || null,
        params.nowSec
      );

    return this.getPocketById(params.userId, pocket.id)!;
  }

  transactPocket(input: {
    userId: string;
    server: AlbionServerId;
    pocketId: string;
    txType: 'allocate' | 'withdraw' | 'expense' | 'income';
    amount: number;
    note?: string | null;
  }): VirtualPocketRecord {
    const amt = Math.round(input.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Transaction amount must be a positive number.');
    }
    const signedDelta =
      input.txType === 'allocate' || input.txType === 'income' ? amt : -amt;
    const nowSec = Math.floor(Date.now() / 1000);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const updated = this.adjustPocketBalanceInTx({
        userId: input.userId,
        server: input.server,
        pocketId: input.pocketId,
        delta: signedDelta,
        txType: input.txType,
        note: input.note,
        nowSec,
      });
      this.db.exec('COMMIT;');
      return updated;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  transferBetweenPockets(input: {
    userId: string;
    server: AlbionServerId;
    fromPocketId: string;
    toPocketId: string;
    amount: number;
    note?: string | null;
  }): { from: VirtualPocketRecord; to: VirtualPocketRecord } {
    if (input.fromPocketId === input.toPocketId) {
      throw new Error('Source and destination pockets must be different.');
    }
    const amt = Math.round(input.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Transfer amount must be a positive number.');
    }

    const fromPocket = this.getPocketById(input.userId, input.fromPocketId);
    const toPocket = this.getPocketById(input.userId, input.toPocketId);
    if (!fromPocket || !toPocket) {
      throw new Error('Pocket not found.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const cleanNote = input.note?.trim() || null;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const updatedFrom = this.adjustPocketBalanceInTx({
        userId: input.userId,
        server: input.server,
        pocketId: fromPocket.id,
        delta: -amt,
        txType: 'transfer_out',
        note: cleanNote ? `To ${toPocket.name}: ${cleanNote}` : `Transfer to ${toPocket.name}`,
        nowSec,
      });
      const updatedTo = this.adjustPocketBalanceInTx({
        userId: input.userId,
        server: input.server,
        pocketId: toPocket.id,
        delta: amt,
        txType: 'transfer_in',
        note: cleanNote ? `From ${fromPocket.name}: ${cleanNote}` : `Transfer from ${fromPocket.name}`,
        nowSec,
      });
      this.db.exec('COMMIT;');
      return { from: updatedFrom, to: updatedTo };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  listPocketTransactions(
    userId: string,
    server: AlbionServerId,
    limit = 60,
    pocketId?: string
  ): PocketTransactionRecord[] {
    const rows = (
      pocketId
        ? this.db
            .prepare(
              `
              SELECT t.*, p.name AS pocket_name
              FROM pocket_transactions t
              JOIN virtual_pockets p ON p.id = t.pocket_id
              WHERE t.user_id = ? AND t.server = ? AND t.pocket_id = ?
              ORDER BY t.created_at DESC, t.rowid DESC
              LIMIT ?
            `
            )
            .all(userId, server, pocketId, limit)
        : this.db
            .prepare(
              `
              SELECT t.*, p.name AS pocket_name
              FROM pocket_transactions t
              JOIN virtual_pockets p ON p.id = t.pocket_id
              WHERE t.user_id = ? AND t.server = ?
              ORDER BY t.created_at DESC, t.rowid DESC
              LIMIT ?
            `
            )
            .all(userId, server, limit)
    ) as Record<string, unknown>[];

    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      server: r.server as AlbionServerId,
      pocketId: String(r.pocket_id),
      pocketName: String(r.pocket_name),
      cycleId: r.cycle_id ? String(r.cycle_id) : null,
      txType: r.tx_type as PocketTxType,
      amount: Number(r.amount),
      balanceAfter: Number(r.balance_after),
      note: r.note ? String(r.note) : null,
      createdAt: Number(r.created_at),
    }));
  }

  startDeltaSession(
    userId: string,
    server: AlbionServerId,
    startSilver: number
  ): WalletDeltaSessionRecord {
    const nowSec = Math.floor(Date.now() / 1000);
    const cleanSilver = Math.max(0, Math.round(startSilver));
    this.db
      .prepare(
        `
        INSERT INTO wallet_delta_sessions (user_id, server, start_silver, started_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, server) DO UPDATE SET
          start_silver = excluded.start_silver,
          started_at = excluded.started_at
      `
      )
      .run(userId, server, cleanSilver, nowSec);

    return { userId, server, startSilver: cleanSilver, startedAt: nowSec };
  }

  getDeltaSession(userId: string, server: AlbionServerId): WalletDeltaSessionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM wallet_delta_sessions WHERE user_id = ? AND server = ?')
      .get(userId, server) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      userId: String(row.user_id),
      server: row.server as AlbionServerId,
      startSilver: Number(row.start_silver),
      startedAt: Number(row.started_at),
    };
  }

  clearDeltaSession(userId: string, server: AlbionServerId): void {
    this.db
      .prepare('DELETE FROM wallet_delta_sessions WHERE user_id = ? AND server = ?')
      .run(userId, server);
  }

  // ---------------------------------------------------------------------------
  // Island Farming Settings, Cycles, Profit Splitter & AODP Price Cache
  // ---------------------------------------------------------------------------
  getFarmingSettings(userId: string, server: AlbionServerId): FarmingSettingsRecord {
    const pockets = this.ensureDefaultPockets(userId, server);
    const workingPocket = pockets.find((p) => p.slugRole === 'working_capital') ?? pockets[0] ?? null;
    const profitPocket = pockets.find((p) => p.slugRole === 'profit_vault') ?? null;
    const cashPocket = pockets.find((p) => p.slugRole === 'business_cash') ?? null;

    const row = this.db
      .prepare('SELECT * FROM farming_settings WHERE user_id = ? AND server = ?')
      .get(userId, server) as Record<string, unknown> | undefined;

    if (!row) {
      const defaultSplits: ProfitSplitRule[] = [];
      if (profitPocket && cashPocket) {
        defaultSplits.push({ pocketId: profitPocket.id, percent: 80 });
        defaultSplits.push({ pocketId: cashPocket.id, percent: 20 });
      } else if (profitPocket) {
        defaultSplits.push({ pocketId: profitPocket.id, percent: 100 });
      }

      const nowSec = Math.floor(Date.now() / 1000);
      this.db
        .prepare(
          `
          INSERT INTO farming_settings (user_id, server, island_city, max_plots, is_premium, capital_pocket_id, profit_split_json, discord_harvest_ping, updated_at)
          VALUES (?, ?, ?, 16, 1, ?, ?, 1, ?)
        `
        )
        .run(
          userId,
          server,
          DEFAULT_ISLAND_CITY,
          workingPocket?.id ?? null,
          JSON.stringify(defaultSplits),
          nowSec
        );

      return {
        userId,
        server,
        islandCity: DEFAULT_ISLAND_CITY,
        maxPlots: 16,
        isPremium: true,
        capitalPocketId: workingPocket?.id ?? null,
        profitSplits: defaultSplits,
        discordHarvestPing: true,
        updatedAt: nowSec,
      };
    }

    let parsedSplits: ProfitSplitRule[] = [];
    try {
      const arr = JSON.parse(String(row.profit_split_json || '[]')) as ProfitSplitRule[];
      if (Array.isArray(arr)) {
        const validPocketIds = new Set(pockets.map((p) => p.id));
        parsedSplits = arr.filter(
          (s) =>
            s &&
            typeof s.pocketId === 'string' &&
            validPocketIds.has(s.pocketId) &&
            typeof s.percent === 'number' &&
            s.percent > 0
        );
      }
    } catch {
      parsedSplits = [];
    }

    const capId =
      row.capital_pocket_id && pockets.some((p) => p.id === String(row.capital_pocket_id))
        ? String(row.capital_pocket_id)
        : (workingPocket?.id ?? null);

    return {
      userId,
      server,
      islandCity: isValidIslandCity(row.island_city) ? row.island_city : DEFAULT_ISLAND_CITY,
      maxPlots: Math.max(1, Number(row.max_plots) || 16),
      isPremium: Number(row.is_premium) === 1,
      capitalPocketId: capId,
      profitSplits: parsedSplits,
      discordHarvestPing: Number(row.discord_harvest_ping) === 1,
      updatedAt: Number(row.updated_at),
    };
  }

  saveFarmingSettings(
    userId: string,
    server: AlbionServerId,
    input: {
      islandCity: IslandCityId;
      maxPlots: number;
      isPremium: boolean;
      capitalPocketId: string | null;
      profitSplits: ProfitSplitRule[];
      discordHarvestPing: boolean;
    }
  ): FarmingSettingsRecord {
    const pockets = this.ensureDefaultPockets(userId, server);
    const validIds = new Set(pockets.map((p) => p.id));
    const capId =
      input.capitalPocketId && validIds.has(input.capitalPocketId)
        ? input.capitalPocketId
        : null;

    const cleanSplits = (input.profitSplits || [])
      .filter((s) => s && validIds.has(s.pocketId) && Number(s.percent) > 0)
      .map((s) => ({
        pocketId: s.pocketId,
        percent: Math.min(100, Math.round(Number(s.percent))),
      }));

    const totalPct = cleanSplits.reduce((acc, s) => acc + s.percent, 0);
    if (totalPct > 100) {
      throw new Error('Total Profit Splitter percentage cannot exceed 100%.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO farming_settings (user_id, server, island_city, max_plots, is_premium, capital_pocket_id, profit_split_json, discord_harvest_ping, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, server) DO UPDATE SET
          island_city = excluded.island_city,
          max_plots = excluded.max_plots,
          is_premium = excluded.is_premium,
          capital_pocket_id = excluded.capital_pocket_id,
          profit_split_json = excluded.profit_split_json,
          discord_harvest_ping = excluded.discord_harvest_ping,
          updated_at = excluded.updated_at
      `
      )
      .run(
        userId,
        server,
        input.islandCity,
        Math.max(1, Math.min(200, Math.round(input.maxPlots))),
        input.isPremium ? 1 : 0,
        capId,
        JSON.stringify(cleanSplits),
        input.discordHarvestPing ? 1 : 0,
        nowSec
      );

    return this.getFarmingSettings(userId, server);
  }

  private mapCycleRow(row: Record<string, unknown>): FarmingCycleRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      server: row.server as AlbionServerId,
      city: isValidIslandCity(row.city) ? row.city : DEFAULT_ISLAND_CITY,
      cropId: String(row.crop_id),
      plotCount: Number(row.plot_count),
      seedsPlanted: Number(row.seeds_planted),
      seedsBought: Number(row.seeds_bought),
      useFocus: Number(row.use_focus) === 1,
      isPremium: Number(row.is_premium) === 1,
      capitalPocketId: row.capital_pocket_id ? String(row.capital_pocket_id) : null,
      seedCostSilver: Number(row.seed_cost_silver),
      extraCostSilver: Number(row.extra_cost_silver),
      status: row.status as FarmingCycleStatus,
      plantedAt: Number(row.planted_at),
      harvestReadyAt: Number(row.harvest_ready_at),
      harvestNotifySent: Number(row.harvest_notify_sent) === 1,
      harvestQty: Number(row.harvest_qty),
      seedReturned: Number(row.seed_returned),
      soldQty: Number(row.sold_qty),
      soldRevenueSilver: Number(row.sold_revenue_silver),
      keptQty: Number(row.kept_qty),
      keptEstValueSilver: Number(row.kept_est_value_silver),
      principalReturnedSilver: Number(row.principal_returned_silver),
      netCashProfitSilver: Number(row.net_cash_profit_silver),
      note: row.note ? String(row.note) : null,
      settledAt:
        row.settled_at !== null && row.settled_at !== undefined ? Number(row.settled_at) : null,
    };
  }

  listFarmingCycles(userId: string, server: AlbionServerId, limit = 60): FarmingCycleRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM farming_cycles
        WHERE user_id = ? AND server = ?
        ORDER BY
          CASE WHEN status != 'SETTLED' THEN 0 ELSE 1 END ASC,
          planted_at DESC
        LIMIT ?
      `
      )
      .all(userId, server, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapCycleRow(r));
  }

  getFarmingEscrowAndStockStats(
    userId: string,
    server: AlbionServerId
  ): {
    activeCropEscrowSilver: number;
    keptStockValueSilver: number;
    totalCashProfitSilver: number;
    activePlotsCount: number;
  } {
    const escrowRow = this.db
      .prepare(
        `
        SELECT
          COALESCE(SUM(seed_cost_silver + extra_cost_silver), 0) AS escrow,
          COALESCE(SUM(plot_count), 0) AS plots
        FROM farming_cycles
        WHERE user_id = ? AND server = ? AND status != 'SETTLED'
      `
      )
      .get(userId, server) as { escrow: number; plots: number };

    const settledRow = this.db
      .prepare(
        `
        SELECT
          COALESCE(SUM(kept_est_value_silver), 0) AS kept_val,
          COALESCE(SUM(net_cash_profit_silver), 0) AS cash_profit
        FROM farming_cycles
        WHERE user_id = ? AND server = ? AND status = 'SETTLED'
      `
      )
      .get(userId, server) as { kept_val: number; cash_profit: number };

    return {
      activeCropEscrowSilver: Number(escrowRow.escrow || 0),
      activePlotsCount: Number(escrowRow.plots || 0),
      keptStockValueSilver: Number(settledRow.kept_val || 0),
      totalCashProfitSilver: Number(settledRow.cash_profit || 0),
    };
  }

  createFarmingCycle(input: {
    userId: string;
    server: AlbionServerId;
    city: IslandCityId;
    cropId: string;
    cropName: string;
    plotCount: number;
    seedsBought: number;
    seedCostSilver: number;
    extraCostSilver?: number;
    useFocus: boolean;
    isPremium: boolean;
    deductFromPocketId?: string | null;
    plantedAt?: number;
    note?: string | null;
  }): FarmingCycleRecord {
    const id = crypto.randomUUID();
    const nowSec =
      input.plantedAt && input.plantedAt > 0
        ? Math.floor(input.plantedAt)
        : Math.floor(Date.now() / 1000);
    const plots = Math.max(1, Math.round(input.plotCount));
    const seedsPlanted = plots * 9;
    const seedsBought = Math.max(0, Math.round(input.seedsBought));
    const seedCost = Math.max(0, Math.round(input.seedCostSilver));
    const extraCost = Math.max(0, Math.round(input.extraCostSilver ?? 0));
    const totalOutlay = seedCost + extraCost;
    const growHours = input.isPremium ? 22 : 44;
    const harvestReadyAt = nowSec + growHours * 3600;
    const pocketId = input.deductFromPocketId || null;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `
          INSERT INTO farming_cycles (
            id, user_id, server, city, crop_id, plot_count, seeds_planted, seeds_bought,
            use_focus, is_premium, capital_pocket_id, seed_cost_silver, extra_cost_silver,
            status, planted_at, harvest_ready_at, harvest_notify_sent, note
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLANTED', ?, ?, 0, ?)
        `
        )
        .run(
          id,
          input.userId,
          input.server,
          input.city,
          input.cropId,
          plots,
          seedsPlanted,
          seedsBought,
          input.useFocus ? 1 : 0,
          input.isPremium ? 1 : 0,
          pocketId,
          seedCost,
          extraCost,
          nowSec,
          harvestReadyAt,
          input.note?.trim() || null
        );

      if (pocketId && totalOutlay > 0) {
        this.adjustPocketBalanceInTx({
          userId: input.userId,
          server: input.server,
          pocketId,
          delta: -totalOutlay,
          txType: 'crop_plant',
          cycleId: id,
          note: `Planted ${plots} plot(s) ${input.cropName} (${input.city})`,
          nowSec,
        });
      }

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    const row = this.db
      .prepare('SELECT * FROM farming_cycles WHERE id = ?')
      .get(id) as Record<string, unknown>;
    return this.mapCycleRow(row);
  }

  settleFarmingCycle(input: {
    userId: string;
    id: string;
    cropName: string;
    harvestQty: number;
    seedReturned: number;
    soldQty: number;
    soldRevenueSilver: number;
    keptQty: number;
    keptEstValueSilver: number;
    applyPocketSettlement: boolean;
    profitSplits?: ProfitSplitRule[];
    note?: string | null;
  }): FarmingCycleRecord {
    const row = this.db
      .prepare('SELECT * FROM farming_cycles WHERE id = ? AND user_id = ?')
      .get(input.id, input.userId) as Record<string, unknown> | undefined;
    if (!row) {
      throw new Error('Farming cycle not found.');
    }
    const existing = this.mapCycleRow(row);
    if (existing.status === 'SETTLED') {
      throw new Error('This farming cycle is already settled.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const harvestQty = Math.max(0, Math.round(input.harvestQty));
    const seedReturned = Math.max(0, Math.round(input.seedReturned));
    const soldQty = Math.max(0, Math.round(input.soldQty));
    const soldRevenue = Math.max(0, Math.round(input.soldRevenueSilver));
    const keptQty = Math.max(0, Math.round(input.keptQty));
    const keptVal = Math.max(0, Math.round(input.keptEstValueSilver));

    const totalInvested = existing.seedCostSilver + existing.extraCostSilver;
    // Net cash profit = cash received from raw sales minus cash invested in seeds/fees
    const netCashProfit = soldRevenue - totalInvested;
    // Principal that can be returned in cash to the capital pocket (bounded by actual cash received)
    let principalReturned = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      if (input.applyPocketSettlement) {
        // 1. Auto-Return Principal to the capital pocket (if linked and pocket still exists)
        if (existing.capitalPocketId && totalInvested > 0 && soldRevenue > 0) {
          const capPocket = this.getPocketById(input.userId, existing.capitalPocketId);
          if (capPocket) {
            principalReturned = Math.min(soldRevenue, totalInvested);
            if (principalReturned > 0) {
              this.adjustPocketBalanceInTx({
                userId: input.userId,
                server: existing.server,
                pocketId: capPocket.id,
                delta: principalReturned,
                txType: 'principal_return',
                cycleId: existing.id,
                note: `Principal returned from ${existing.plotCount}p ${input.cropName}`,
                nowSec,
              });
            }
          }
        }

        // 2. Profit Splitter for positive Net Cash Profit
        if (netCashProfit > 0) {
          const splits = (
            input.profitSplits ??
            this.getFarmingSettings(input.userId, existing.server).profitSplits
          ).filter((s) => s.percent > 0);

          const totalPct = splits.reduce((acc, s) => acc + s.percent, 0);
          if (splits.length > 0 && totalPct <= 100) {
            const targetTotalSplit = Math.round((netCashProfit * totalPct) / 100);
            let distributed = 0;
            const validTargets: Array<{ pocket: VirtualPocketRecord; pct: number }> = [];
            for (const sp of splits) {
              const p = this.getPocketById(input.userId, sp.pocketId);
              if (p && p.server === existing.server) {
                validTargets.push({ pocket: p, pct: sp.percent });
              }
            }

            for (let idx = 0; idx < validTargets.length; idx++) {
              const item = validTargets[idx];
              const isLast = idx === validTargets.length - 1;
              const share = isLast
                ? Math.max(0, targetTotalSplit - distributed)
                : Math.floor((netCashProfit * item.pct) / 100);
              distributed += share;
              if (share > 0) {
                this.adjustPocketBalanceInTx({
                  userId: input.userId,
                  server: existing.server,
                  pocketId: item.pocket.id,
                  delta: share,
                  txType: 'profit_split',
                  cycleId: existing.id,
                  note: `Profit split (${item.pct}%) — ${existing.plotCount}p ${input.cropName}`,
                  nowSec,
                });
              }
            }
          }
        }
      }

      this.db
        .prepare(
          `
          UPDATE farming_cycles
          SET
            status = 'SETTLED',
            harvest_qty = ?,
            seed_returned = ?,
            sold_qty = ?,
            sold_revenue_silver = ?,
            kept_qty = ?,
            kept_est_value_silver = ?,
            principal_returned_silver = ?,
            net_cash_profit_silver = ?,
            note = COALESCE(?, note),
            settled_at = ?
          WHERE id = ? AND user_id = ?
        `
        )
        .run(
          harvestQty,
          seedReturned,
          soldQty,
          soldRevenue,
          keptQty,
          keptVal,
          principalReturned,
          netCashProfit,
          input.note?.trim() || null,
          nowSec,
          existing.id,
          input.userId
        );

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    const updated = this.db
      .prepare('SELECT * FROM farming_cycles WHERE id = ?')
      .get(existing.id) as Record<string, unknown>;
    return this.mapCycleRow(updated);
  }

  deleteFarmingCycle(userId: string, id: string, refundPocket = true): boolean {
    const row = this.db
      .prepare('SELECT * FROM farming_cycles WHERE id = ? AND user_id = ?')
      .get(id, userId) as Record<string, unknown> | undefined;
    if (!row) return false;
    const cycle = this.mapCycleRow(row);
    const totalInvested = cycle.seedCostSilver + cycle.extraCostSilver;
    const nowSec = Math.floor(Date.now() / 1000);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      if (
        refundPocket &&
        cycle.status !== 'SETTLED' &&
        cycle.capitalPocketId &&
        totalInvested > 0
      ) {
        const capPocket = this.getPocketById(userId, cycle.capitalPocketId);
        if (capPocket) {
          this.adjustPocketBalanceInTx({
            userId,
            server: cycle.server,
            pocketId: capPocket.id,
            delta: totalInvested,
            txType: 'crop_refund',
            cycleId: cycle.id,
            note: `Refund canceled cycle (${cycle.plotCount}p ${cycle.cropId})`,
            nowSec,
          });
        }
      }

      this.db
        .prepare('DELETE FROM farming_cycles WHERE id = ? AND user_id = ?')
        .run(id, userId);
      this.db.exec('COMMIT;');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  listDueHarvestNotifyCycles(nowSec: number): FarmingCycleRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT * FROM farming_cycles
        WHERE status = 'PLANTED' AND harvest_notify_sent = 0 AND harvest_ready_at <= ?
      `
      )
      .all(nowSec) as Record<string, unknown>[];
    return rows.map((r) => this.mapCycleRow(r));
  }

  markHarvestNotified(id: string): void {
    this.db
      .prepare('UPDATE farming_cycles SET harvest_notify_sent = 1 WHERE id = ?')
      .run(id);
  }

  getCachedCityPrices(
    server: AlbionServerId,
    city: IslandCityId
  ): { prices: Record<string, AodpCachedPriceEntry>; fetchedAt: number } | null {
    const row = this.db
      .prepare('SELECT payload_json, fetched_at FROM aodp_item_price_cache WHERE server = ? AND city = ?')
      .get(server, city) as { payload_json: string; fetched_at: number } | undefined;
    if (!row) return null;
    try {
      const prices = JSON.parse(row.payload_json) as Record<string, AodpCachedPriceEntry>;
      return { prices, fetchedAt: Number(row.fetched_at) };
    } catch {
      return null;
    }
  }

  setCachedCityPrices(
    server: AlbionServerId,
    city: IslandCityId,
    prices: Record<string, AodpCachedPriceEntry>
  ): number {
    const nowSec = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `
        INSERT INTO aodp_item_price_cache (server, city, payload_json, fetched_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(server, city) DO UPDATE SET
          payload_json = excluded.payload_json,
          fetched_at = excluded.fetched_at
      `
      )
      .run(server, city, JSON.stringify(prices), nowSec);
    return nowSec;
  }

  close(): void {
    this.db.close();
  }
}

export const db = new AlbionDatabase();
