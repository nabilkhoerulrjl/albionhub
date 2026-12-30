import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  cancelAutoDeltaSession,
  deleteFarmingBatch,
  fetchFarmingOverview,
  plantFarmingBatch,
  refreshFarmingMarketPrices,
  saveFarmingSettings,
  settleFarmingBatch,
  startAutoDeltaSession,
} from '../services/farmingApi';
import { subscribeGoldStream } from '../services/goldApi';
import type { AlbionServerId, AuthUser } from '../types/gold';
import type {
  FarmingCatalogMarketItem,
  FarmingCycle,
  FarmingOverviewResponse,
  IslandCityId,
  ProfitSplitRule,
} from '../types/pockets';

interface IslandFarmingPageProps {
  server: AlbionServerId;
  user: AuthUser | null;
  onRequireAuth: () => void;
  onNavigatePockets: () => void;
  onSseConnectionChange: (connected: boolean) => void;
}

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-US');
}

function formatCountdown(readyAtSec: number, nowSec: number): { text: string; ready: boolean; pct: number; plantedAtSec?: number } {
  const rem = readyAtSec - nowSec;
  if (rem <= 0) {
    return { text: 'Ready to Harvest!', ready: true, pct: 100 };
  }
  const hrs = Math.floor(rem / 3600);
  const mins = Math.floor((rem % 3600) / 60);
  const secs = rem % 60;
  return {
    text: `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`,
    ready: false,
    pct: 0,
  };
}

