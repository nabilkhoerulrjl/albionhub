import { useCallback, useEffect, useState } from 'react';
import { GoldChart } from '../components/GoldChart';
import { GoldTickerHeader } from '../components/GoldTickerHeader';
import { PriceAlertsPanel } from '../components/PriceAlertsPanel';
import { ProfitCalculatorCard } from '../components/ProfitCalculatorCard';
import { QuickUpdateModal } from '../components/QuickUpdateModal';
import { TradeJournalCard } from '../components/TradeJournalCard';
import {
  createGoldTrade,
  createPriceAlert,
  deleteGoldTrade,
  deletePriceAlert,
  fetchGoldChart,
  fetchGoldTrades,
  fetchPriceAlerts,
  rearmPriceAlert,
  subscribeGoldStream,
  triggerManualGoldSync,
} from '../services/goldApi';
import {
  DEFAULT_INTERVAL_BY_TIMEFRAME,
  type AlbionServerId,
  type AlertDirection,
  type CandleIntervalId,
  type ChartMode,
  type GoldChartResponse,
  type GoldTrade,
  type PortfolioSummary,
  type PriceAlert,
  type SyncState,
  type ThemeMode,
  type TimeframeId,
  type TradeSide,
  type UserWallet,
} from '../types/gold';

interface GoldMarketPageProps {
  server: AlbionServerId;
  theme: ThemeMode;
  onSseConnectionChange: (connected: boolean) => void;
}

