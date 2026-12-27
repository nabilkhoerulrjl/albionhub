import { useState, type FormEvent } from 'react';
import type { GoldTrade, PortfolioSummary, TradeSide } from '../types/gold';

interface TradeJournalCardProps {
  buyAskPrice: number | null;
  sellBidPrice: number | null;
  portfolio: PortfolioSummary | null;
  trades: GoldTrade[];
  onAddTrade: (input: {
    side: TradeSide;
    goldAmount: number;
    pricePerGold: number;
    note?: string;
  }) => Promise<void>;
  onUpdateTrade: (
    id: string,
    input: {
      side: TradeSide;
      goldAmount: number;
      pricePerGold: number;
      note?: string;
    }
  ) => Promise<void>;
  onDeleteTrade: (id: string) => Promise<void>;
}

function formatNum(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-US');
}

function formatDate(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString('en-US', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TradeJournalCard({
  buyAskPrice,
  sellBidPrice,
  portfolio,
  trades,
  onAddTrade,
  onUpdateTrade,
  onDeleteTrade,
}: TradeJournalCardProps) {
  const [side, setSide] = useState<TradeSide>('buy');
  const [goldAmount, setGoldAmount] = useState('');
  const [pricePerGold, setPricePerGold] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Safe View vs Manage (Edit/Delete) mode so trades are never accidentally deleted
  const [manageMode, setManageMode] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Inline Edit Trade state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSide, setEditSide] = useState<TradeSide>('buy');
  const [editGold, setEditGold] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const qty = Number(goldAmount);
    const price = Number(pricePerGold);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
      setError('Enter valid Gold amount and Silver price.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onAddTrade({
        side,
        goldAmount: Math.round(qty),
        pricePerGold: Math.round(price),
        note: note.trim() || undefined,
      });
      setGoldAmount('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record trade.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (t: GoldTrade) => {
    setEditingId(t.id);
    setConfirmDeleteId(null);
    setEditSide(t.side);
    setEditGold(String(t.goldAmount));
    setEditPrice(String(t.pricePerGold));
    setEditNote(t.note ?? '');
    setError(null);
  };

  const handleSaveEdit = async (id: string) => {
    const qty = Number(editGold);
    const price = Number(editPrice);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
      setError('Enter valid Gold amount and Silver price.');
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      await onUpdateTrade(id, {
        side: editSide,
        goldAmount: Math.round(qty),
        pricePerGold: Math.round(price),
        note: editNote.trim() || undefined,
      });
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update trade.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await onDeleteTrade(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete trade.');
    } finally {
      setDeletingId(null);
    }
  };

  const unrealized = portfolio?.unrealizedPnl ?? 0;
  const realized = portfolio?.realizedPnl ?? 0;
  const suggestedPrice = side === 'buy' ? buyAskPrice : sellBidPrice;

  return (
    <section className="metis-card p-3 h-100 d-flex flex-column">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div>
          <h2 className="h6 mb-0 fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-journal-bookmark-fill text-success" />
            My Gold Trade Journal
          </h2>
          <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
            Tracks your Gold holdings, average entry, and live P/L
          </div>
        </div>

        <div className="d-flex align-items-center gap-2">
          {suggestedPrice && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary py-0 px-2"
              style={{ fontSize: '0.74rem', height: '26px' }}
              onClick={() => setPricePerGold(String(suggestedPrice))}
            >
              {side === 'buy'
                ? `Fill Buy Ask (${suggestedPrice.toLocaleString('en-US')})`
                : `Fill Sell Bid (${suggestedPrice.toLocaleString('en-US')})`}
            </button>
          )}
          {trades.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1 ${
                manageMode ? 'btn-primary' : 'btn-outline-secondary'
              }`}
              style={{ fontSize: '0.74rem', height: '26px' }}
              onClick={() => {
                setManageMode((v) => !v);
                setEditingId(null);
                setConfirmDeleteId(null);
              }}
              title="Toggle Edit / Delete actions on trade history"
            >
              <i className={`bi ${manageMode ? 'bi-check2' : 'bi-pencil-square'}`} />
              <span>{manageMode ? 'Done' : 'Edit'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Portfolio Summary Strip */}
      <div className="row g-2 mb-3">
        <div className="col-6 col-md-3">
          <div className="stat-chip w-100">
            <div className="stat-label">Holdings</div>
            <div className="stat-value font-mono">{formatNum(portfolio?.netGold ?? 0)} Gold</div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="stat-chip w-100">
            <div className="stat-label">Avg Entry</div>
            <div className="stat-value font-mono">{formatNum(portfolio?.avgBuyPrice)}</div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="stat-chip w-100">
            <div className="stat-label">Unrealized P/L</div>
            <div
              className="stat-value font-mono"
              style={{
                color:
                  unrealized > 0
                    ? 'var(--bullish)'
                    : unrealized < 0
                      ? 'var(--bearish)'
                      : 'var(--ink-primary)',
              }}
            >
              {unrealized > 0 ? '+' : ''}
              {formatNum(unrealized)}
            </div>
          </div>
        </div>
        <div className="col-6 col-md-3">
          <div className="stat-chip w-100">
            <div className="stat-label">Realized P/L</div>
            <div
              className="stat-value font-mono"
              style={{
                color:
                  realized > 0
                    ? 'var(--bullish)'
                    : realized < 0
                      ? 'var(--bearish)'
                      : 'var(--ink-primary)',
              }}
            >
              {realized > 0 ? '+' : ''}
              {formatNum(realized)}
            </div>
          </div>
        </div>
      </div>

      {/* Add Trade Form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="row g-2 mb-3">
        <div className="col-sm-3">
          <select
            className="form-select form-select-sm"
            value={side}
            onChange={(e) => setSide(e.target.value as TradeSide)}
            aria-label="Trade side"
          >
            <option value="buy">BUY Gold</option>
            <option value="sell">SELL Gold</option>
          </select>
        </div>
        <div className="col-sm-3">
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            placeholder="Gold qty"
            min={1}
            value={goldAmount}
            onChange={(e) => setGoldAmount(e.target.value)}
            required
          />
        </div>
        <div className="col-sm-3">
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            placeholder="Silver / Gold"
            min={1}
            value={pricePerGold}
            onChange={(e) => setPricePerGold(e.target.value)}
            required
          />
        </div>
        <div className="col-sm-3 d-grid">
          <button
            type="submit"
            className={`btn btn-sm ${side === 'buy' ? 'btn-success' : 'btn-danger'}`}
            disabled={submitting}
          >
            {submitting ? 'Saving...' : side === 'buy' ? 'Log Buy' : 'Log Sell'}
          </button>
        </div>
        <div className="col-12">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Optional note (e.g. Bought dip after patch)"
            maxLength={140}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </form>

      {error && (
        <div className="alert alert-danger py-1 px-2 small mb-2">
          <i className="bi bi-exclamation-circle me-1" />
          {error}
        </div>
      )}

      {/* Trade History Table */}
      <div className="table-responsive flex-grow-1" style={{ maxHeight: '340px' }}>
        {trades.length === 0 ? (
          <div
            className="text-body-secondary small py-4 text-center border rounded-2"
            style={{ borderColor: 'var(--hairline)' }}
          >
            No trades logged for this server yet. Record your Gold buys &amp; sells to track live P/L.
          </div>
        ) : (
          <table className="table table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr className="text-body-secondary">
                <th>Date</th>
                <th>Side</th>
                <th className="text-end">Gold</th>
                <th className="text-end">Price</th>
                <th className="text-end">Total Silver</th>
                {manageMode && <th className="text-end" style={{ width: '110px' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => {
                if (manageMode && editingId === t.id) {
                  return (
                    <tr key={t.id}>
                      <td colSpan={6}>
                        <div className="row g-1 py-1 align-items-center">
                          <div className="col-6 col-sm-2">
                            <select
                              className="form-select form-select-sm"
                              value={editSide}
                              onChange={(e) => setEditSide(e.target.value as TradeSide)}
                            >
                              <option value="buy">BUY</option>
                              <option value="sell">SELL</option>
                            </select>
                          </div>
                          <div className="col-6 col-sm-2">
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              min={1}
                              value={editGold}
                              onChange={(e) => setEditGold(e.target.value)}
                              placeholder="Gold"
                            />
                          </div>
                          <div className="col-6 col-sm-3">
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              min={1}
                              value={editPrice}
                              onChange={(e) => setEditPrice(e.target.value)}
                              placeholder="Price"
                            />
                          </div>
                          <div className="col-6 col-sm-3">
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              maxLength={140}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Note"
                            />
                          </div>
                          <div className="col-12 col-sm-2 d-flex justify-content-end gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary py-0 px-2"
                              disabled={savingEdit}
                              onClick={() => void handleSaveEdit(t.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary py-0 px-2"
                              disabled={savingEdit}
                              onClick={() => setEditingId(null)}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={t.id}>
                    <td className="text-body-secondary text-nowrap">
                      <div>{formatDate(t.tradedAt)}</div>
                      {t.note && (
                        <div
                          className="text-truncate"
                          style={{ maxWidth: '170px', fontSize: '0.7rem' }}
                        >
                          {t.note}
                        </div>
                      )}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.side === 'buy'
                            ? 'text-bg-success bg-opacity-10 text-success border border-success-subtle'
                            : 'text-bg-danger bg-opacity-10 text-danger border border-danger-subtle'
                        }`}
                      >
                        {t.side.toUpperCase()}
                      </span>
                    </td>
                    <td className="text-end font-mono">{t.goldAmount.toLocaleString('en-US')}</td>
                    <td className="text-end font-mono">{t.pricePerGold.toLocaleString('en-US')}</td>
                    <td className="text-end font-mono">
                      {(t.goldAmount * t.pricePerGold).toLocaleString('en-US')}
                    </td>
                    {manageMode && (
                      <td className="text-end text-nowrap">
                        {confirmDeleteId === t.id ? (
                          <span className="d-inline-flex align-items-center gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-danger py-0 px-2"
                              style={{ fontSize: '0.7rem' }}
                              disabled={deletingId === t.id}
                              onClick={() => void handleConfirmDelete(t.id)}
                            >
                              {deletingId === t.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary py-0 px-1"
                              style={{ fontSize: '0.7rem' }}
                              disabled={deletingId === t.id}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <span className="d-inline-flex align-items-center gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary py-0 px-1"
                              title="Edit trade"
                              onClick={() => startEdit(t)}
                            >
                              <i className="bi bi-pencil" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger py-0 px-1"
                              title="Delete trade"
                              onClick={() => setConfirmDeleteId(t.id)}
                            >
                              <i className="bi bi-trash" />
                            </button>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
