import type {
  AgentConfigResponse,
  AlbionServerId,
  AlertDirection,
  AuthMeResponse,
  AuthUser,
  CandleIntervalId,
  GoldChartResponse,
  GoldLiveQuote,
  GoldTrade,
  NotificationSettings,
  PortfolioSummary,
  PriceAlert,
  ServerCalibration,
  SyncState,
  TimeframeId,
  TradeSide,
  TradesResponse,
  UserWallet,
} from '../types/gold';

// -----------------------------------------------------------------------------
// Authentication API
// -----------------------------------------------------------------------------
export async function fetchAuthMe(): Promise<AuthMeResponse> {
  const res = await fetch('/api/auth/me');
  if (!res.ok) return { user: null, googleEnabled: false };
  return (await res.json()) as AuthMeResponse;
}

export async function registerAccount(input: {
  email: string;
  displayName: string;
  password: string;
}): Promise<AuthUser> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { user?: AuthUser; error?: string };
  if (!res.ok || !data.user) {
    throw new Error(data.error ?? `Registration failed (HTTP ${res.status})`);
  }
  return data.user;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { user?: AuthUser; error?: string };
  if (!res.ok || !data.user) {
    throw new Error(data.error ?? `Sign in failed (HTTP ${res.status})`);
  }
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

export async function rotateAgentKey(): Promise<string> {
  const res = await fetch('/api/agent/rotate-key', { method: 'POST' });
  const data = (await res.json()) as { agentToken?: string; error?: string };
  if (!res.ok || !data.agentToken) {
    throw new Error(data.error ?? `Failed to rotate key (HTTP ${res.status})`);
  }
  return data.agentToken;
}

export async function fetchGoldChart(
  server: AlbionServerId,
  timeframe: TimeframeId,
  interval: CandleIntervalId,
  signal?: AbortSignal
): Promise<GoldChartResponse> {
  const params = new URLSearchParams({ server, timeframe, interval });
  const res = await fetch(`/api/gold/chart?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch gold chart (HTTP ${res.status})`);
  }
  return (await res.json()) as GoldChartResponse;
}

export async function triggerManualGoldSync(
  server: AlbionServerId
): Promise<{ ok: boolean; message?: string; retryAfterSec?: number; inserted?: number }> {
  const res = await fetch(`/api/gold/sync?server=${encodeURIComponent(server)}`, {
    method: 'POST',
  });
  return (await res.json()) as {
    ok: boolean;
    message?: string;
    retryAfterSec?: number;
    inserted?: number;
  };
}

export async function saveServerCalibration(input: {
  server: AlbionServerId;
  ingameBuy: number;
  ingameSell: number;
}): Promise<ServerCalibration> {
  const res = await fetch('/api/gold/calibration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { calibration?: ServerCalibration; error?: string };
  if (!res.ok || !data.calibration) {
    throw new Error(data.error ?? `Failed to save calibration (HTTP ${res.status})`);
  }
  return data.calibration;
}

export async function fetchAgentConfig(server: AlbionServerId): Promise<AgentConfigResponse> {
  const res = await fetch(`/api/agent/config?server=${encodeURIComponent(server)}`);
  if (!res.ok) throw new Error(`Failed to fetch watcher config (HTTP ${res.status})`);
  return (await res.json()) as AgentConfigResponse;
}

export async function submitQuickInGameUpdate(input: {
  server: AlbionServerId;
  spreadPercent?: number;
  goldBalance?: number;
  silverBalance?: number;
}): Promise<{ ok: boolean; calibration: ServerCalibration | null; wallet: UserWallet | null }> {
  const res = await fetch('/api/gold/quick-update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    calibration?: ServerCalibration | null;
    wallet?: UserWallet | null;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `Update failed (HTTP ${res.status})`);
  }
  return { ok: true, calibration: data.calibration ?? null, wallet: data.wallet ?? null };
}

// -----------------------------------------------------------------------------
// Per-User Discord Notification Settings API
// -----------------------------------------------------------------------------
export async function fetchNotificationSettings(): Promise<NotificationSettings> {
  const res = await fetch('/api/gold/notifications/settings');
  if (!res.ok) throw new Error(`Failed to fetch notification settings (HTTP ${res.status})`);
  const data = (await res.json()) as { settings: NotificationSettings };
  return data.settings;
}

