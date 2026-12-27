import type {
  AlbionServerInfo,
  GoldSummary,
  MarketZone,
  TimeframeId,
  UserWallet,
} from '../types/gold';

interface GoldTickerHeaderProps {
  serverInfo: AlbionServerInfo | null;
  summary: GoldSummary | null;
  wallet: UserWallet | null;
  timeframe: TimeframeId;
  refreshing: boolean;
  refreshNotice: string | null;
  onManualRefresh: () => void;
  onOpenQuickUpdate: () => void;
}

const TIMEFRAME_LABELS: Record<TimeframeId, string> = {
  '1D': '24H',
  '1W': '7D',
  '1M': '30D',
  '3M': '3M',
  '6M': '6M',
  '1Y': '1Y',
  ALL: 'ALL',
};

function formatSilver(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-US');
}

function formatDataAge(tsSec: number | null | undefined): string {
  if (!tsSec) return 'Waiting...';
  const diffMin = Math.max(0, Math.floor((Date.now() / 1000 - tsSec) / 60));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return rem > 0 ? `${hrs}h ${rem}m ago` : `${hrs}h ago`;
}

function renderZoneBadge(zone: MarketZone | null | undefined, vsPct: number | null | undefined) {
  if (!zone || vsPct === null || vsPct === undefined) return null;
  const pctStr = `${vsPct >= 0 ? '+' : ''}${vsPct.toFixed(2)}% vs 30D Avg`;

  if (zone === 'buy_zone') {
    return (
      <span
        className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle"
        title="Current price is at least 2% below the 30-day moving average"
      >
        <i className="bi bi-arrow-down-circle-fill me-1" />
        Buy Zone ({pctStr})
      </span>
    );
  }
  if (zone === 'sell_zone') {
    return (
      <span
        className="badge text-bg-danger bg-opacity-10 text-danger border border-danger-subtle"
        title="Current price is at least 2% above the 30-day moving average"
      >
        <i className="bi bi-arrow-up-circle-fill me-1" />
        Take-Profit Zone ({pctStr})
      </span>
    );
  }
  return (
    <span
      className="badge text-bg-secondary bg-opacity-10 text-body-secondary border"
      title="Current price is within ±2% of the 30-day moving average"
    >
      <i className="bi bi-dash-circle me-1" />
      Neutral ({pctStr})
    </span>
  );
}

