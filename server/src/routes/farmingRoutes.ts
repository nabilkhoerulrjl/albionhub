import { Router } from 'express';
import {
  FARMING_CATALOG,
  FARMING_CATALOG_BY_ID,
  ISLAND_CITIES,
  isValidIslandCity,
  type IslandCityId,
} from '../config/farmingCatalog.js';
import { parseServer } from '../config/servers.js';
import { db, type AodpCachedPriceEntry, type ProfitSplitRule } from '../db/database.js';
import { requireAuth } from '../middleware/authContext.js';
import { fetchFarmingCityPrices } from '../services/aodpClient.js';

export const farmingRouter = Router();

const MARKET_TAX_PREMIUM = 0.065; // 4% sales tax + 2.5% setup fee with Premium
const MARKET_TAX_NON_PREMIUM = 0.105; // 8% sales tax + 2.5% setup fee without Premium

function buildMarketCatalogItems(
  city: IslandCityId,
  isPremium: boolean,
  prices: Record<string, AodpCachedPriceEntry>
) {
  const taxRate = isPremium ? MARKET_TAX_PREMIUM : MARKET_TAX_NON_PREMIUM;

  return FARMING_CATALOG.map((spec) => {
    const cropPrice = prices[spec.cropItemId] ?? { sellPriceMin: 0, buyPriceMax: 0, updatedAt: null };
    const seedPrice = prices[spec.seedItemId] ?? { sellPriceMin: 0, buyPriceMax: 0, updatedAt: null };

    const hasCityBonus = spec.bonusCities.includes(city);
    // Premium yield = 81 per 9-spot plot; Non-premium = 40.5; +10% city bonus if matching city
    const baseYield = isPremium ? spec.avgYieldPerPlotPremium : spec.avgYieldPerPlotPremium / 2;
    const estYieldPerPlot = Number((baseYield * (hasCityBonus ? 1.1 : 1.0)).toFixed(1));

    const effectiveSeedUnitCost =
      seedPrice.sellPriceMin > 0
        ? Math.min(seedPrice.sellPriceMin, spec.npcSeedPrice)
        : spec.npcSeedPrice;
    const seedSource =
      seedPrice.sellPriceMin > 0 && seedPrice.sellPriceMin < spec.npcSeedPrice ? 'market' : 'npc';

    const unitSellPrice = cropPrice.sellPriceMin > 0 ? cropPrice.sellPriceMin : cropPrice.buyPriceMax;

    // Net seed replacement cost per 9-spot plot:
    // Without focus: need (100 - baseSeedReturnPct)% * 9 seeds replaced
    const seedsNeededNoFocus = 9 * ((100 - spec.baseSeedReturnPct) / 100);
    const seedCostNoFocus = Math.round(seedsNeededNoFocus * effectiveSeedUnitCost);

    // With focus: focusSeedReturnPct >= 100% yields extra surplus seeds!
    const extraSeedsFocus = 9 * ((spec.focusSeedReturnPct - 100) / 100);
    const extraSeedRevenueFocus = Math.round(
      extraSeedsFocus * effectiveSeedUnitCost * (1 - taxRate)
    );

    const grossCropRevenue = Math.round(estYieldPerPlot * unitSellPrice * (1 - taxRate));
    const estProfitPerPlotNoFocus =
      unitSellPrice > 0 ? grossCropRevenue - seedCostNoFocus : null;
    const estProfitPerPlotFocus =
      unitSellPrice > 0 ? grossCropRevenue + extraSeedRevenueFocus : null;

    return {
      ...spec,
      hasCityBonus,
      estYieldPerPlot,
      cropSellMin: cropPrice.sellPriceMin,
      cropBuyMax: cropPrice.buyPriceMax,
      seedMarketSellMin: seedPrice.sellPriceMin,
      effectiveSeedUnitCost,
      seedSource,
      priceUpdatedAt: cropPrice.updatedAt,
      estProfitPerPlotNoFocus,
      estProfitPerPlotFocus,
    };
  });
}

