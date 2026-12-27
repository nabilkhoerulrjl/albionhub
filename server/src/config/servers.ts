export type AlbionServerId = 'east' | 'west' | 'europe';

export interface AlbionServerConfig {
  id: AlbionServerId;
  label: string;
  shortLabel: string;
  region: string;
  baseUrl: string;
}

export const ALBION_SERVERS: Record<AlbionServerId, AlbionServerConfig> = {
  east: {
    id: 'east',
    label: 'Asia (East)',
    shortLabel: 'Asia',
    region: 'East',
    baseUrl: 'https://east.albion-online-data.com',
  },
  west: {
    id: 'west',
    label: 'Americas (West)',
    shortLabel: 'Americas',
    region: 'West',
    baseUrl: 'https://west.albion-online-data.com',
  },
  europe: {
    id: 'europe',
    label: 'Europe',
    shortLabel: 'Europe',
    region: 'Europe',
    baseUrl: 'https://europe.albion-online-data.com',
  },
};

export const SERVER_ORDER: AlbionServerId[] = ['east', 'west', 'europe'];
export const DEFAULT_SERVER: AlbionServerId = 'east';

export const BACKFILL_DAYS = 365;
export const BACKFILL_CHUNK_DAYS = 30;
export const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
export const MANUAL_SYNC_COOLDOWN_MS = 15 * 1000; // 15 seconds

export function isValidServer(value: unknown): value is AlbionServerId {
  return typeof value === 'string' && value in ALBION_SERVERS;
}

export function parseServer(value: unknown): AlbionServerId {
  return isValidServer(value) ? value : DEFAULT_SERVER;
}