export function GoldTickerHeader({
  serverInfo,
  summary,
  wallet,
  timeframe,
  refreshing,
  refreshNotice,
  onManualRefresh,
  onOpenQuickUpdate,
}: GoldTickerHeaderProps) {
  const change = summary?.change ?? 0;
  const changePct = summary?.changePercent ?? 0;
  const deltaClass = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  const sign = change > 0 ? '+' : '';
  const periodLabel = TIMEFRAME_LABELS[timeframe];

  // 100% automatic from AODP latest price +/- half calibrated spread
  const displayBuy = summary?.estimatedBuyPrice ?? null;
  const displaySell = summary?.estimatedSellPrice ?? null;
  const displaySpread = summary?.spreadSilver ?? null;

  const walletNetWorthSilver =
    wallet && summary?.currentPrice
      ? wallet.silverBalance + wallet.goldBalance * summary.currentPrice
      : null;

  return (
    <section className="metis-card p-3 mb-3">
      {/* Row 1: Stockbit-Exact Hero (Left = AODP Last Price matching chart 1:1 | Right = Auto Buy/Sell + Actions) */}
      <div className="d-flex flex-wrap flex-lg-nowrap align-items-start justify-content-between gap-3">
        <div className="min-w-0">
          <div className="d-flex flex-nowrap align-items-center gap-2 mb-1">
            <span className="gold-coin-icon flex-shrink-0">
              <i className="bi bi-coin" />
            </span>
            <div className="min-w-0">
              <div className="d-flex flex-wrap align-items-center gap-1 gap-xxl-2">
                <h1 className="h5 mb-0 fw-bold me-1">GOLD</h1>
                <span className="text-body-secondary small d-none d-xxl-inline">
                  Albion Gold Exchange
                </span>
                <span className="badge text-bg-primary bg-opacity-10 text-primary border border-primary-subtle">
                  {serverInfo?.label ?? 'Asia (East)'}
                </span>
                <span className="badge text-bg-secondary bg-opacity-10 text-body-secondary border">
                  <i className="bi bi-clock me-1" />
                  {formatDataAge(summary?.lastUpdated)}
                </span>
                {renderZoneBadge(summary?.marketZone, summary?.vsSma30dPercent)}
              </div>
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-baseline gap-2 mt-2">
            <span
              className="ticker-price-main font-mono"
              style={{ fontSize: 'clamp(1.75rem, 2.2vw, 2.15rem)' }}
            >
              {formatSilver(summary?.currentPrice)}
            </span>
            <span className="text-body-secondary fw-semibold" style={{ fontSize: '0.88rem' }}>
              Silver / Gold
            </span>
            <span
              className="badge text-bg-secondary bg-opacity-10 text-body-secondary border"
              style={{ fontSize: '0.72rem', fontWeight: 500 }}
              title="Hourly Average Trade Price from AODP (middle reference price used on the chart, not instant Buy/Sell order price)"
            >
              Avg Trade Price <i className="bi bi-info-circle ms-1" />
            </span>
            {summary?.currentPrice !== null && summary?.currentPrice !== undefined && (
              <span className={`delta-badge font-mono ${deltaClass}`}>
                <i
                  className={`bi ${
                    change > 0
                      ? 'bi-caret-up-fill'
                      : change < 0
                        ? 'bi-caret-down-fill'
                        : 'bi-dash'
                  }`}
                />
                {sign}
                {formatSilver(change)} ({sign}
                {changePct.toFixed(2)}%) <span className="opacity-75 ms-1">{periodLabel}</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: 100% Auto-Synced Est. Buy/Sell (AODP +/- Spread) + Wallet & Watcher Button */}
        <div className="d-flex flex-wrap flex-sm-nowrap align-items-stretch gap-2 flex-shrink-0">
          <div
            className="stat-chip"
            style={{
              backgroundColor: 'var(--bullish-soft)',
              borderColor: 'rgba(34, 197, 94, 0.3)',
              minWidth: '132px',
            }}
            title="Auto-calculated Buy Gold price (AODP Avg + half calibrated spread %)"
          >
            <div className="d-flex align-items-center justify-content-between gap-1">
              <span className="stat-label text-nowrap" style={{ color: 'var(--bullish)' }}>
                Buy Gold (Ask)
              </span>
              <span
                className="badge"
                style={{
                  fontSize: '0.6rem',
                  backgroundColor: 'rgba(22, 163, 74, 0.2)',
                  color: 'var(--bullish)',
                }}
              >
                AUTO
              </span>
            </div>
            <div className="stat-value font-mono fs-5" style={{ color: 'var(--bullish)' }}>
              {formatSilver(displayBuy)}
            </div>
          </div>

          <div
            className="stat-chip"
            style={{
              backgroundColor: 'var(--bearish-soft)',
              borderColor: 'rgba(239, 68, 68, 0.3)',
              minWidth: '132px',
            }}
            title="Auto-calculated Sell Gold price (AODP Avg - half calibrated spread %)"
          >
            <div className="d-flex align-items-center justify-content-between gap-1">
              <span className="stat-label text-nowrap" style={{ color: 'var(--bearish)' }}>
                Sell Gold (Bid)
              </span>
              <span
                className="badge"
                style={{
                  fontSize: '0.6rem',
                  backgroundColor: 'rgba(220, 38, 38, 0.2)',
                  color: 'var(--bearish)',
                }}
              >
                AUTO
              </span>
            </div>
            <div className="stat-value font-mono fs-5" style={{ color: 'var(--bearish)' }}>
              {formatSilver(displaySell)}
            </div>
          </div>

          <div className="d-flex flex-column gap-1 flex-shrink-0">
            <button
              type="button"
              className="btn btn-sm btn-primary d-inline-flex align-items-center justify-content-center gap-1 flex-fill text-nowrap"
              onClick={onOpenQuickUpdate}
              title="Auto Screen Watcher setup & Manual Wallet / Spread settings"
            >
              <i className="bi bi-wallet2" />
              <span>Wallet &amp; Watcher</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center justify-content-center gap-1 flex-fill text-nowrap"
              onClick={onManualRefresh}
              disabled={refreshing}
              title="Refresh latest AODP data"
            >
              <i className={`bi bi-arrow-clockwise ${refreshing ? 'spin' : ''}`} />
              <span>{refreshing ? 'Sync...' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Period Stats + Personal Wallet Strip */}
      <div
        className="d-flex flex-wrap align-items-center gap-3 mt-3 pt-2 border-top text-body-secondary"
        style={{ borderColor: 'var(--hairline)', fontSize: '0.8rem' }}
      >
        <span>
          Open ({periodLabel}):{' '}
          <strong className="font-mono text-body">{formatSilver(summary?.previousPrice)}</strong>
        </span>
        <span>
          High ({periodLabel}):{' '}
          <strong className="font-mono" style={{ color: 'var(--bullish)' }}>
            {formatSilver(summary?.periodHigh)}
          </strong>
        </span>
        <span>
          Low ({periodLabel}):{' '}
          <strong className="font-mono" style={{ color: 'var(--bearish)' }}>
            {formatSilver(summary?.periodLow)}
          </strong>
        </span>
        <span>
          Spread:{' '}
          <strong className="font-mono text-body">
            {formatSilver(displaySpread)} ({(summary?.spreadPercent ?? 0.3).toFixed(2)}%)
          </strong>
        </span>

        {wallet ? (
          <button
            type="button"
            className="btn btn-sm ms-lg-auto d-inline-flex align-items-center gap-2 px-2 py-1 rounded-2 border"
            style={{
              borderColor: 'var(--hairline)',
              backgroundColor: 'var(--surface-sunken)',
              fontSize: '0.78rem',
            }}
            onClick={onOpenQuickUpdate}
            title={`My Wallet (synced ${formatDataAge(wallet.updatedAt)}) — click to open Wallet & Watcher`}
          >
            <i className="bi bi-wallet2 text-warning" />
            <span className="font-mono text-warning fw-semibold">
              {formatSilver(wallet.goldBalance)} Gold
            </span>
            <span>•</span>
            <span className="font-mono text-body fw-semibold">
              {formatSilver(wallet.silverBalance)} Silver
            </span>
            {walletNetWorthSilver !== null && (
              <span className="d-none d-xl-inline text-body-secondary">
                (Net {formatSilver(walletNetWorthSilver)} Silver)
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-link btn-sm p-0 ms-lg-auto text-decoration-none"
            style={{ fontSize: '0.78rem' }}
            onClick={onOpenQuickUpdate}
          >
            <i className="bi bi-wallet2 me-1" />
            Setup Auto Wallet Watcher
          </button>
        )}
      </div>

      {refreshNotice && (
        <div className="mt-2 text-body-secondary" style={{ fontSize: '0.76rem' }}>
          <i className="bi bi-check-circle me-1" />
          {refreshNotice}
        </div>
      )}
    </section>
  );
}
