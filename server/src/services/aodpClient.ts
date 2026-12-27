import { ALBION_SERVERS, type AlbionServerId } from '../config/servers.js';
import type { GoldTick } from '../db/database.js';

interface AodpGoldRawItem {
  price: number;
  timestamp: string;
}

const REQUEST_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Accept-Encoding': 'gzip, deflate, br',
  'User-Agent': 'AlbionHub/1.0 (https://albion-online-data.com client)',
};

export function parseAodpTimestamp(raw: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const normalized =
    trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms) || ms <= 0) return null;
  return Math.floor(ms / 1000);
}

function formatAodpDate(date: Date): string {
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${mm}-${dd}-${yyyy}`;
}

async function fetchJsonWithRetry<T>(url: string, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 429) {
        const waitMs = 2000 * (attempt + 1);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      if (!res.ok) {
        throw new Error(`AODP HTTP ${res.status} for ${url}`);
      }

      return (await res.json()) as T;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function normalizeGoldPayload(items: AodpGoldRawItem[]): GoldTick[] {
  if (!Array.isArray(items)) return [];
  const dedup = new Map<number, number>();
  for (const item of items) {
    if (typeof item?.price !== 'number' || !Number.isFinite(item.price) || item.price <= 0) {
      continue;
    }
    const ts = parseAodpTimestamp(item.timestamp);
    if (ts !== null) {
      dedup.set(ts, Math.round(item.price));
    }
  }
  return Array.from(dedup.entries())
    .map(([timestamp, price]) => ({ timestamp, price }))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchLatestGold(
  server: AlbionServerId,
  count = 48
): Promise<GoldTick[]> {
  const baseUrl = ALBION_SERVERS[server].baseUrl;
  const url = `${baseUrl}/api/v2/stats/gold.json?count=${count}`;
  const raw = await fetchJsonWithRetry<AodpGoldRawItem[]>(url);
  return normalizeGoldPayload(raw);
}

export async function fetchGoldRange(
  server: AlbionServerId,
  startDate: Date,
  endDate: Date
): Promise<GoldTick[]> {
  const baseUrl = ALBION_SERVERS[server].baseUrl;
  const dateParam = formatAodpDate(startDate);
  const endDateParam = formatAodpDate(endDate);
  const url = `${baseUrl}/api/v2/stats/gold.json?date=${dateParam}&end_date=${endDateParam}`;
  const raw = await fetchJsonWithRetry<AodpGoldRawItem[]>(url);
  return normalizeGoldPayload(raw);
}