export async function saveNotificationSettings(input: {
  buyWebhookUrl?: string | null;
  sellSameAsBuy: boolean;
  sellWebhookUrl?: string | null;
  discordMention?: string | null;
}): Promise<NotificationSettings> {
  const res = await fetch('/api/gold/notifications/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { settings?: NotificationSettings; error?: string };
  if (!res.ok || !data.settings) {
    throw new Error(data.error ?? `Failed to save Discord settings (HTTP ${res.status})`);
  }
  return data.settings;
}

export async function testDiscordNotification(target: 'buy' | 'sell'): Promise<void> {
  const res = await fetch('/api/gold/notifications/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `Discord test failed (HTTP ${res.status})`);
  }
}

// -----------------------------------------------------------------------------
// Price Alerts API
// -----------------------------------------------------------------------------
export async function fetchPriceAlerts(
  server: AlbionServerId,
  signal?: AbortSignal
): Promise<PriceAlert[]> {
  const res = await fetch(`/api/gold/alerts?server=${encodeURIComponent(server)}`, { signal });
  if (!res.ok) throw new Error(`Failed to fetch alerts (HTTP ${res.status})`);
  const data = (await res.json()) as { alerts: PriceAlert[] };
  return data.alerts;
}

export async function createPriceAlert(input: {
  server: AlbionServerId;
  direction: AlertDirection;
  targetPrice: number;
  note?: string;
  webhookUrl?: string;
}): Promise<PriceAlert> {
  const res = await fetch('/api/gold/alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { alert?: PriceAlert; error?: string };
  if (!res.ok || !data.alert) {
    throw new Error(data.error ?? `Failed to create alert (HTTP ${res.status})`);
  }
  return data.alert;
}

export async function updatePriceAlert(
  id: string,
  input: {
    direction: AlertDirection;
    targetPrice: number;
    note?: string;
    webhookUrl?: string;
  }
): Promise<PriceAlert> {
  const res = await fetch(`/api/gold/alerts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { alert?: PriceAlert; error?: string };
  if (!res.ok || !data.alert) {
    throw new Error(data.error ?? `Failed to update alert (HTTP ${res.status})`);
  }
  return data.alert;
}

export async function rearmPriceAlert(id: string): Promise<PriceAlert> {
  const res = await fetch(`/api/gold/alerts/${encodeURIComponent(id)}/rearm`, {
    method: 'PATCH',
  });
  const data = (await res.json()) as { alert?: PriceAlert; error?: string };
  if (!res.ok || !data.alert) {
    throw new Error(data.error ?? `Failed to re-arm alert (HTTP ${res.status})`);
  }
  return data.alert;
}

export async function deletePriceAlert(id: string): Promise<void> {
  const res = await fetch(`/api/gold/alerts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete alert (HTTP ${res.status})`);
}

// -----------------------------------------------------------------------------
// Gold Trade Journal API
// -----------------------------------------------------------------------------
export async function fetchGoldTrades(
  server: AlbionServerId,
  signal?: AbortSignal
): Promise<TradesResponse> {
  const res = await fetch(`/api/gold/trades?server=${encodeURIComponent(server)}`, { signal });
  if (!res.ok) throw new Error(`Failed to fetch trades (HTTP ${res.status})`);
  return (await res.json()) as TradesResponse;
}

export async function createGoldTrade(input: {
  server: AlbionServerId;
  side: TradeSide;
  goldAmount: number;
  pricePerGold: number;
  note?: string;
}): Promise<{ trade: GoldTrade; portfolio: PortfolioSummary }> {
  const res = await fetch('/api/gold/trades', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    trade?: GoldTrade;
    portfolio?: PortfolioSummary;
    error?: string;
  };
  if (!res.ok || !data.trade || !data.portfolio) {
    throw new Error(data.error ?? `Failed to log trade (HTTP ${res.status})`);
  }
  return { trade: data.trade, portfolio: data.portfolio };
}

export async function updateGoldTrade(
  id: string,
  input: {
    server: AlbionServerId;
    side: TradeSide;
    goldAmount: number;
    pricePerGold: number;
    note?: string;
  }
): Promise<{ trade: GoldTrade; portfolio: PortfolioSummary }> {
  const res = await fetch(`/api/gold/trades/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    trade?: GoldTrade;
    portfolio?: PortfolioSummary;
    error?: string;
  };
  if (!res.ok || !data.trade || !data.portfolio) {
    throw new Error(data.error ?? `Failed to update trade (HTTP ${res.status})`);
  }
  return { trade: data.trade, portfolio: data.portfolio };
}

export async function deleteGoldTrade(id: string): Promise<void> {
  const res = await fetch(`/api/gold/trades/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete trade (HTTP ${res.status})`);
}

// -----------------------------------------------------------------------------
// Live SSE Subscription
// -----------------------------------------------------------------------------
export interface GoldStreamCallbacks {
  onConnected?: (syncState: SyncState) => void;
  onUpdate?: (payload: { syncState: SyncState; chunkCompleted?: number; totalChunks?: number }) => void;
  onStatus?: (syncState: SyncState) => void;
  onAlertTriggered?: (payload: { currentPrice: number; alert: PriceAlert }) => void;
  onLiveQuote?: (liveQuote: GoldLiveQuote) => void;
  onWalletUpdate?: (wallet: UserWallet) => void;
  onHarvestReady?: (payload: { cropName: string; cycle: { id: string; city: string; plotCount: number } }) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export function subscribeGoldStream(
  server: AlbionServerId,
  callbacks: GoldStreamCallbacks
): () => void {
  const source = new EventSource(`/api/gold/stream?server=${encodeURIComponent(server)}`);

  source.onopen = () => {
    callbacks.onConnectionChange?.(true);
  };

  source.onerror = () => {
    callbacks.onConnectionChange?.(false);
  };

  source.addEventListener('connected', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { syncState: SyncState };
      callbacks.onConnectionChange?.(true);
      callbacks.onConnected?.(parsed.syncState);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('gold-update', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as {
        syncState: SyncState;
        chunkCompleted?: number;
        totalChunks?: number;
      };
      callbacks.onUpdate?.(parsed);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('sync-status', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { syncState: SyncState };
      callbacks.onStatus?.(parsed.syncState);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('alert-triggered', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as {
        currentPrice: number;
        alert: PriceAlert;
      };
      callbacks.onAlertTriggered?.(parsed);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('live-quote', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { liveQuote: GoldLiveQuote };
      callbacks.onLiveQuote?.(parsed.liveQuote);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('wallet-update', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { wallet: UserWallet };
      callbacks.onWalletUpdate?.(parsed.wallet);
    } catch {
      // ignore malformed payload
    }
  });

  source.addEventListener('harvest-ready', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as {
        cropName: string;
        cycle: { id: string; city: string; plotCount: number };
      };
      callbacks.onHarvestReady?.(parsed);
    } catch {
      // ignore malformed payload
    }
  });

  return () => {
    source.close();
  };
}