export function GoldMarketPage({
  server,
  theme,
  onSseConnectionChange,
}: GoldMarketPageProps) {
  const [timeframe, setTimeframe] = useState<TimeframeId>('1D');
  const [interval, setInterval] = useState<CandleIntervalId>('1h');
  const [chartMode, setChartMode] = useState<ChartMode>('baseline');

  const [data, setData] = useState<GoldChartResponse | null>(null);
  const [syncState, setSyncState] = useState<SyncState | null>(null);
  const [wallet, setWallet] = useState<UserWallet | null>(null);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [trades, setTrades] = useState<GoldTrade[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [alertBanner, setAlertBanner] = useState<string | null>(null);
  const [agentModalOpen, setAgentModalOpen] = useState(false);

  const loadChart = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await fetchGoldChart(server, timeframe, interval, signal);
        setData(res);
        setSyncState(res.syncState);
        setWallet(res.wallet);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load Gold chart data.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [server, timeframe, interval]
  );

  const loadAlerts = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const list = await fetchPriceAlerts(server, signal);
        setAlerts(list);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    },
    [server]
  );

  const loadTrades = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetchGoldTrades(server, signal);
        setTrades(res.trades);
        setPortfolio(res.portfolio);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    },
    [server]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadChart(controller.signal, false);
    return () => controller.abort();
  }, [loadChart]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAlerts(controller.signal);
    void loadTrades(controller.signal);
    return () => controller.abort();
  }, [loadAlerts, loadTrades]);

  // Subscribe to SSE live updates & server-side alert triggers
  useEffect(() => {
    const unsubscribe = subscribeGoldStream(server, {
      onConnectionChange: onSseConnectionChange,
      onConnected: (state) => {
        setSyncState(state);
      },
      onStatus: (state) => {
        setSyncState(state);
      },
      onUpdate: ({ syncState: nextState }) => {
        setSyncState(nextState);
        void loadChart(undefined, true);
        void loadTrades();
      },
      onWalletUpdate: (nextWallet) => {
        setWallet(nextWallet);
        void loadChart(undefined, true);
      },
      onAlertTriggered: ({ currentPrice, alert }) => {
        const label =
          alert.direction === 'below'
            ? `Buy Target Hit! 1 Gold = ${currentPrice.toLocaleString('en-US')} Silver (≤ ${alert.targetPrice.toLocaleString('en-US')})`
            : `Sell Target Hit! 1 Gold = ${currentPrice.toLocaleString('en-US')} Silver (≥ ${alert.targetPrice.toLocaleString('en-US')})`;

        setAlertBanner(alert.note ? `${label} — ${alert.note}` : label);
        void loadAlerts();

        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('AlbionHub Gold Alert', {
            body: alert.note ? `${label} — ${alert.note}` : label,
          });
        }
      },
    });

    return () => {
      unsubscribe();
      onSseConnectionChange(false);
    };
  }, [server, loadChart, loadAlerts, loadTrades, onSseConnectionChange]);

  const handleTimeframeChange = (nextTf: TimeframeId) => {
    setTimeframe(nextTf);
    setInterval(DEFAULT_INTERVAL_BY_TIMEFRAME[nextTf]);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    setRefreshNotice(null);
    try {
      const res = await triggerManualGoldSync(server);
      if (!res.ok) {
        setRefreshNotice(res.message ?? 'Refresh throttled, please try again shortly.');
      } else {
        setRefreshNotice(`Synced ${res.inserted ?? 0} latest records from AODP.`);
        await Promise.all([loadChart(undefined, true), loadAlerts(), loadTrades()]);
      }
    } catch {
      setRefreshNotice('Could not reach backend sync endpoint.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreateAlert = async (input: {
    direction: AlertDirection;
    targetPrice: number;
    note?: string;
    webhookUrl?: string;
  }) => {
    await createPriceAlert({ server, ...input });
    await loadAlerts();
  };

  const handleRearmAlert = async (id: string) => {
    await rearmPriceAlert(id);
    await loadAlerts();
  };

  const handleDeleteAlert = async (id: string) => {
    await deletePriceAlert(id);
    await loadAlerts();
  };

  const handleAddTrade = async (input: {
    side: TradeSide;
    goldAmount: number;
    pricePerGold: number;
    note?: string;
  }) => {
    await createGoldTrade({ server, ...input });
    await loadTrades();
  };

  const handleDeleteTrade = async (id: string) => {
    await deleteGoldTrade(id);
    await loadTrades();
  };

  const oldestDateLabel = syncState?.oldestTimestamp
    ? new Date(syncState.oldestTimestamp * 1000).toLocaleDateString('en-US', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const currentPrice = data?.summary.currentPrice ?? null;

  return (
    <div className="container-fluid px-0" style={{ maxWidth: '1440px' }}>
      {alertBanner && (
        <div className="alert alert-warning d-flex align-items-center justify-content-between py-2 mb-3">
          <span>
            <i className="bi bi-bell-fill me-2" />
            <strong>{alertBanner}</strong>
          </span>
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="Dismiss alert"
            onClick={() => setAlertBanner(null)}
          />
        </div>
      )}

      {error && (
        <div className="alert alert-danger d-flex align-items-center justify-content-between py-2 mb-3">
          <span>
            <i className="bi bi-exclamation-triangle-fill me-2" />
            {error}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger"
            onClick={() => void loadChart(undefined, false)}
          >
            Retry
          </button>
        </div>
      )}

      {syncState?.backfillInProgress && (
        <div className="alert alert-primary d-flex align-items-center gap-2 py-2 mb-3 small">
          <div className="spinner-border spinner-border-sm" role="status" />
          <span>
            Backfilling 1-year Gold history from Albion Online Data Project in the background... (
            <strong>{syncState.totalRecords.toLocaleString('en-US')}</strong> records stored so far)
          </span>
        </div>
      )}

      <GoldTickerHeader
        serverInfo={data?.serverInfo ?? null}
        summary={data?.summary ?? null}
        wallet={wallet}
        timeframe={timeframe}
        refreshing={refreshing}
        refreshNotice={refreshNotice}
        onManualRefresh={() => void handleManualRefresh()}
        onOpenQuickUpdate={() => setAgentModalOpen(true)}
      />

      <GoldChart
        candles={data?.candles ?? []}
        line={data?.line ?? []}
        rawLine={data?.rawLine ?? []}
        sma7d={data?.sma7d ?? []}
        sma14d={data?.sma14d ?? []}
        sma30d={data?.sma30d ?? []}
        activeAlerts={alerts}
        basePrice={data?.summary.previousPrice ?? null}
        timeframe={timeframe}
        interval={interval}
        chartMode={chartMode}
        theme={theme}
        loading={loading}
        onTimeframeChange={handleTimeframeChange}
        onIntervalChange={setInterval}
        onChartModeChange={setChartMode}
      />

      {/* Trading & Investment Tools Row */}
      <div className="row g-3 mt-1">
        <div className="col-lg-5">
          <ProfitCalculatorCard
            currentPrice={currentPrice}
            calibratedSpreadSilver={data?.summary.spreadSilver ?? null}
            onQuickLogBuy={(goldAmount, pricePerGold, note) =>
              handleAddTrade({ side: 'buy', goldAmount, pricePerGold, note })
            }
          />
          <PriceAlertsPanel
            server={server}
            currentPrice={currentPrice}
            alerts={alerts}
            onCreateAlert={handleCreateAlert}
            onRearmAlert={handleRearmAlert}
            onDeleteAlert={handleDeleteAlert}
          />
        </div>
        <div className="col-lg-7">
          <TradeJournalCard
            currentPrice={currentPrice}
            portfolio={portfolio}
            trades={trades}
            onAddTrade={handleAddTrade}
            onDeleteTrade={handleDeleteTrade}
          />
        </div>
      </div>

      <QuickUpdateModal
        open={agentModalOpen}
        server={server}
        serverLabel={data?.serverInfo.label ?? server}
        currentPrice={currentPrice}
        calibration={data?.calibration ?? null}
        wallet={wallet}
        onClose={() => setAgentModalOpen(false)}
        onSaved={() => void loadChart(undefined, true)}
      />

      <footer
        className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3 px-1 text-body-secondary"
        style={{ fontSize: '0.76rem' }}
      >
        <div>
          SQLite Archive:{' '}
          <strong className="font-mono">
            {(syncState?.totalRecords ?? 0).toLocaleString('en-US')}
          </strong>{' '}
          snapshots
          {oldestDateLabel ? ` (since ${oldestDateLabel})` : ''}
        </div>
        <div>
          Scroll to zoom • Drag to pan • Auto-syncs every 5 minutes via AODP
        </div>
      </footer>
    </div>
  );
}
