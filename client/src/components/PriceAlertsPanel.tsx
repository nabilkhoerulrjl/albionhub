import { useState, type FormEvent } from 'react';
import type { AlbionServerId, AlertDirection, PriceAlert } from '../types/gold';

interface PriceAlertsPanelProps {
  server: AlbionServerId;
  currentPrice: number | null;
  alerts: PriceAlert[];
  onCreateAlert: (input: {
    direction: AlertDirection;
    targetPrice: number;
    note?: string;
    webhookUrl?: string;
  }) => Promise<void>;
  onUpdateAlert: (
    id: string,
    input: {
      direction: AlertDirection;
      targetPrice: number;
      note?: string;
      webhookUrl?: string;
    }
  ) => Promise<void>;
  onRearmAlert: (id: string) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
}

export function PriceAlertsPanel({
  currentPrice,
  alerts,
  onCreateAlert,
  onUpdateAlert,
  onRearmAlert,
  onDeleteAlert,
}: PriceAlertsPanelProps) {
  const [direction, setDirection] = useState<AlertDirection>('below');
  const [targetPrice, setTargetPrice] = useState('');
  const [note, setNote] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [showWebhook, setShowWebhook] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDirection, setEditDirection] = useState<AlertDirection>('below');
  const [editTargetPrice, setEditTargetPrice] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editWebhookUrl, setEditWebhookUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const startEdit = (alert: PriceAlert) => {
    setEditingId(alert.id);
    setEditDirection(alert.direction);
    setEditTargetPrice(String(alert.targetPrice));
    setEditNote(alert.note ?? '');
    setEditWebhookUrl('');
    setError(null);
  };

  const handleSaveEdit = async (id: string) => {
    const numericPrice = Number(editTargetPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError('Enter a valid target price in Silver.');
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      const payload: {
        direction: AlertDirection;
        targetPrice: number;
        note?: string;
        webhookUrl?: string;
      } = {
        direction: editDirection,
        targetPrice: Math.round(numericPrice),
        note: editNote.trim() || undefined,
      };
      if (editWebhookUrl.trim()) {
        payload.webhookUrl = editWebhookUrl.trim();
      }
      await onUpdateAlert(id, payload);
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update alert.');
    } finally {
      setSavingEdit(false);
    }
  };
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(targetPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError('Enter a valid target price in Silver.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreateAlert({
        direction,
        targetPrice: Math.round(numericPrice),
        note: note.trim() || undefined,
        webhookUrl: webhookUrl.trim() || undefined,
      });
      setTargetPrice('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save alert.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="metis-card p-3">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div>
          <h2 className="h6 mb-0 fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-bell-fill text-primary" />
            Price Alerts
          </h2>
          <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
            Plotted as target lines on chart • Browser &amp; Discord alerts
          </div>
        </div>

        {notifPerm !== 'unsupported' && notifPerm !== 'granted' && (
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() => void requestNotificationPermission()}
          >
            <i className="bi bi-bell me-1" />
            Enable Browser Alerts
          </button>
        )}
        {notifPerm === 'granted' && (
          <span className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle">
            <i className="bi bi-check-circle me-1" />
            Browser Alerts On
          </span>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="row g-2 mb-3">
        <div className="col-sm-5">
          <select
            className="form-select form-select-sm"
            value={direction}
            onChange={(e) => setDirection(e.target.value as AlertDirection)}
            aria-label="Alert condition"
          >
            <option value="below">Buy Target (Price ≤)</option>
            <option value="above">Sell Target (Price ≥)</option>
          </select>
        </div>

        <div className="col-sm-4">
          <input
            type="number"
            className="form-control form-control-sm font-mono"
            placeholder={
              currentPrice
                ? `e.g. ${direction === 'below' ? Math.round(currentPrice * 0.97) : Math.round(currentPrice * 1.05)}`
                : 'Target Silver'
            }
            min={1}
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            required
          />
        </div>

        <div className="col-sm-3 d-grid">
          <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
            {submitting ? 'Saving...' : 'Add Alert'}
          </button>
        </div>

        <div className="col-sm-8">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Optional note (e.g. Buy 500 Gold dip)"
            maxLength={120}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="col-sm-4 d-flex align-items-center">
          <button
            type="button"
            className="btn btn-sm btn-link text-decoration-none p-0"
            style={{ fontSize: '0.76rem' }}
            onClick={() => setShowWebhook((v) => !v)}
          >
            <i className="bi bi-discord me-1" />
            {showWebhook ? 'Hide Discord Webhook' : '+ Discord Webhook'}
          </button>
        </div>

        {showWebhook && (
          <div className="col-12">
            <input
              type="url"
              className="form-control form-control-sm font-mono"
              placeholder="https://discord.com/api/webhooks/..."
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
            <div className="text-body-secondary mt-1" style={{ fontSize: '0.7rem' }}>
              Optional: Server sends a Discord alert automatically every 5 min even when your PC/browser is closed.
            </div>
          </div>
        )}
      </form>

      {error && (
        <div className="alert alert-danger py-1 px-2 small mb-2">
          <i className="bi bi-exclamation-circle me-1" />
          {error}
        </div>
      )}

      {/* Alerts List */}
      {alerts.length === 0 ? (
        <div className="text-body-secondary small py-2 text-center border rounded-2" style={{ borderColor: 'var(--hairline)' }}>
          No price alerts set for this server yet.
        </div>
      ) : (
        <div className="d-flex flex-column gap-2">
          {alerts.map((alert) => {
            const isBuy = alert.direction === 'below';
            const diffPct =
              currentPrice && currentPrice > 0
                ? (((alert.targetPrice - currentPrice) / currentPrice) * 100).toFixed(2)
                : null;

            const isEditing = editingId === alert.id;

            if (isEditing) {
              return (
                <div
                  key={alert.id}
                  className="p-2 rounded-2 border"
                  style={{
                    borderColor: 'var(--bs-primary)',
                    backgroundColor: 'var(--surface-sunken)',
                  }}
                >
                  <div className="row g-2">
                    <div className="col-sm-6">
                      <select
                        className="form-select form-select-sm"
                        value={editDirection}
                        onChange={(e) => setEditDirection(e.target.value as AlertDirection)}
                      >
                        <option value="below">Buy Target (Price ≤)</option>
                        <option value="above">Sell Target (Price ≥)</option>
                      </select>
                    </div>
                    <div className="col-sm-6">
                      <input
                        type="number"
                        className="form-control form-control-sm font-mono"
                        min={1}
                        value={editTargetPrice}
                        onChange={(e) => setEditTargetPrice(e.target.value)}
                      />
                    </div>
                    <div className="col-12">
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Optional note"
                        maxLength={120}
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                      />
                    </div>
                    <div className="col-12">
                      <input
                        type="url"
                        className="form-control form-control-sm font-mono"
                        placeholder={
                          alert.webhookUrl
                            ? 'Leave blank to keep existing Discord Webhook'
                            : 'Optional: https://discord.com/api/webhooks/...'
                        }
                        value={editWebhookUrl}
                        onChange={(e) => setEditWebhookUrl(e.target.value)}
                      />
                    </div>
                    <div className="col-12 d-flex justify-content-end gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary py-0 px-2"
                        onClick={() => setEditingId(null)}
                        disabled={savingEdit}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary py-0 px-2"
                        onClick={() => void handleSaveEdit(alert.id)}
                        disabled={savingEdit}
                      >
                        {savingEdit ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={alert.id}
                className="d-flex align-items-center justify-content-between gap-2 px-2 py-2 rounded-2 border"
                style={{
                  borderColor: 'var(--hairline)',
                  backgroundColor: 'var(--surface-sunken)',
                  opacity: alert.active ? 1 : 0.7,
                }}
              >
                <div className="min-w-0">
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span
                      className={`badge ${
                        isBuy
                          ? 'text-bg-success bg-opacity-10 text-success border border-success-subtle'
                          : 'text-bg-danger bg-opacity-10 text-danger border border-danger-subtle'
                      }`}
                    >
                      {isBuy ? 'BUY ≤' : 'SELL ≥'} {alert.targetPrice.toLocaleString('en-US')}
                    </span>
                    {diffPct !== null && alert.active && (
                      <span className="text-body-secondary font-mono" style={{ fontSize: '0.73rem' }}>
                        ({Number(diffPct) >= 0 ? '+' : ''}
                        {diffPct}%)
                      </span>
                    )}
                    {!alert.active && (
                      <span className="badge text-bg-warning">Triggered</span>
                    )}
                    {alert.webhookUrl && (
                      <i className="bi bi-discord text-primary" title="Discord webhook enabled" />
                    )}
                  </div>
                  {alert.note && (
                    <div className="text-body-secondary text-truncate mt-1" style={{ fontSize: '0.75rem' }}>
                      {alert.note}
                    </div>
                  )}
                </div>

                <div className="d-flex align-items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                    title="Edit alert"
                    onClick={() => startEdit(alert)}
                  >
                    <i className="bi bi-pencil" />
                  </button>
                  {!alert.active && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary py-0 px-2"
                      title="Re-arm alert"
                      onClick={() => void onRearmAlert(alert.id)}
                    >
                      <i className="bi bi-arrow-counterclockwise" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger py-0 px-2"
                    title="Delete alert"
                    onClick={() => void onDeleteAlert(alert.id)}
                  >
                    <i className="bi bi-trash" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
