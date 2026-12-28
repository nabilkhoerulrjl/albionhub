export type AlbionServerId = 'east' | 'west' | 'europe';
export type TimeframeId = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';
export type CandleIntervalId = '1h' | '4h' | '1d' | '1w';
export type ChartMode = 'baseline' | 'candlestick' | 'area';
export type ThemeMode = 'light' | 'dark';
export type AlertDirection = 'above' | 'below';
export type TradeSide = 'buy' | 'sell';

export interface AlbionServerInfo {
  id: AlbionServerId;
  label: string;
  shortLabel: string;
  region: string;
  baseUrl: string;
}

export interface OhlcCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  samples: number;
}

export interface LinePoint {
  time: number;
  value: number;
}

export type MarketZone = 'buy_zone' | 'neutral' | 'sell_zone';

export interface GoldSummary {
  currentPrice: number | null;
  estimatedBuyPrice: number | null;
  estimatedSellPrice: number | null;
  spreadPercent: number;
  spreadSilver: number | null;
  previousPrice: number | null;
  change: number;
  changePercent: number;
  periodHigh: number | null;
  periodLow: number | null;
  periodAvg: number | null;
  sma30dCurrent: number | null;
  vsSma30dPercent: number | null;
  marketZone: MarketZone | null;
  lastUpdated: number | null;
  tickCount: number;
}

export interface ServerCalibration {
  userId: string;
  server: AlbionServerId;
  spreadPercent: number;
  lastIngameBuy: number | null;
  lastIngameSell: number | null;
  calibratedAt: number | null;
}

export interface GoldLiveQuote {
  id: number;
  server: AlbionServerId;
  buyPrice: number;
  sellPrice: number;
  midPrice: number;
  source: string;
  capturedAt: number;
}

export interface UserWallet {
  userId: string;
  server: AlbionServerId;
  characterName: string | null;
  goldBalance: number;
  silverBalance: number;
  updatedAt: number;
}

export interface AuthUser {
  id: string;
  provider: 'local' | 'google';
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  createdAt: number;
}

export interface AuthMeResponse {
  user: AuthUser | null;
  googleEnabled: boolean;
}

export interface AgentConfigResponse {
  server: AlbionServerId;
  agentToken: string;
  ingestPath: string;
  downloadPath: string;
  liveQuote: GoldLiveQuote | null;
  wallet: UserWallet | null;
}

export interface SyncState {
  server: AlbionServerId;
  lastSyncedAt: number | null;
  backfillCompleted: boolean;
  backfillInProgress: boolean;
  oldestTimestamp: number | null;
  newestTimestamp: number | null;
  totalRecords: number;
}

export interface GoldChartResponse {
  server: AlbionServerId;
  serverInfo: AlbionServerInfo;
  timeframe: TimeframeId;
  interval: CandleIntervalId;
  summary: GoldSummary;
  calibration: ServerCalibration;
  liveQuote: GoldLiveQuote | null;
  wallet: UserWallet | null;
  candles: OhlcCandle[];
  line: LinePoint[];
  rawLine: LinePoint[];
  sma7d: LinePoint[];
  sma14d: LinePoint[];
  sma30d: LinePoint[];
  syncState: SyncState;
}

export interface NotificationSettings {
  hasBuyWebhook: boolean;
  sellSameAsBuy: boolean;
  hasSellWebhook: boolean;
  discordMention: string | null;
  updatedAt: number | null;
}

export interface PriceAlert {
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

export interface GoldTrade {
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

export interface PortfolioSummary {
  netGold: number;
  avgBuyPrice: number | null;
  costBasisSilver: number;
  marketValueSilver: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPercent: number | null;
  realizedPnl: number;
  totalTrades: number;
}

export interface TradesResponse {
  server: AlbionServerId;
  currentPrice: number | null;
  portfolio: PortfolioSummary;
  trades: GoldTrade[];
}

export const SERVER_OPTIONS: Array<{ id: AlbionServerId; label: string; shortLabel: string }> = [
  { id: 'east', label: 'Asia (East)', shortLabel: 'Asia' },
  { id: 'west', label: 'Americas (West)', shortLabel: 'Americas' },
  { id: 'europe', label: 'Europe', shortLabel: 'Europe' },
];

export const TIMEFRAME_OPTIONS: TimeframeId[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];

export const INTERVAL_OPTIONS: Array<{ id: CandleIntervalId; label: string }> = [
  { id: '1h', label: '1H' },
  { id: '4h', label: '4H' },
  { id: '1d', label: '1D' },
  { id: '1w', label: '1W' },
];

export const DEFAULT_INTERVAL_BY_TIMEFRAME: Record<TimeframeId, CandleIntervalId> = {
  '1D': '1h',
  '1W': '1h',
  '1M': '4h',
  '3M': '1d',
  '6M': '1d',
  '1Y': '1d',
  ALL: '1w',
};
