import type { AlbionServerId } from '../types/gold';
import type {
  FarmingCycle,
  FarmingOverviewResponse,
  FarmingSettings,
  IslandCityId,
  PocketsOverviewResponse,
  ProfitSplitRule,
  VirtualPocket,
} from '../types/pockets';

// -----------------------------------------------------------------------------
// Virtual Pockets API
// -----------------------------------------------------------------------------
export async function fetchPocketsOverview(
  server: AlbionServerId,
  signal?: AbortSignal
): Promise<PocketsOverviewResponse> {
  const res = await fetch(`/api/pockets/overview?server=${encodeURIComponent(server)}`, {
    signal,
  });
  const data = (await res.json()) as PocketsOverviewResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Failed to load Virtual Pockets (HTTP ${res.status})`);
  return data;
}

export async function createVirtualPocket(input: {
  server: AlbionServerId;
  name: string;
  icon?: string;
  color?: string;
  initialBalance?: number;
  targetAmount?: number | null;
}): Promise<{ pocket: VirtualPocket; overview: PocketsOverviewResponse }> {
  const res = await fetch('/api/pockets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    pocket?: VirtualPocket;
    overview?: PocketsOverviewResponse;
    error?: string;
  };
  if (!res.ok || !data.pocket || !data.overview) {
    throw new Error(data.error ?? `Failed to create pocket (HTTP ${res.status})`);
  }
  return { pocket: data.pocket, overview: data.overview };
}

export async function updateVirtualPocket(
  id: string,
  input: {
    server: AlbionServerId;
    name: string;
    icon?: string;
    color?: string;
    targetAmount?: number | null;
  }
): Promise<{ pocket: VirtualPocket; overview: PocketsOverviewResponse }> {
  const res = await fetch(`/api/pockets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    pocket?: VirtualPocket;
    overview?: PocketsOverviewResponse;
    error?: string;
  };
  if (!res.ok || !data.pocket || !data.overview) {
    throw new Error(data.error ?? `Failed to update pocket (HTTP ${res.status})`);
  }
  return { pocket: data.pocket, overview: data.overview };
}

export async function deleteVirtualPocket(
  id: string,
  server: AlbionServerId
): Promise<PocketsOverviewResponse> {
  const res = await fetch(
    `/api/pockets/${encodeURIComponent(id)}?server=${encodeURIComponent(server)}`,
    { method: 'DELETE' }
  );
  const data = (await res.json()) as { overview?: PocketsOverviewResponse; error?: string };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Failed to delete pocket (HTTP ${res.status})`);
  }
  return data.overview;
}

export async function transactVirtualPocket(input: {
  server: AlbionServerId;
  pocketId: string;
  txType: 'allocate' | 'withdraw' | 'expense' | 'income';
  amount: number;
  note?: string;
}): Promise<PocketsOverviewResponse> {
  const res = await fetch('/api/pockets/transact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { overview?: PocketsOverviewResponse; error?: string };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Transaction failed (HTTP ${res.status})`);
  }
  return data.overview;
}

export async function transferVirtualPocket(input: {
  server: AlbionServerId;
  fromPocketId: string;
  toPocketId: string;
  amount: number;
  note?: string;
}): Promise<PocketsOverviewResponse> {
  const res = await fetch('/api/pockets/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { overview?: PocketsOverviewResponse; error?: string };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Transfer failed (HTTP ${res.status})`);
  }
  return data.overview;
}

export async function startAutoDeltaSession(
  server: AlbionServerId
): Promise<PocketsOverviewResponse> {
  const res = await fetch('/api/pockets/delta/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server }),
  });
  const data = (await res.json()) as { overview?: PocketsOverviewResponse; error?: string };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Failed to start Auto-Delta (HTTP ${res.status})`);
  }
  return data.overview;
}

export async function cancelAutoDeltaSession(
  server: AlbionServerId
): Promise<PocketsOverviewResponse> {
  const res = await fetch('/api/pockets/delta/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server }),
  });
  const data = (await res.json()) as { overview?: PocketsOverviewResponse; error?: string };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Failed to cancel Auto-Delta (HTTP ${res.status})`);
  }
  return data.overview;
}

