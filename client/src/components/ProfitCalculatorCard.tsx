import { useEffect, useState } from 'react';

interface ProfitCalculatorCardProps {
  currentPrice: number | null;
  calibratedSpreadSilver: number | null;
  onQuickLogBuy: (goldAmount: number, pricePerGold: number, note: string) => Promise<void>;
}

export function ProfitCalculatorCard({
  currentPrice,
  calibratedSpreadSilver,
  onQuickLogBuy,
}: ProfitCalculatorCardProps) {
  const [goldAmount, setGoldAmount] = useState('500');
  const [buyPrice, setBuyPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [spreadBuffer, setSpreadBuffer] = useState('50');
  const [logging, setLogging] = useState(false);

  // Sync calibrated server spread into calculator buffer
  useEffect(() => {
    if (calibratedSpreadSilver !== null && calibratedSpreadSilver >= 0) {
      setSpreadBuffer(String(calibratedSpreadSilver));
    }
  }, [calibratedSpreadSilver]);

  // Pre-fill buy & target sell once live price arrives if still empty
  useEffect(() => {
    if (currentPrice && !buyPrice) {
      setBuyPrice(String(currentPrice));
      setSellPrice(String(Math.round(currentPrice * 1.05)));
    }
  }, [currentPrice, buyPrice]);

  const qty = Math.max(0, Number(goldAmount) || 0);
  const buy = Math.max(0, Number(buyPrice) || 0);
  const sell = Math.max(0, Number(sellPrice) || 0);
  const spread = Math.max(0, Number(spreadBuffer) || 0);

  const effectiveBuyPerGold = buy + Math.round(spread / 2);
  const effectiveSellPerGold = Math.max(0, sell - Math.floor(spread / 2));

  const totalCapital = qty * effectiveBuyPerGold;
  const totalProceeds = qty * effectiveSellPerGold;
  const netProfit = totalProceeds - totalCapital;
  const roiPct = totalCapital > 0 ? (netProfit / totalCapital) * 100 : 0;
  const breakEvenSell = buy + spread;

  const applyPreset = (pct: number) => {
    const base = buy > 0 ? buy : currentPrice ?? 0;
    if (base > 0) {
      setSellPrice(String(Math.round(base * (1 + pct / 100))));
    }
  };

  const handleQuickLog = async () => {
    if (qty <= 0 || buy <= 0) return;
    setLogging(true);
    try {
      await onQuickLogBuy(qty, buy, `Target sell: ${sell.toLocaleString('en-US')} Silver`);
    } finally {
      setLogging(false);
    }
  };

  return (
    <section className="metis-card p-3 mb-3">
      <div className="d-flex align-items-center justify-content-between mb-3">
        <div>
          <h2 className="h6 mb-0 fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-calculator-fill text-warning" />
            Profit &amp; Loss Calculator
          </h2>
          <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
            Includes realistic in-game Buy/Sell spread buffer
          </div>
        </div>
        {currentPrice && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0 px-2"
            style={{ fontSize: '0.74rem' }}
            onClick={() => setBuyPrice(String(currentPrice))}
          >
            Use Current ({currentPrice.toLocaleString('en-US')})
          </button>
        )}
      </div>

      <div className="row g-2 mb-3">
        <div className="col-6">
          <label className="form-label small text-body-secondary mb-1">Gold Amount</label>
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
            title="Estimated silver gap between instant Buy and instant Sell in Albion Online"
          >
            Spread Buffer (Silver) <i className="bi bi-info-circle" />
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
          <label className="form-label small text-body-secondary mb-1">Buy Price (Silver / Gold)</label>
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
            <span>Target Sell</span>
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
            <div className="stat-label">Capital Required</div>
            <div className="stat-value font-mono">{totalCapital.toLocaleString('en-US')} Silver</div>
          </div>
        </div>
        <div className="col-6">
          <div className="stat-chip w-100">
            <div className="stat-label">Break-even Sell</div>
            <div className="stat-value font-mono">{breakEvenSell.toLocaleString('en-US')} Silver</div>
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
              <div className="stat-label">Estimated Net Profit / Loss</div>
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
        className="btn btn-sm btn-outline-primary w-100"
        disabled={logging || qty <= 0 || buy <= 0}
        onClick={() => void handleQuickLog()}
      >
        <i className="bi bi-journal-plus me-1" />
        {logging ? 'Saving...' : `Log Buy (${qty.toLocaleString('en-US')} Gold @ ${buy.toLocaleString('en-US')}) to Journal`}
      </button>
    </section>
  );
}
