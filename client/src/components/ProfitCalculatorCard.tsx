import { useEffect, useState } from 'react';
import type { PortfolioSummary } from '../types/gold';

type CalcMode = 'buy' | 'sell';

interface ProfitCalculatorCardProps {
  buyAskPrice: number | null;
  sellBidPrice: number | null;
  portfolio: PortfolioSummary | null;
  onQuickLogBuy: (goldAmount: number, pricePerGold: number, note: string) => Promise<void>;
  onQuickLogSell: (goldAmount: number, pricePerGold: number, note: string) => Promise<void>;
}

export function ProfitCalculatorCard({
  buyAskPrice,
  sellBidPrice,
  portfolio,
  onQuickLogBuy,
  onQuickLogSell,
}: ProfitCalculatorCardProps) {
  const [mode, setMode] = useState<CalcMode>('buy');
  const [goldAmount, setGoldAmount] = useState('500');
  const [buyPrice, setBuyPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [spreadBuffer, setSpreadBuffer] = useState('0');
  const [logging, setLogging] = useState(false);

  // Pre-fill buy (using live Buy Gold Ask) & target sell once price arrives
  useEffect(() => {
    if (buyAskPrice && !buyPrice) {
      setBuyPrice(String(buyAskPrice));
      setSellPrice(String(Math.round(buyAskPrice * 1.05)));
    }
  }, [buyAskPrice, buyPrice]);

  const handleSwitchMode = (nextMode: CalcMode) => {
    setMode(nextMode);
    if (nextMode === 'sell') {
      // Auto-load user's live Trade Journal holdings & avg entry + current Sell Bid
      if (portfolio && portfolio.netGold > 0) {
        setGoldAmount(String(portfolio.netGold));
        if (portfolio.avgBuyPrice) {
          setBuyPrice(String(portfolio.avgBuyPrice));
        }
      }
      if (sellBidPrice) {
        setSellPrice(String(sellBidPrice));
      }
    } else {
      if (buyAskPrice) {
        setBuyPrice(String(buyAskPrice));
        setSellPrice(String(Math.round(buyAskPrice * 1.05)));
      }
    }
  };

  const handleLoadHoldings = () => {
    if (portfolio && portfolio.netGold > 0) {
      setGoldAmount(String(portfolio.netGold));
      if (portfolio.avgBuyPrice) {
        setBuyPrice(String(portfolio.avgBuyPrice));
      }
    }
    if (sellBidPrice) {
      setSellPrice(String(sellBidPrice));
    }
  };

  const qty = Math.max(0, Number(goldAmount) || 0);
  const buy = Math.max(0, Number(buyPrice) || 0);
  const sell = Math.max(0, Number(sellPrice) || 0);
  const slippage = Math.max(0, Number(spreadBuffer) || 0);

  const totalCapital = qty * buy;
  const effectiveSellPerGold = Math.max(0, sell - slippage);
  const totalProceeds = qty * effectiveSellPerGold;
  const netProfit = totalProceeds - totalCapital;
  const roiPct = totalCapital > 0 ? (netProfit / totalCapital) * 100 : 0;
  const breakEvenSell = buy + slippage;

  const applyPreset = (pct: number) => {
    const base = buy > 0 ? buy : buyAskPrice ?? 0;
    if (base > 0) {
      setSellPrice(String(Math.round(base * (1 + pct / 100))));
    }
  };

  const handleQuickLog = async () => {
    if (qty <= 0) return;
    setLogging(true);
    try {
      if (mode === 'buy') {
        if (buy <= 0) return;
        await onQuickLogBuy(qty, buy, `Target sell: ${sell.toLocaleString('en-US')} Silver`);
      } else {
        if (sell <= 0) return;
        const pnlStr = `${netProfit >= 0 ? '+' : ''}${netProfit.toLocaleString('en-US')} Silver (${roiPct >= 0 ? '+' : ''}${roiPct.toFixed(2)}%)`;
        await onQuickLogSell(qty, sell, `Est. P/L: ${pnlStr}`);
      }
    } finally {
      setLogging(false);
    }
  };

  const hasHoldings = Boolean(portfolio && portfolio.netGold > 0);

  return (
    <section className="metis-card p-3 mb-3">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <div>
          <h2 className="h6 mb-0 fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-calculator-fill text-warning" />
            Profit &amp; Loss Calculator
          </h2>
          <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
            {mode === 'buy'
              ? 'Plan a Gold buy using Ask price & Target Sell (Bid)'
              : 'Simulate selling your Gold holdings at current or target Bid'}
          </div>
        </div>

        {/* Mode Switcher: Plan Buy | Simulate Sell */}
        <div className="pill-group" role="group" aria-label="Calculator mode">
          <button
            type="button"
            className={`pill-btn ${mode === 'buy' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('buy')}
          >
            Plan Buy
          </button>
          <button
            type="button"
            className={`pill-btn ${mode === 'sell' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('sell')}
          >
            Simulate Sell
          </button>
        </div>
      </div>

      {/* Quick Fill Action Row */}
      <div className="d-flex flex-wrap align-items-center justify-content-end gap-2 mb-2">
        {mode === 'buy' && buyAskPrice && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0 px-2"
            style={{ fontSize: '0.72rem' }}
            onClick={() => setBuyPrice(String(buyAskPrice))}
          >
            Use Buy Ask ({buyAskPrice.toLocaleString('en-US')})
          </button>
        )}
        {mode === 'sell' && hasHoldings && (
          <button
            type="button"
            className="btn btn-sm btn-outline-primary py-0 px-2"
            style={{ fontSize: '0.72rem' }}
            onClick={handleLoadHoldings}
            title="Fill Gold qty & Avg Entry from My Gold Trade Journal + current Sell Bid"
          >
            <i className="bi bi-journal-check me-1" />
            Use My Holdings ({portfolio!.netGold.toLocaleString('en-US')} Gold)
          </button>
        )}
        {mode === 'sell' && sellBidPrice && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0 px-2"
            style={{ fontSize: '0.72rem' }}
            onClick={() => setSellPrice(String(sellBidPrice))}
          >
            Use Sell Bid ({sellBidPrice.toLocaleString('en-US')})
          </button>
        )}
      </div>

      <div className="row g-2 mb-3">
        <div className="col-6">
          <label className="form-label small text-body-secondary mb-1">
            {mode === 'buy' ? 'Gold Amount' : 'Gold to Sell'}
          </label>
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            min={1}
            value={goldAmount}
            onChange={(e) => setGoldAmount(e.target.value)}
          />
        </div>

        <div className="col-6">
          <label
            className="form-label small text-body-secondary mb-1"
            title="Optional extra Silver buffer per Gold for price slippage (0 = exact Ask/Bid calculation)"
          >
            Extra Slippage (Silver) <i className="bi bi-info-circle" />
          </label>
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            min={0}
            value={spreadBuffer}
            onChange={(e) => setSpreadBuffer(e.target.value)}
          />
        </div>

        <div className="col-6">
          <label className="form-label small text-body-secondary mb-1">
            {mode === 'buy' ? 'Buy Price (Ask)' : 'My Avg Buy Price'}
          </label>
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            min={1}
            value={buyPrice}
            onChange={(e) => setBuyPrice(e.target.value)}
          />
        </div>

        <div className="col-6">
          <label className="form-label small text-body-secondary mb-1 d-flex justify-content-between">
            <span>{mode === 'buy' ? 'Target Sell' : 'Sell Price (Bid)'}</span>
            <span className="d-inline-flex gap-1">
              {[3, 5, 10].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className="btn btn-link p-0 text-decoration-none"
                  style={{ fontSize: '0.7rem' }}
                  onClick={() => applyPreset(pct)}
                >
                  +{pct}%
                </button>
              ))}
            </span>
          </label>
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            min={1}
            value={sellPrice}
            onChange={(e) => setSellPrice(e.target.value)}
          />
        </div>
      </div>

      {/* Results Strip */}
      <div className="row g-2 mb-3">
        <div className="col-6">
          <div className="stat-chip w-100">
            <div className="stat-label">
              {mode === 'buy' ? 'Capital Required' : 'Silver Received'}
            </div>
            <div className="stat-value font-mono">
              {(mode === 'buy' ? totalCapital : totalProceeds).toLocaleString('en-US')} Silver
            </div>
          </div>
        </div>
        <div className="col-6">
          <div className="stat-chip w-100">
            <div className="stat-label">
              {mode === 'buy' ? 'Break-even Sell' : 'Original Cost'}
            </div>
            <div className="stat-value font-mono">
              {(mode === 'buy' ? breakEvenSell : totalCapital).toLocaleString('en-US')} Silver
            </div>
          </div>
        </div>
        <div className="col-12">
          <div
            className="stat-chip w-100 d-flex align-items-center justify-content-between"
            style={{
              backgroundColor:
                netProfit > 0
                  ? 'var(--bullish-soft)'
                  : netProfit < 0
                    ? 'var(--bearish-soft)'
                    : 'var(--surface-sunken)',
            }}
          >
            <div>
              <div className="stat-label">
                {mode === 'buy' ? 'Estimated Net Profit / Loss' : 'Realized Profit / Loss if Sold'}
              </div>
              <div
                className="stat-value font-mono fs-6"
                style={{
                  color:
                    netProfit > 0
                      ? 'var(--bullish)'
                      : netProfit < 0
                        ? 'var(--bearish)'
                        : 'var(--ink-primary)',
                }}
              >
                {netProfit > 0 ? '+' : ''}
                {netProfit.toLocaleString('en-US')} Silver
              </div>
            </div>
            <span
              className={`delta-badge font-mono ${netProfit > 0 ? 'up' : netProfit < 0 ? 'down' : 'flat'}`}
            >
              ROI {roiPct > 0 ? '+' : ''}
              {roiPct.toFixed(2)}%
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className={`btn btn-sm w-100 ${mode === 'buy' ? 'btn-outline-primary' : 'btn-outline-danger'}`}
        disabled={logging || qty <= 0 || (mode === 'buy' ? buy <= 0 : sell <= 0)}
        onClick={() => void handleQuickLog()}
      >
        <i className={`bi ${mode === 'buy' ? 'bi-journal-plus' : 'bi-journal-minus'} me-1`} />
        {logging
          ? 'Saving...'
          : mode === 'buy'
            ? `Log Buy (${qty.toLocaleString('en-US')} Gold @ ${buy.toLocaleString('en-US')}) to Journal`
            : `Log Sell (${qty.toLocaleString('en-US')} Gold @ ${sell.toLocaleString('en-US')}) to Journal`}
      </button>
    </section>
  );
}
