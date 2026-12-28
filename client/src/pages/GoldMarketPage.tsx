import { useCallback, useEffect, useState } from 'react';
import { GoldChart } from '../components/GoldChart';
import { GoldSeoFaqSection } from '../components/GoldSeoFaqSection';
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
  updateGoldTrade,
  updatePriceAlert,
} from '../services/goldApi';
import {
  DEFAULT_INTERVAL_BY_TIMEFRAME,
  type AlbionServerId,
  type AlertDirection,
  type AuthUser,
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
  user: AuthUser | null;
  onRequireAuth: () => void;
  onSseConnectionChange: (connected: boolean) => void;
}

export function GoldMarketPage({
  server,
  theme,
  user,
  onRequireAuth,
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
      if (!user) {
        setAlerts([]);
        return;
      }
      try {
        const list = await fetchPriceAlerts(server, signal);
        setAlerts(list);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    },
    [server, user]
  );

  const loadTrades = useCallback(
    async (signal?: AbortSignal) => {
      if (!user) {
        setTrades([]);
        setPortfolio(null);
        return;
      }
      try {
        const res = await fetchGoldTrades(server, signal);
        setTrades(res.trades);
        setPortfolio(res.portfolio);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    },
    [server, user]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadChart(controller.signal, false);
    return () => controller.abort();
  }, [loadChart, user]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAlerts(controller.signal);
    void loadTrades(controller.signal);
    return () => controller.abort();
  }, [loadAlerts, loadTrades]);

  // Subscribe to SSE live updates & per-user alerts/wallet updates (reconnect on user change)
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
  }, [server, user, loadChart, loadAlerts, loadTrades, onSseConnectionChange]);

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

  const handleUpdateAlert = async (
    id: string,
    input: {
      direction: AlertDirection;
      targetPrice: number;
      note?: string;
      webhookUrl?: string;
    }
  ) => {
    await updatePriceAlert(id, input);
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

  const handleUpdateTrade = async (
    id: string,
    input: {
      side: TradeSide;
      goldAmount: number;
      pricePerGold: number;
      note?: string;
    }
  ) => {
    await updateGoldTrade(id, { server, ...input });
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
        onOpenQuickUpdate={() => (user ? setAgentModalOpen(true) : onRequireAuth())}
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
        spreadPercent={data?.summary.spreadPercent ?? 0.3}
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
            buyAskPrice={data?.summary.estimatedBuyPrice ?? currentPrice}
            sellBidPrice={data?.summary.estimatedSellPrice ?? currentPrice}
            portfolio={portfolio}
            onQuickLogBuy={async (goldAmount, pricePerGold, note) => {
              if (!user) {
                onRequireAuth();
                return;
              }
              await handleAddTrade({ side: 'buy', goldAmount, pricePerGold, note });
            }}
            onQuickLogSell={async (goldAmount, pricePerGold, note) => {
              if (!user) {
                onRequireAuth();
                return;
              }
              await handleAddTrade({ side: 'sell', goldAmount, pricePerGold, note });
            }}
          />
          {user ? (
            <PriceAlertsPanel
              server={server}
              currentPrice={currentPrice}
              alerts={alerts}
              onCreateAlert={handleCreateAlert}
              onUpdateAlert={handleUpdateAlert}
              onRearmAlert={handleRearmAlert}
              onDeleteAlert={handleDeleteAlert}
            />
          ) : (
            <section className="metis-card p-3 text-center">
              <i className="bi bi-bell-fill text-primary fs-4 d-block mb-2" />
              <h2 className="h6 fw-bold mb-1">Price Alerts &amp; Discord Notifications</h2>
              <p className="text-body-secondary small mb-3">
                Sign in to set private Buy/Sell targets plotted on your chart and receive Discord alerts 24/7.
              </p>
              <button type="button" className="btn btn-sm btn-primary" onClick={onRequireAuth}>
                Sign In to Set Alerts
              </button>
            </section>
          )}
        </div>
        <div className="col-lg-7">
          {user ? (
            <TradeJournalCard
              buyAskPrice={data?.summary.estimatedBuyPrice ?? currentPrice}
              sellBidPrice={data?.summary.estimatedSellPrice ?? currentPrice}
              portfolio={portfolio}
              trades={trades}
              onAddTrade={handleAddTrade}
              onUpdateTrade={handleUpdateTrade}
              onDeleteTrade={handleDeleteTrade}
            />
          ) : (
            <section className="metis-card p-4 h-100 d-flex flex-column align-items-center justify-content-center text-center">
              <i className="bi bi-journal-bookmark-fill text-success fs-2 mb-2" />
              <h2 className="h6 fw-bold mb-1">My Gold Trade Journal &amp; Personal Wallet</h2>
              <p className="text-body-secondary small mb-3" style={{ maxWidth: '400px' }}>
                Sign in or create a free account to track your Gold Buy/Sell history, Average Entry,
                live Unrealized P/L, and download your personalized Windows OCR Watcher.
              </p>
              <button type="button" className="btn btn-primary btn-sm" onClick={onRequireAuth}>
                <i className="bi bi-person-circle me-1" />
                Sign In / Create Account
              </button>
            </section>
          )}
        </div>
      </div>

      <GoldSeoFaqSection />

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
        className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3 px-1 pb-2 text-body-secondary"
        style={{ fontSize: '0.76rem' }}
      >
        <div>
          Made with <span aria-label="love">❤️</span> by{' '}
          <a
            href="https://terastangkastech.my.id/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-decoration-none fw-semibold"
          >
            Teras Tangkas
          </a>
        </div>
        <div>
          {oldestDateLabel ? `History since ${oldestDateLabel} • ` : ''}
          Scroll to zoom • Drag to pan • Auto-syncs via AODP
        </div>
      </footer>
    </div>
  );
}