export async function applyAutoDeltaToPocket(input: {
  server: AlbionServerId;
  pocketId: string;
  note?: string;
}): Promise<{ appliedDelta: number; overview: PocketsOverviewResponse }> {
  const res = await fetch('/api/pockets/delta/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    appliedDelta?: number;
    overview?: PocketsOverviewResponse;
    error?: string;
  };
  if (!res.ok || !data.overview) {
    throw new Error(data.error ?? `Failed to apply Auto-Delta (HTTP ${res.status})`);
  }
  return { appliedDelta: data.appliedDelta ?? 0, overview: data.overview };
}

// -----------------------------------------------------------------------------
// Island Farming API
// -----------------------------------------------------------------------------
export async function fetchFarmingOverview(
  server: AlbionServerId,
  signal?: AbortSignal
): Promise<FarmingOverviewResponse> {
  const res = await fetch(`/api/farming/overview?server=${encodeURIComponent(server)}`, {
    signal,
  });
  const data = (await res.json()) as FarmingOverviewResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Failed to load Island Farming (HTTP ${res.status})`);
  return data;
}

export async function saveFarmingSettings(input: {
  server: AlbionServerId;
  islandCity: IslandCityId;
  maxPlots: number;
  isPremium: boolean;
  capitalPocketId: string | null;
  profitSplits: ProfitSplitRule[];
  discordHarvestPing: boolean;
}): Promise<{ settings: FarmingSettings; market: FarmingOverviewResponse['market'] }> {
  const res = await fetch('/api/farming/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    settings?: FarmingSettings;
    market?: FarmingOverviewResponse['market'];
    error?: string;
  };
  if (!res.ok || !data.settings || !data.market) {
    throw new Error(data.error ?? `Failed to save farming settings (HTTP ${res.status})`);
  }
  return { settings: data.settings, market: data.market };
}

export async function refreshFarmingMarketPrices(
  server: AlbionServerId
): Promise<FarmingOverviewResponse['market']> {
  const res = await fetch('/api/farming/prices/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server }),
  });
  const data = (await res.json()) as {
    market?: FarmingOverviewResponse['market'];
    error?: string;
  };
  if (!res.ok || !data.market) {
    throw new Error(data.error ?? `Failed to refresh AODP prices (HTTP ${res.status})`);
  }
  return data.market;
}

export async function plantFarmingBatch(input: {
  server: AlbionServerId;
  city: IslandCityId;
  cropId: string;
  plotCount: number;
  seedsBought: number;
  seedCostSilver: number;
  extraCostSilver?: number;
  useFocus: boolean;
  isPremium: boolean;
  deductFromPocketId: string | null;
  clearAutoDelta?: boolean;
  note?: string;
}): Promise<FarmingCycle> {
  const res = await fetch('/api/farming/cycles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { cycle?: FarmingCycle; error?: string };
  if (!res.ok || !data.cycle) {
    throw new Error(data.error ?? `Failed to plant batch (HTTP ${res.status})`);
  }
  return data.cycle;
}

export async function settleFarmingBatch(
  id: string,
  input: {
    server: AlbionServerId;
    harvestQty: number;
    seedReturned: number;
    soldQty: number;
    soldRevenueSilver: number;
    keptQty: number;
    keptEstValueSilver: number;
    applyPocketSettlement: boolean;
    clearAutoDelta?: boolean;
    profitSplits?: ProfitSplitRule[];
    note?: string;
  }
): Promise<FarmingCycle> {
  const res = await fetch(`/api/farming/cycles/${encodeURIComponent(id)}/settle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { cycle?: FarmingCycle; error?: string };
  if (!res.ok || !data.cycle) {
    throw new Error(data.error ?? `Failed to settle harvest (HTTP ${res.status})`);
  }
  return data.cycle;
}

export async function deleteFarmingBatch(id: string, refund = true): Promise<void> {
  const res = await fetch(
    `/api/farming/cycles/${encodeURIComponent(id)}?refund=${refund ? 'true' : 'false'}`,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    const data = (await res.json()) as { error?: string };
    throw new Error(data.error ?? `Failed to delete cycle (HTTP ${res.status})`);
  }
}
