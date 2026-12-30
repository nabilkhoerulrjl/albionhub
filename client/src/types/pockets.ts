import type { AlbionServerId, UserWallet } from './gold';

export type IslandCityId =
  | 'Bridgewatch'
  | 'Martlock'
  | 'Thetford'
  | 'Lymhurst'
  | 'Fort Sterling'
  | 'Caerleon'
  | 'Brecilien';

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

export interface VirtualPocket {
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

export interface PocketTransaction {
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

export interface ActiveDeltaSession {
  userId: string;
  server: AlbionServerId;
  startSilver: number;
  startedAt: number;
  currentSilver: number;
  deltaSilver: number;
}

export interface PocketsOverviewResponse {
  server: AlbionServerId;
  wallet: UserWallet | null;
  goldSellBid: number;
  summary: {
    liveSilver: number;
    liveGold: number;
    goldSafeVaultSilver: number;
    totalAllocatedSilver: number;
    unallocatedSilver: number;
    activeCropEscrowSilver: number;
    keptStockValueSilver: number;
    totalNetWorthSilver: number;
  };
  deltaSession: ActiveDeltaSession | null;
  pockets: VirtualPocket[];
  transactions: PocketTransaction[];
}

export interface ProfitSplitRule {
  pocketId: string;
  percent: number;
}

export interface FarmingSettings {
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

export interface FarmingCatalogMarketItem {
  id: string;
  name: string;
  tier: number;
  category: 'crop' | 'herb';
  cropItemId: string;
  seedItemId: string;
  npcSeedPrice: number;
  baseSeedReturnPct: number;
  focusSeedReturnPct: number;
  avgYieldPerPlotPremium: number;
  bonusCities: IslandCityId[];
  usedFor: string;
  hasCityBonus: boolean;
  estYieldPerPlot: number;
  cropSellMin: number;
  cropBuyMax: number;
  seedMarketSellMin: number;
  effectiveSeedUnitCost: number;
  seedSource: 'market' | 'npc';
  priceUpdatedAt: string | null;
  estProfitPerPlotNoFocus: number | null;
  estProfitPerPlotFocus: number | null;
}

export type FarmingCycleStatus = 'PLANTED' | 'HARVESTED' | 'SETTLED';

export interface FarmingCycle {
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

export interface FarmingOverviewResponse {
  server: AlbionServerId;
  cities: IslandCityId[];
  settings: FarmingSettings;
  pockets: VirtualPocket[];
  stats: {
    activeCropEscrowSilver: number;
    keptStockValueSilver: number;
    totalCashProfitSilver: number;
    activePlotsCount: number;
  };
  deltaSession: ActiveDeltaSession | null;
  market: {
    city: IslandCityId;
    fetchedAt: number;
    fromCache: boolean;
    items: FarmingCatalogMarketItem[];
  };
  cycles: FarmingCycle[];
}