farmingRouter.get('/overview', requireAuth, async (req, res) => {
  const server = parseServer(req.query.server);
  const settings = db.getFarmingSettings(req.userId!, server);
  const pockets = db.listPockets(req.userId!, server);
  const cycles = db.listFarmingCycles(req.userId!, server, 60);
  const stats = db.getFarmingEscrowAndStockStats(req.userId!, server);
  const deltaSession = db.getDeltaSession(req.userId!, server);
  const wallet = db.getWallet(req.userId!, server);

  const cityPrices = await fetchFarmingCityPrices(server, settings.islandCity, false);
  const catalog = buildMarketCatalogItems(
    settings.islandCity,
    settings.isPremium,
    cityPrices.prices
  );

  res.json({
    server,
    cities: ISLAND_CITIES,
    settings,
    pockets,
    stats,
    deltaSession: deltaSession
      ? {
          ...deltaSession,
          currentSilver: wallet?.silverBalance ?? 0,
          deltaSilver: (wallet?.silverBalance ?? 0) - deltaSession.startSilver,
        }
      : null,
    market: {
      city: settings.islandCity,
      fetchedAt: cityPrices.fetchedAt,
      fromCache: cityPrices.fromCache,
      items: catalog,
    },
    cycles,
  });
});

farmingRouter.put('/settings', requireAuth, async (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const current = db.getFarmingSettings(req.userId!, server);

  const islandCity = isValidIslandCity(req.body?.islandCity)
    ? req.body.islandCity
    : current.islandCity;
  const maxPlots =
    typeof req.body?.maxPlots === 'number' && Number.isFinite(req.body.maxPlots)
      ? req.body.maxPlots
      : current.maxPlots;
  const isPremium =
    typeof req.body?.isPremium === 'boolean' ? req.body.isPremium : current.isPremium;
  const capitalPocketId =
    req.body?.capitalPocketId === null
      ? null
      : typeof req.body?.capitalPocketId === 'string'
        ? req.body.capitalPocketId
        : current.capitalPocketId;
  const discordHarvestPing =
    typeof req.body?.discordHarvestPing === 'boolean'
      ? req.body.discordHarvestPing
      : current.discordHarvestPing;
  const profitSplits = Array.isArray(req.body?.profitSplits)
    ? (req.body.profitSplits as ProfitSplitRule[])
    : current.profitSplits;

  try {
    const saved = db.saveFarmingSettings(req.userId!, server, {
      islandCity,
      maxPlots,
      isPremium,
      capitalPocketId,
      profitSplits,
      discordHarvestPing,
    });
    const cityPrices = await fetchFarmingCityPrices(server, saved.islandCity, false);
    const catalog = buildMarketCatalogItems(
      saved.islandCity,
      saved.isPremium,
      cityPrices.prices
    );
    res.json({
      ok: true,
      settings: saved,
      market: {
        city: saved.islandCity,
        fetchedAt: cityPrices.fetchedAt,
        fromCache: cityPrices.fromCache,
        items: catalog,
      },
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
  }
});

farmingRouter.post('/prices/refresh', requireAuth, async (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const settings = db.getFarmingSettings(req.userId!, server);
  const cityPrices = await fetchFarmingCityPrices(server, settings.islandCity, true);
  const catalog = buildMarketCatalogItems(
    settings.islandCity,
    settings.isPremium,
    cityPrices.prices
  );
  res.json({
    ok: true,
    market: {
      city: settings.islandCity,
      fetchedAt: cityPrices.fetchedAt,
      fromCache: cityPrices.fromCache,
      items: catalog,
    },
  });
});

farmingRouter.post('/cycles', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const settings = db.getFarmingSettings(req.userId!, server);
  const cropId = String(req.body?.cropId || '');
  const spec = FARMING_CATALOG_BY_ID[cropId];
  if (!spec) {
    res.status(400).json({ error: 'Invalid crop or herb selection.' });
    return;
  }

  const plotCount = Number(req.body?.plotCount);
  if (!Number.isFinite(plotCount) || plotCount < 1 || plotCount > 200) {
    res.status(400).json({ error: 'Plot count must be between 1 and 200.' });
    return;
  }

  const city = isValidIslandCity(req.body?.city) ? req.body.city : settings.islandCity;
  const seedsBought = Math.max(0, Number(req.body?.seedsBought ?? 0) || 0);
  const seedCostSilver = Math.max(0, Number(req.body?.seedCostSilver ?? 0) || 0);
  const extraCostSilver = Math.max(0, Number(req.body?.extraCostSilver ?? 0) || 0);
  const useFocus = Boolean(req.body?.useFocus);
  const isPremium =
    typeof req.body?.isPremium === 'boolean' ? req.body.isPremium : settings.isPremium;
  const deductFromPocketId =
    req.body?.deductFromPocketId === null
      ? null
      : typeof req.body?.deductFromPocketId === 'string' && req.body.deductFromPocketId
        ? req.body.deductFromPocketId
        : null;
  const clearAutoDelta = Boolean(req.body?.clearAutoDelta);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  try {
    const cycle = db.createFarmingCycle({
      userId: req.userId!,
      server,
      city,
      cropId: spec.id,
      cropName: spec.name,
      plotCount,
      seedsBought,
      seedCostSilver,
      extraCostSilver,
      useFocus,
      isPremium,
      deductFromPocketId,
      note,
    });
    if (clearAutoDelta) {
      db.clearDeltaSession(req.userId!, server);
    }
    res.status(201).json({ cycle });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to plant batch.' });
  }
});

farmingRouter.post('/cycles/:id/settle', requireAuth, (req, res) => {
  const server = parseServer(req.body?.server ?? req.query.server);
  const id = String(req.params.id);
  const cycles = db.listFarmingCycles(req.userId!, server, 200);
  const found = cycles.find((c) => c.id === id);
  const spec = found ? FARMING_CATALOG_BY_ID[found.cropId] : null;

  const harvestQty = Math.max(0, Number(req.body?.harvestQty ?? 0) || 0);
  const seedReturned = Math.max(0, Number(req.body?.seedReturned ?? 0) || 0);
  const soldQty = Math.max(0, Number(req.body?.soldQty ?? 0) || 0);
  const soldRevenueSilver = Math.max(0, Number(req.body?.soldRevenueSilver ?? 0) || 0);
  const keptQty = Math.max(0, Number(req.body?.keptQty ?? 0) || 0);
  const keptEstValueSilver = Math.max(0, Number(req.body?.keptEstValueSilver ?? 0) || 0);
  const applyPocketSettlement = req.body?.applyPocketSettlement !== false;
  const clearAutoDelta = Boolean(req.body?.clearAutoDelta);
  const profitSplits = Array.isArray(req.body?.profitSplits)
    ? (req.body.profitSplits as ProfitSplitRule[])
    : undefined;
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 140) : null;

  try {
    const settled = db.settleFarmingCycle({
      userId: req.userId!,
      id,
      cropName: spec?.name ?? found?.cropId ?? 'Crop',
      harvestQty,
      seedReturned,
      soldQty,
      soldRevenueSilver,
      keptQty,
      keptEstValueSilver,
      applyPocketSettlement,
      profitSplits,
      note,
    });
    if (clearAutoDelta) {
      db.clearDeltaSession(req.userId!, server);
    }
    res.json({ cycle: settled });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to settle harvest.' });
  }
});

farmingRouter.delete('/cycles/:id', requireAuth, (req, res) => {
  const refund = req.query.refund !== 'false';
  const ok = db.deleteFarmingCycle(req.userId!, String(req.params.id), refund);
  if (!ok) {
    res.status(404).json({ error: 'Farming cycle not found.' });
    return;
  }
  res.json({ ok: true });
});