function formatDate(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString('en-US', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function IslandFarmingPage({
  server,
  user,
  onRequireAuth,
  onNavigatePockets,
  onSseConnectionChange,
}: IslandFarmingPageProps) {
  const [data, setData] = useState<FarmingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Drawers: Plant New Batch / Settings / Settle Harvest
  const [showPlantForm, setShowPlantForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settlingCycle, setSettlingCycle] = useState<FarmingCycle | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Market table filter
  const [catFilter, setCatFilter] = useState<'all' | 'herb' | 'crop'>('all');

  // Plant Form state
  const [plantCropId, setPlantCropId] = useState('T5_TEASEL');
  const [plantPlots, setPlantPlots] = useState('8');
  const [plantSeedsBought, setPlantSeedsBought] = useState('72');
  const [plantSeedCost, setPlantSeedCost] = useState('');
  const [plantExtraCost, setPlantExtraCost] = useState('0');
  const [plantUseFocus, setPlantUseFocus] = useState(false);
  const [plantPocketId, setPlantPocketId] = useState<string>('');
  const [plantNote, setPlantNote] = useState('');
  const [plantUsedAutoDelta, setPlantUsedAutoDelta] = useState(false);

  // Settle Harvest Form state (Mixed Raw Sale + Kept for Crafting/Cooking)
  const [settleHarvestQty, setSettleHarvestQty] = useState('');
  const [settleSeedReturned, setSettleSeedReturned] = useState('');
  const [settleSoldQty, setSettleSoldQty] = useState('');
  const [settleSoldRevenue, setSettleSoldRevenue] = useState('');
  const [settleKeptUnitPrice, setSettleKeptUnitPrice] = useState('');
  const [settleApplyPockets, setSettleApplyPockets] = useState(true);
  const [settleUsedAutoDelta, setSettleUsedAutoDelta] = useState(false);
  const [settleNote, setSettleNote] = useState('');

  // Settings Form state
  const [setCity, setSetCity] = useState<IslandCityId>('Bridgewatch');
  const [setMaxPlots, setSetMaxPlots] = useState('16');
  const [setIsPremium, setSetIsPremium] = useState(true);
  const [setCapPocketId, setSetCapPocketId] = useState('');
  const [setDiscordPing, setSetDiscordPing] = useState(true);
  const [setSplits, setSetSplits] = useState<ProfitSplitRule[]>([]);

  // Live 1s ticker for 22h harvest countdowns
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadOverview = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!user) {
        setData(null);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await fetchFarmingOverview(server, signal);
        setData(res);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load Island Farming data.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [server, user]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview(controller.signal, false);
    return () => controller.abort();
  }, [loadOverview]);

  useEffect(() => {
    const unsubscribe = subscribeGoldStream(server, {
      onConnectionChange: onSseConnectionChange,
      onWalletUpdate: () => {
        void loadOverview(undefined, true);
      },
      onHarvestReady: ({ cropName, cycle }) => {
        setNotice(`🌱 Harvest Ready in ${cycle.city}: ${cycle.plotCount} plot(s) ${cropName}!`);
        void loadOverview(undefined, true);
      },
    });
    return () => {
      unsubscribe();
      onSseConnectionChange(false);
    };
  }, [server, user, loadOverview, onSseConnectionChange]);

  const catalogById = useMemo(() => {
    const map = new Map<string, FarmingCatalogMarketItem>();
    for (const item of data?.market.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [data]);

  if (!user) {
    return (
      <div className="container-fluid px-0" style={{ maxWidth: '1440px' }}>
        <section className="metis-card p-5 text-center">
          <i className="bi bi-flower1 text-success fs-1 d-block mb-3" />
          <h1 className="h4 fw-bold mb-2">Island Farming &amp; Harvest Profit Manager</h1>
          <p className="text-body-secondary mx-auto mb-4" style={{ maxWidth: '560px' }}>
            Track your Bridgewatch (or any Royal City) crop &amp; herb plots with live 22-hour
            harvest timers, 24/7 Discord @mention harvest pings, automatic Working Capital escrow
            &amp; principal return, mixed raw-sale / crafting-stock settlements, and live AODP city
            market yields.
          </p>
          <button type="button" className="btn btn-primary" onClick={onRequireAuth}>
            <i className="bi bi-person-circle me-2" />
            Sign In to Start Farming Ledger
          </button>
        </section>
      </div>
    );
  }

  const openPlantDrawer = (preset?: {
    cropId: string;
    plots?: number;
    seedsToBuy?: number;
  }) => {
    const cid = preset?.cropId ?? 'T5_TEASEL';
    const item = catalogById.get(cid) ?? data?.market.items[0];
    const plots = preset?.plots ?? Math.max(1, (data?.settings.maxPlots ?? 16) - (data?.stats.activePlotsCount ?? 0));
    const clampedPlots = Math.max(1, Math.min(data?.settings.maxPlots ?? 16, plots));
    const seedsToBuy = preset?.seedsToBuy ?? clampedPlots * 9;
    const estCost = item ? seedsToBuy * item.effectiveSeedUnitCost : 0;

    setPlantCropId(item?.id ?? cid);
    setPlantPlots(String(clampedPlots));
    setPlantSeedsBought(String(seedsToBuy));
    setPlantSeedCost(String(estCost));
    setPlantExtraCost('0');
    setPlantUseFocus(false);
    setPlantPocketId(data?.settings.capitalPocketId ?? '');
    setPlantNote('');
    setPlantUsedAutoDelta(false);
    setSettlingCycle(null);
    setShowSettings(false);
    setShowPlantForm(true);
  };

  const handlePlantCropChange = (nextCropId: string, nextPlotsStr: string, nextSeedsStr?: string) => {
    const item = catalogById.get(nextCropId);
    const plots = Math.max(1, Number(nextPlotsStr) || 1);
    const seeds = nextSeedsStr !== undefined ? Math.max(0, Number(nextSeedsStr) || 0) : plots * 9;
    setPlantCropId(nextCropId);
    setPlantPlots(nextPlotsStr);
    setPlantSeedsBought(String(seeds));
    if (item && !plantUsedAutoDelta) {
      setPlantSeedCost(String(seeds * item.effectiveSeedUnitCost));
    }
  };

  const openSettingsDrawer = () => {
    if (!data) return;
    setSetCity(data.settings.islandCity);
    setSetMaxPlots(String(data.settings.maxPlots));
    setSetIsPremium(data.settings.isPremium);
    setSetCapPocketId(data.settings.capitalPocketId ?? '');
    setSetDiscordPing(data.settings.discordHarvestPing);
    setSetSplits(
      data.settings.profitSplits.length > 0
        ? data.settings.profitSplits.map((s) => ({ ...s }))
        : data.pockets[0]
          ? [{ pocketId: data.pockets[0].id, percent: 100 }]
          : []
    );
    setShowPlantForm(false);
    setSettlingCycle(null);
    setShowSettings(true);
  };

  const openSettleDrawer = (cycle: FarmingCycle) => {
    const spec = catalogById.get(cycle.cropId);
    const estYield = spec
      ? Math.round(spec.estYieldPerPlot * cycle.plotCount)
      : cycle.plotCount * 81;
    const seedPct = spec
      ? cycle.useFocus
        ? spec.focusSeedReturnPct
        : spec.baseSeedReturnPct
      : 80;
    const estSeedsBack = Math.round((cycle.seedsPlanted * seedPct) / 100);
    const unitPrice =
      spec && spec.cropSellMin > 0
        ? spec.cropSellMin
        : spec && spec.cropBuyMax > 0
          ? spec.cropBuyMax
          : 450;
    const taxMult = cycle.isPremium ? 1 - 0.065 : 1 - 0.105;

    setSettleHarvestQty(String(estYield));
    setSettleSeedReturned(String(estSeedsBack));
    setSettleSoldQty(String(estYield));
    setSettleSoldRevenue(String(Math.round(estYield * unitPrice * taxMult)));
    setSettleKeptUnitPrice(String(unitPrice));
    setSettleApplyPockets(true);
    setSettleUsedAutoDelta(false);
    setSettleNote(cycle.note ?? '');
    setShowPlantForm(false);
    setShowSettings(false);
    setSettlingCycle(cycle);
  };

  const handleSubmitPlant = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSubmitting(true);
    setError(null);
    try {
      await plantFarmingBatch({
        server,
        city: data.settings.islandCity,
        cropId: plantCropId,
        plotCount: Number(plantPlots),
        seedsBought: Number(plantSeedsBought),
        seedCostSilver: Number(plantSeedCost) || 0,
        extraCostSilver: Number(plantExtraCost) || 0,
        useFocus: plantUseFocus,
        isPremium: data.settings.isPremium,
        deductFromPocketId: plantPocketId || null,
        clearAutoDelta: plantUsedAutoDelta,
        note: plantNote.trim() || undefined,
      });
      setShowPlantForm(false);
      setNotice('Planted! 22-hour harvest timer started.');
      await loadOverview(undefined, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to plant batch.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSettle = async (e: FormEvent) => {
    e.preventDefault();
    if (!settlingCycle) return;
    const totalQty = Math.max(0, Number(settleHarvestQty) || 0);
    const soldQty = Math.max(0, Math.min(totalQty, Number(settleSoldQty) || 0));
    const keptQty = Math.max(0, totalQty - soldQty);
    const unitVal = Math.max(0, Number(settleKeptUnitPrice) || 0);
    const keptVal = Math.round(keptQty * unitVal);

    setSubmitting(true);
    setError(null);
    try {
      const settled = await settleFarmingBatch(settlingCycle.id, {
        server,
        harvestQty: totalQty,
        seedReturned: Math.max(0, Number(settleSeedReturned) || 0),
        soldQty,
        soldRevenueSilver: Math.max(0, Number(settleSoldRevenue) || 0),
        keptQty,
        keptEstValueSilver: keptVal,
        applyPocketSettlement: settleApplyPockets,
        clearAutoDelta: settleUsedAutoDelta,
        note: settleNote.trim() || undefined,
      });
      setSettlingCycle(null);
      setNotice(
        `Harvest settled! Principal returned: ${fmt(settled.principalReturnedSilver)} Silver • Net Cash Profit: ${settled.netCashProfitSilver >= 0 ? '+' : ''}${fmt(settled.netCashProfitSilver)} Silver.`
      );
      await loadOverview(undefined, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to settle harvest.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await saveFarmingSettings({
        server,
        islandCity: setCity,
        maxPlots: Number(setMaxPlots) || 16,
        isPremium: setIsPremium,
        capitalPocketId: setCapPocketId || null,
        profitSplits: setSplits.filter((s) => s.pocketId && s.percent > 0),
        discordHarvestPing: setDiscordPing,
      });
      setShowSettings(false);
      setNotice('Island Farming & Profit Splitter settings saved.');
      await loadOverview(undefined, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshPrices = async () => {
    setRefreshingPrices(true);
    setError(null);
    try {
      const market = await refreshFarmingMarketPrices(server);
      setData((prev) => (prev ? { ...prev, market } : prev));
      setNotice(`Refreshed AODP market prices for ${market.city}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh market prices.');
    } finally {
      setRefreshingPrices(false);
    }
  };

  const handleDeleteCycle = async (id: string) => {
    setSubmitting(true);
    try {
      await deleteFarmingBatch(id, true);
      setConfirmDeleteId(null);
      setNotice('Cycle removed (escrowed capital refunded if active).');
      await loadOverview(undefined, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete cycle.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeCycles = (data?.cycles ?? []).filter((c) => c.status !== 'SETTLED');
  const settledCycles = (data?.cycles ?? []).filter((c) => c.status === 'SETTLED');
  const linkedCapPocket = data?.pockets.find((p) => p.id === data.settings.capitalPocketId) ?? null;

  const marketItems = (data?.market.items ?? []).filter(
    (m) => catFilter === 'all' || m.category === catFilter
  );

  // Live preview calculations inside Settle Drawer
  const previewTotalHarvest = Math.max(0, Number(settleHarvestQty) || 0);
  const previewSoldQty = Math.max(0, Math.min(previewTotalHarvest, Number(settleSoldQty) || 0));
  const previewKeptQty = Math.max(0, previewTotalHarvest - previewSoldQty);
  const previewSoldRev = Math.max(0, Number(settleSoldRevenue) || 0);
  const previewKeptVal = Math.round(previewKeptQty * (Math.max(0, Number(settleKeptUnitPrice) || 0)));
  const previewInvested = settlingCycle
    ? settlingCycle.seedCostSilver + settlingCycle.extraCostSilver
    : 0;
  const previewPrincipalReturn =
    settlingCycle?.capitalPocketId && settleApplyPockets
      ? Math.min(previewSoldRev, previewInvested)
      : 0;
  const previewNetCashProfit = previewSoldRev - previewInvested;
  const previewTotalEconomicProfit = previewSoldRev + previewKeptVal - previewInvested;

  return (
    <div className="container-fluid px-0" style={{ maxWidth: '1440px' }}>
      {/* Island KPI Header */}
      <section className="metis-card p-3 mb-3">
        <div className="d-flex flex-wrap align-items-start justify-content-between gap-3">
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
              <span className="gold-coin-icon" style={{ color: '#22c55e' }}>
                <i className="bi bi-flower1" />
              </span>
              <div>
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <h1 className="h5 mb-0 fw-bold">Island Farming</h1>
                  <span className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle">
                    <i className="bi bi-geo-alt-fill me-1" />
                    {data?.settings.islandCity ?? 'Bridgewatch'}
                  </span>
                  <span className="badge text-bg-secondary bg-opacity-10 text-body-secondary border">
                    {data?.stats.activePlotsCount ?? 0} / {data?.settings.maxPlots ?? 16} Plots Active
                  </span>
                  {data?.settings.discordHarvestPing && (
                    <span
                      className="badge text-bg-primary bg-opacity-10 text-primary border border-primary-subtle"
                      title="22-hour Discord harvest @mention ping enabled"
                    >
                      <i className="bi bi-discord me-1" />
                      22h Ping On
                    </span>
                  )}
                </div>
                <div className="text-body-secondary small mt-1">
                  Track 22-hour herb &amp; crop cycles, auto-return seed capital to Virtual Pockets, and split net harvest profits
                </div>
              </div>
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-success d-inline-flex align-items-center gap-1"
              onClick={() => openPlantDrawer()}
            >
              <i className="bi bi-plus-lg" />
              <span>Plant Batch</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={openSettingsDrawer}
            >
              <i className="bi bi-sliders" />
              <span>Island &amp; Split Settings</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
              onClick={onNavigatePockets}
            >
              <i className="bi bi-safe2" />
              <span>Virtual Pockets</span>
            </button>
          </div>
        </div>

        {/* 4 Farming Financial Stat Chips */}
        <div className="row g-2 mt-2">
          <div className="col-6 col-lg-3">
            <div className="stat-chip w-100 h-100">
              <div className="stat-label">Linked Capital Pocket</div>
              <div className="stat-value font-mono fs-6">
                {linkedCapPocket ? `${fmt(linkedCapPocket.balance)} Silver` : 'Not linked'}
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                {linkedCapPocket ? linkedCapPocket.name : 'Select in Island Settings'}
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div className="stat-chip w-100 h-100">
              <div className="stat-label">In-Crop Escrow (Growing)</div>
              <div className="stat-value font-mono fs-6 text-warning">
                {fmt(data?.stats.activeCropEscrowSilver)} Silver
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                Seed capital currently planted in soil
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div
              className="stat-chip w-100 h-100"
              style={{
                backgroundColor:
                  (data?.stats.totalCashProfitSilver ?? 0) >= 0
                    ? 'var(--bullish-soft)'
                    : 'var(--bearish-soft)',
              }}
            >
              <div className="stat-label">Cumulative Cash Profit</div>
              <div
                className="stat-value font-mono fs-6"
                style={{
                  color:
                    (data?.stats.totalCashProfitSilver ?? 0) >= 0
                      ? 'var(--bullish)'
                      : 'var(--bearish)',
                }}
              >
                {(data?.stats.totalCashProfitSilver ?? 0) > 0 ? '+' : ''}
                {fmt(data?.stats.totalCashProfitSilver)} Silver
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                Verified net Silver profit after seed recovery
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div className="stat-chip w-100 h-100">
              <div className="stat-label">Kept Crafting / Potion Stock</div>
              <div className="stat-value font-mono fs-6 text-info">
                {fmt(data?.stats.keptStockValueSilver)} Silver
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                Est. market value of herbs/crops kept to craft
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Delta Strip inside Farming Page */}
      <section className="metis-card p-2 px-3 mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
        {!data?.deltaSession ? (
          <>
            <span className="small text-body-secondary">
              <i className="bi bi-lightning-charge-fill text-warning me-1" />
              Buying seeds or claiming sold crops in-game? Start an <strong>Auto-Delta Session</strong> to capture exact Silver spent/earned via Watcher v2.0.
            </span>
            <button
              type="button"
              className="btn btn-sm btn-outline-warning py-0 px-2"
              style={{ fontSize: '0.75rem' }}
              onClick={() =>
                void startAutoDeltaSession(server).then(() => loadOverview(undefined, true))
              }
            >
              Start Auto-Delta
            </button>
          </>
        ) : (
          <>
            <div className="d-flex flex-wrap align-items-center gap-3 small">
              <span className="badge text-bg-warning text-dark">AUTO-DELTA ACTIVE</span>
              <span className="text-body-secondary">
                Start: <strong className="font-mono text-body">{fmt(data.deltaSession.startSilver)}</strong>
              </span>
              <span className="text-body-secondary">
                Live: <strong className="font-mono text-body">{fmt(data.deltaSession.currentSilver)}</strong>
              </span>
              <span>
                Delta:{' '}
                <strong
                  className="font-mono"
                  style={{
                    color:
                      data.deltaSession.deltaSilver >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                  }}
                >
                  {data.deltaSession.deltaSilver > 0 ? '+' : ''}
                  {fmt(data.deltaSession.deltaSilver)} Silver
                </strong>
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary py-0 px-2"
              style={{ fontSize: '0.74rem' }}
              onClick={() =>
                void cancelAutoDeltaSession(server).then(() => loadOverview(undefined, true))
              }
            >
              Cancel Session
            </button>
          </>
        )}
      </section>

      {error && (
        <div className="alert alert-danger py-2 px-3 small mb-3 d-flex align-items-center justify-content-between">
          <span>
            <i className="bi bi-exclamation-triangle-fill me-2" />
            {error}
          </span>
          <button type="button" className="btn-close btn-sm" onClick={() => setError(null)} />
        </div>
      )}

      {notice && (
        <div className="alert alert-success py-2 px-3 small mb-3 d-flex align-items-center justify-content-between">
          <span>
            <i className="bi bi-check-circle-fill me-2" />
            {notice}
          </span>
          <button type="button" className="btn-close btn-sm" onClick={() => setNotice(null)} />
        </div>
      )}

      {/* Drawer 1: Island & Profit Splitter Settings */}
      {showSettings && data && (
        <section className="metis-card p-3 mb-3 border" style={{ borderColor: 'var(--bs-primary)' }}>
          <form onSubmit={(e) => void handleSubmitSettings(e)}>
            <div className="d-flex align-items-center justify-content-between mb-3">
              <h2 className="h6 mb-0 fw-bold">
                <i className="bi bi-sliders text-primary me-2" />
                Island Farming &amp; Profit Splitter Settings
              </h2>
              <button type="button" className="btn-close btn-sm" onClick={() => setShowSettings(false)} />
            </div>

            <div className="row g-3 mb-3">
              <div className="col-md-3">
                <label className="form-label small text-body-secondary mb-1">Island City</label>
                <select
                  className="form-select form-select-sm"
                  value={setCity}
                  onChange={(e) => setSetCity(e.target.value as IslandCityId)}
                >
                  {data.cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-2">
                <label className="form-label small text-body-secondary mb-1">Max Plots</label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={1}
                  max={200}
                  value={setMaxPlots}
                  onChange={(e) => setSetMaxPlots(e.target.value)}
                />
              </div>

              <div className="col-md-4">
                <label className="form-label small text-body-secondary mb-1">
                  Default Seed Capital Pocket
                </label>
                <select
                  className="form-select form-select-sm"
                  value={setCapPocketId}
                  onChange={(e) => setSetCapPocketId(e.target.value)}
                >
                  <option value="">None (Do not deduct pocket)</option>
                  {data.pockets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({fmt(p.balance)} Silver)
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-3 d-flex flex-column justify-content-end gap-1">
                <div className="form-check form-switch">
                  <input
                    id="premSwitch"
                    className="form-check-input"
                    type="checkbox"
                    checked={setIsPremium}
                    onChange={(e) => setSetIsPremium(e.target.checked)}
                  />
                  <label htmlFor="premSwitch" className="form-check-label small">
                    Active Premium (22h grow &amp; 2x yield)
                  </label>
                </div>
                <div className="form-check form-switch">
                  <input
                    id="discordHarvestSwitch"
                    className="form-check-input"
                    type="checkbox"
                    checked={setDiscordPing}
                    onChange={(e) => setSetDiscordPing(e.target.checked)}
                  />
                  <label htmlFor="discordHarvestSwitch" className="form-check-label small">
                    22h Discord Harvest @Mention Ping
                  </label>
                </div>
              </div>
            </div>

            {/* Profit Splitter Rules */}
            <div className="p-2 rounded-2 border mb-3" style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-sunken)' }}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div>
                  <span className="small fw-semibold">Automatic Profit Splitter (Net Cash Profit &gt; 0)</span>
                  <div className="text-body-secondary" style={{ fontSize: '0.72rem' }}>
                    Seed principal always returns to your Capital Pocket first. Configure how net cash profit is split across pockets (any remaining % stays in Personal Cash / ready to buy Gold).
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary py-0 px-2"
                  style={{ fontSize: '0.73rem' }}
                  onClick={() =>
                    setSetSplits((prev) => [
                      ...prev,
                      { pocketId: data.pockets[0]?.id ?? '', percent: 20 },
                    ])
                  }
                >
                  + Add Split Rule
                </button>
              </div>

              {setSplits.map((sp, idx) => (
                <div key={idx} className="row g-2 align-items-center mb-1">
                  <div className="col-sm-6">
                    <select
                      className="form-select form-select-sm"
                      value={sp.pocketId}
                      onChange={(e) =>
                        setSetSplits((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, pocketId: e.target.value } : item
                          )
                        )
                      }
                    >
                      {data.pockets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-sm-4">
                    <div className="input-group input-group-sm">
                      <input
                        type="number"
                        className="form-control font-mono"
                        min={1}
                        max={100}
                        value={sp.percent}
                        onChange={(e) =>
                          setSetSplits((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, percent: Number(e.target.value) } : item
                            )
                          )
                        }
                      />
                      <span className="input-group-text">%</span>
                    </div>
                  </div>
                  <div className="col-sm-2 text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger py-0 px-2"
                      onClick={() => setSetSplits((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <i className="bi bi-trash" />
                    </button>
                  </div>
                </div>
              ))}
              <div className="small text-body-secondary mt-1">
                Total allocated:{' '}
                <strong className="font-mono">
                  {setSplits.reduce((a, b) => a + (Number(b.percent) || 0), 0)}%
                </strong>{' '}
                (Remainder stays in Unallocated Personal Cash)
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setShowSettings(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Drawer 2: Plant New Batch */}
      {showPlantForm && data && (
        <section className="metis-card p-3 mb-3 border" style={{ borderColor: 'var(--bullish)' }}>
          <form onSubmit={(e) => void handleSubmitPlant(e)}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <h2 className="h6 mb-0 fw-bold">
                <i className="bi bi-flower1 text-success me-2" />
                Plant New Batch ({data.settings.islandCity})
              </h2>
              <button type="button" className="btn-close btn-sm" onClick={() => setShowPlantForm(false)} />
            </div>

            <div className="row g-2 mb-3">
              <div className="col-md-4">
                <label className="form-label small text-body-secondary mb-1">Crop / Herb</label>
                <select
                  className="form-select form-select-sm"
                  value={plantCropId}
                  onChange={(e) => handlePlantCropChange(e.target.value, plantPlots)}
                >
                  {data.market.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      T{item.tier} {item.name} ({item.category === 'herb' ? 'Herb' : 'Crop'})
                      {item.hasCityBonus ? ` ★ +10% ${data.settings.islandCity}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-6 col-md-2">
                <label className="form-label small text-body-secondary mb-1">Plots (×9 spots)</label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={1}
                  max={200}
                  value={plantPlots}
                  onChange={(e) => handlePlantCropChange(plantCropId, e.target.value)}
                  required
                />
              </div>

              <div className="col-6 col-md-2">
                <label className="form-label small text-body-secondary mb-1">
                  New Seeds Bought
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={plantSeedsBought}
                  onChange={(e) => handlePlantCropChange(plantCropId, plantPlots, e.target.value)}
                />
              </div>

              <div className="col-md-4">
                <label className="form-label small text-body-secondary mb-1 d-flex justify-content-between">
                  <span>Total Seed Cost (Silver)</span>
                  {data.deltaSession && data.deltaSession.deltaSilver < 0 && (
                    <button
                      type="button"
                      className="btn btn-link p-0 text-warning text-decoration-none"
                      style={{ fontSize: '0.7rem' }}
                      onClick={() => {
                        setPlantSeedCost(String(Math.abs(data.deltaSession!.deltaSilver)));
                        setPlantUsedAutoDelta(true);
                      }}
                    >
                      Use Auto-Delta ({fmt(Math.abs(data.deltaSession.deltaSilver))})
                    </button>
                  )}
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={plantSeedCost}
                  onChange={(e) => setPlantSeedCost(e.target.value)}
                />
              </div>

              <div className="col-md-4">
                <label className="form-label small text-body-secondary mb-1">
                  Deduct Capital From Pocket
                </label>
                <select
                  className="form-select form-select-sm"
                  value={plantPocketId}
                  onChange={(e) => setPlantPocketId(e.target.value)}
                >
                  <option value="">Do not deduct from Virtual Pocket</option>
                  {data.pockets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Avail: {fmt(p.balance)} Silver)
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-3 d-flex align-items-end pb-1">
                <div className="form-check form-switch">
                  <input
                    id="plantFocusSwitch"
                    className="form-check-input"
                    type="checkbox"
                    checked={plantUseFocus}
                    onChange={(e) => setPlantUseFocus(e.target.checked)}
                  />
                  <label htmlFor="plantFocusSwitch" className="form-check-label small">
                    Watered with Focus
                  </label>
                </div>
              </div>

              <div className="col-md-5">
                <label className="form-label small text-body-secondary mb-1">Optional Note</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="e.g. East plots 1-8"
                  maxLength={120}
                  value={plantNote}
                  onChange={(e) => setPlantNote(e.target.value)}
                />
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setShowPlantForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-sm btn-success" disabled={submitting}>
                {submitting ? 'Planting...' : `Start ${data.settings.isPremium ? '22h' : '44h'} Grow Cycle`}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Drawer 3: Harvest & Settle (Mixed Raw Market Sale + Kept for Crafting/Potions) */}
      {settlingCycle && data && (
        <section className="metis-card p-3 mb-3 border" style={{ borderColor: 'var(--bs-info)' }}>
          <form onSubmit={(e) => void handleSubmitSettle(e)}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <h2 className="h6 mb-0 fw-bold">
                <i className="bi bi-basket2-fill text-info me-2" />
                Harvest &amp; Settle — {settlingCycle.plotCount} Plot(s){' '}
                {catalogById.get(settlingCycle.cropId)?.name ?? settlingCycle.cropId}
              </h2>
              <button type="button" className="btn-close btn-sm" onClick={() => setSettlingCycle(null)} />
            </div>

            <div className="row g-2 mb-3">
              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1">Total Harvested Qty</label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={settleHarvestQty}
                  onChange={(e) => {
                    setSettleHarvestQty(e.target.value);
                    setSettleSoldQty(e.target.value);
                  }}
                  required
                />
              </div>

              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1">Seeds Returned</label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={settleSeedReturned}
                  onChange={(e) => setSettleSeedReturned(e.target.value)}
                />
              </div>

              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1">
                  Qty Sold Raw at Market
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  max={previewTotalHarvest}
                  value={settleSoldQty}
                  onChange={(e) => setSettleSoldQty(e.target.value)}
                />
              </div>

              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1 d-flex justify-content-between">
                  <span>Net Silver Received</span>
                  {data.deltaSession && data.deltaSession.deltaSilver > 0 && (
                    <button
                      type="button"
                      className="btn btn-link p-0 text-success text-decoration-none"
                      style={{ fontSize: '0.7rem' }}
                      onClick={() => {
                        setSettleSoldRevenue(String(data.deltaSession!.deltaSilver));
                        setSettleUsedAutoDelta(true);
                      }}
                    >
                      Auto-Delta (+{fmt(data.deltaSession.deltaSilver)})
                    </button>
                  )}
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={settleSoldRevenue}
                  onChange={(e) => setSettleSoldRevenue(e.target.value)}
                />
              </div>

              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1">
                  Qty Kept for Crafting / Food
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  value={previewKeptQty}
                  readOnly
                />
              </div>

              <div className="col-6 col-md-3">
                <label className="form-label small text-body-secondary mb-1">
                  Est. Unit Value of Kept Stock
                </label>
                <input
                  type="number"
                  className="form-control form-control-sm font-mono"
                  min={0}
                  value={settleKeptUnitPrice}
                  onChange={(e) => setSettleKeptUnitPrice(e.target.value)}
                />
              </div>

              <div className="col-md-6">
                <label className="form-label small text-body-secondary mb-1">Settlement Note</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="e.g. Sold 400 raw, kept 313 for Gigantify Potions"
                  maxLength={140}
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                />
              </div>
            </div>

            {/* Live Accounting & Profit Splitter Preview */}
            <div
              className="p-2 rounded-2 border mb-3"
              style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-sunken)' }}
            >
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-1">
                <span className="small fw-semibold">Pocket Settlement Preview</span>
                <div className="form-check form-switch mb-0">
                  <input
                    id="applyPocketSettleSwitch"
                    className="form-check-input"
                    type="checkbox"
                    checked={settleApplyPockets}
                    onChange={(e) => setSettleApplyPockets(e.target.checked)}
                  />
                  <label htmlFor="applyPocketSettleSwitch" className="form-check-label small">
                    Auto-return principal &amp; split net cash profit to Virtual Pockets
                  </label>
                </div>
              </div>

              <div className="d-flex flex-wrap gap-3 small font-mono">
                <span>
                  Seed Cost: <strong>{fmt(previewInvested)}</strong>
                </span>
                <span className="text-primary">
                  Modal Balik: <strong>+{fmt(previewPrincipalReturn)}</strong>
                </span>
                <span
                  style={{
                    color: previewNetCashProfit >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                  }}
                >
                  Net Cash Profit:{' '}
                  <strong>
                    {previewNetCashProfit > 0 ? '+' : ''}
                    {fmt(previewNetCashProfit)}
                  </strong>
                </span>
                {previewKeptQty > 0 && (
                  <span className="text-info">
                    Kept Stock Value: <strong>~{fmt(previewKeptVal)}</strong> (Total Econ P/L:{' '}
                    {previewTotalEconomicProfit >= 0 ? '+' : ''}
                    {fmt(previewTotalEconomicProfit)})
                  </span>
                )}
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setSettlingCycle(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
                {submitting ? 'Settling...' : 'Confirm Harvest & Settle'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Active Growing Batches */}
      <section className="metis-card p-3 mb-3">
        <div className="d-flex align-items-center justify-content-between mb-2">
          <h2 className="h6 mb-0 fw-bold">
            <i className="bi bi-hourglass-split text-warning me-2" />
            Active Growing Plots ({activeCycles.length})
          </h2>
          {loading && <div className="spinner-border spinner-border-sm text-primary" />}
        </div>

        {activeCycles.length === 0 ? (
          <div
            className="text-center py-4 text-body-secondary small border rounded-2"
            style={{ borderColor: 'var(--hairline)' }}
          >
            No active crops or herbs growing right now. Click <strong>+ Plant Batch</strong> above or{' '}
            <strong>Plant</strong> on any row in the {data?.settings.islandCity ?? 'Bridgewatch'} Market table below!
          </div>
        ) : (
          <div className="row g-2">
            {activeCycles.map((c) => {
              const spec = catalogById.get(c.cropId);
              const cd = formatCountdown(c.harvestReadyAt, nowSec);
              const totalDur = Math.max(1, c.harvestReadyAt - c.plantedAt);
              const progressPct = Math.min(
                100,
                Math.max(0, Math.round(((nowSec - c.plantedAt) / totalDur) * 100))
              );
              const invested = c.seedCostSilver + c.extraCostSilver;

              return (
                <div key={c.id} className="col-md-6">
                  <div
                    className="p-3 rounded-2 border h-100 d-flex flex-column justify-content-between"
                    style={{
                      borderColor: cd.ready ? 'rgba(34,197,94,0.5)' : 'var(--hairline)',
                      backgroundColor: cd.ready ? 'var(--bullish-soft)' : 'var(--surface-sunken)',
                    }}
                  >
                    <div>
                      <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                        <div className="fw-bold">
                          {spec ? `T${spec.tier} ${spec.name}` : c.cropId}{' '}
                          <span className="badge text-bg-secondary ms-1">
                            {c.plotCount} Plot(s) • {c.seedsPlanted} spots
                          </span>
                          {c.useFocus && (
                            <span className="badge text-bg-info ms-1">Focus</span>
                          )}
                        </div>
                        <span
                          className={`badge font-mono ${cd.ready ? 'text-bg-success' : 'text-bg-warning text-dark'}`}
                        >
                          {cd.text}
                        </span>
                      </div>

                      <div className="progress my-2" style={{ height: '6px' }}>
                        <div
                          className={`progress-bar ${cd.ready ? 'bg-success' : 'bg-primary'}`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      <div className="d-flex flex-wrap justify-content-between small text-body-secondary">
                        <span>
                          Escrow Capital:{' '}
                          <strong className="font-mono text-body">{fmt(invested)} Silver</strong>
                        </span>
                        <span>Ready: {formatDate(c.harvestReadyAt)}</span>
                      </div>
                      {c.note && <div className="small text-body-secondary mt-1">{c.note}</div>}
                    </div>

                    <div className="d-flex align-items-center justify-content-between gap-2 mt-3">
                      <button
                        type="button"
                        className={`btn btn-sm ${cd.ready ? 'btn-success' : 'btn-outline-primary'} flex-grow-1`}
                        onClick={() => openSettleDrawer(c)}
                      >
                        <i className="bi bi-basket2 me-1" />
                        Harvest &amp; Settle
                      </button>

                      {confirmDeleteId === c.id ? (
                        <span className="d-inline-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={submitting}
                            onClick={() => void handleDeleteCycle(c.id)}
                          >
                            Refund &amp; Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          title="Cancel cycle & refund capital pocket"
                          onClick={() => setConfirmDeleteId(c.id)}
                        >
                          <i className="bi bi-trash" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* City Crop & Herb Market Reference Table (AODP) */}
      <section className="metis-card p-3 mb-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h2 className="h6 mb-0 fw-bold">
              <i className="bi bi-shop text-primary me-2" />
              {data?.market.city ?? 'Bridgewatch'} Crop &amp; Herb Market Yields (AODP)
            </h2>
            <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
              Highlights <strong>★ +10% Local City Yield Bonus</strong> • Compares Market vs NPC seed cost &amp; net profit per 9-spot plot after tax
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            <div className="pill-group" role="group">
              {(['all', 'herb', 'crop'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`pill-btn ${catFilter === f ? 'active' : ''}`}
                  onClick={() => setCatFilter(f)}
                >
                  {f === 'all' ? 'All (15)' : f === 'herb' ? 'Herbs (7)' : 'Crops (8)'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              disabled={refreshingPrices}
              onClick={() => void handleRefreshPrices()}
            >
              <i className={`bi bi-arrow-clockwise me-1 ${refreshingPrices ? 'spin' : ''}`} />
              {refreshingPrices ? 'Sync...' : 'Refresh AODP'}
            </button>
          </div>
        </div>

        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr className="text-body-secondary">
                <th>Crop / Herb</th>
                <th>Used For (Crafting / Food)</th>
                <th className="text-end">Seed Cost</th>
                <th className="text-end">Harvest Price</th>
                <th className="text-end">Est. / Plot (No Focus)</th>
                <th className="text-end">Est. / Plot (Focus)</th>
                <th className="text-end" />
              </tr>
            </thead>
            <tbody>
              {marketItems.map((item) => (
                <tr key={item.id}>
                  <td className="text-nowrap">
                    <span className="badge text-bg-secondary me-1">T{item.tier}</span>
                    <strong>{item.name}</strong>
                    {item.hasCityBonus && (
                      <span
                        className="badge text-bg-warning text-dark ms-2"
                        title={`+10% harvest yield bonus on ${data?.market.city} islands`}
                      >
                        ★ +10% Bonus
                      </span>
                    )}
                  </td>
                  <td className="text-body-secondary small">{item.usedFor}</td>
                  <td className="text-end font-mono text-nowrap">
                    {fmt(item.effectiveSeedUnitCost)}{' '}
                    <span className="text-body-secondary" style={{ fontSize: '0.68rem' }}>
                      ({item.seedSource.toUpperCase()})
                    </span>
                  </td>
                  <td className="text-end font-mono text-nowrap">
                    {item.cropSellMin > 0
                      ? fmt(item.cropSellMin)
                      : item.cropBuyMax > 0
                        ? `${fmt(item.cropBuyMax)} (Bid)`
                        : '—'}
                  </td>
                  <td
                    className="text-end font-mono fw-semibold text-nowrap"
                    style={{
                      color:
                        item.estProfitPerPlotNoFocus === null
                          ? 'var(--ink-muted)'
                          : item.estProfitPerPlotNoFocus >= 0
                            ? 'var(--bullish)'
                            : 'var(--bearish)',
                    }}
                  >
                    {item.estProfitPerPlotNoFocus === null
                      ? 'No AODP'
                      : `${item.estProfitPerPlotNoFocus > 0 ? '+' : ''}${fmt(item.estProfitPerPlotNoFocus)}`}
                  </td>
                  <td
                    className="text-end font-mono fw-semibold text-nowrap"
                    style={{
                      color:
                        item.estProfitPerPlotFocus === null
                          ? 'var(--ink-muted)'
                          : item.estProfitPerPlotFocus >= 0
                            ? 'var(--bullish)'
                            : 'var(--bearish)',
                    }}
                  >
                    {item.estProfitPerPlotFocus === null
                      ? 'No AODP'
                      : `${item.estProfitPerPlotFocus > 0 ? '+' : ''}${fmt(item.estProfitPerPlotFocus)}`}
                  </td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success py-0 px-2"
                      style={{ fontSize: '0.73rem' }}
                      onClick={() => openPlantDrawer({ cropId: item.id })}
                    >
                      Plant
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Settled Harvest History + 1-Click Replant */}
      <section className="metis-card p-3">
        <h2 className="h6 mb-2 fw-bold">
          <i className="bi bi-journal-check text-success me-2" />
          Settled Harvest History ({settledCycles.length})
        </h2>

        {settledCycles.length === 0 ? (
          <div
            className="text-center py-3 text-body-secondary small border rounded-2"
            style={{ borderColor: 'var(--hairline)' }}
          >
            No settled harvests yet. Once your active plots finish growing, settle them to track net cash profit &amp; crafting stock!
          </div>
        ) : (
          <div className="table-responsive" style={{ maxHeight: '340px' }}>
            <table className="table table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr className="text-body-secondary">
                  <th>Settled</th>
                  <th>Crop / Plots</th>
                  <th className="text-end">Seed Cost</th>
                  <th className="text-end">Sold Revenue</th>
                  <th className="text-end">Net Cash P/L</th>
                  <th className="text-end">Kept Stock</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {settledCycles.map((c) => {
                  const spec = catalogById.get(c.cropId);
                  const seedsShortfall = Math.max(0, c.plotCount * 9 - c.seedReturned);
                  return (
                    <tr key={c.id}>
                      <td className="text-body-secondary text-nowrap">
                        {formatDate(c.settledAt ?? c.plantedAt)}
                      </td>
                      <td>
                        <div className="fw-semibold">
                          {spec ? `T${spec.tier} ${spec.name}` : c.cropId} ({c.plotCount}p)
                        </div>
                        {c.note && (
                          <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                            {c.note}
                          </div>
                        )}
                      </td>
                      <td className="text-end font-mono">
                        {fmt(c.seedCostSilver + c.extraCostSilver)}
                      </td>
                      <td className="text-end font-mono">
                        {fmt(c.soldRevenueSilver)}{' '}
                        <span className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                          ({c.soldQty})
                        </span>
                      </td>
                      <td
                        className="text-end font-mono fw-semibold"
                        style={{
                          color:
                            c.netCashProfitSilver >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                        }}
                      >
                        {c.netCashProfitSilver > 0 ? '+' : ''}
                        {fmt(c.netCashProfitSilver)}
                      </td>
                      <td className="text-end font-mono text-info">
                        {c.keptQty > 0 ? `${c.keptQty} (~${fmt(c.keptEstValueSilver)})` : '—'}
                      </td>
                      <td className="text-end text-nowrap">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success py-0 px-2 me-1"
                          style={{ fontSize: '0.72rem' }}
                          title={`Replant ${c.plotCount} plots (need ${seedsShortfall} new seeds after ${c.seedReturned} returned)`}
                          onClick={() =>
                            openPlantDrawer({
                              cropId: c.cropId,
                              plots: c.plotCount,
                              seedsToBuy: seedsShortfall,
                            })
                          }
                        >
                          Replant ({seedsShortfall} seeds)
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
