import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchNotificationSettings,
  saveNotificationSettings,
  testDiscordNotification,
} from '../services/goldApi';
import type {
  AlbionServerId,
  AlertDirection,
  NotificationSettings,
  PriceAlert,
} from '../types/gold';

interface PriceAlertsPanelProps {
  server: AlbionServerId;
  currentPrice: number | null;
  alerts: PriceAlert[];
  onCreateAlert: (input: {
    direction: AlertDirection;
    targetPrice: number;
    note?: string;
  }) => Promise<void>;
  onUpdateAlert: (
    id: string,
    input: {
      direction: AlertDirection;
      targetPrice: number;
      note?: string;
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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Per-user Discord settings (1x setup)
  const [notifSettings, setNotifSettings] = useState<NotificationSettings | null>(null);
  const [showDiscordSettings, setShowDiscordSettings] = useState(false);
  const [buyWebhookInput, setBuyWebhookInput] = useState('');
  const [sellSameAsBuy, setSellSameAsBuy] = useState(true);
  const [sellWebhookInput, setSellWebhookInput] = useState('');
  const [mentionInput, setMentionInput] = useState('');
  const [savingDiscord, setSavingDiscord] = useState(false);
  const [testingTarget, setTestingTarget] = useState<'buy' | 'sell' | null>(null);
  const [discordNotice, setDiscordNotice] = useState<string | null>(null);

  // Inline Edit Alert
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDirection, setEditDirection] = useState<AlertDirection>('below');
  const [editTargetPrice, setEditTargetPrice] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  useEffect(() => {
    void fetchNotificationSettings()
      .then((s) => {
        setNotifSettings(s);
        setSellSameAsBuy(s.sellSameAsBuy);
        setMentionInput(s.discordMention ?? '');
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  const handleSaveDiscord = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDiscord(true);
    setError(null);
    setDiscordNotice(null);
    try {
      const payload: {
        buyWebhookUrl?: string | null;
        sellSameAsBuy: boolean;
        sellWebhookUrl?: string | null;
        discordMention?: string | null;
      } = {
        sellSameAsBuy,
        discordMention: mentionInput.trim() || null,
      };

      if (buyWebhookInput.trim()) {
        payload.buyWebhookUrl = buyWebhookInput.trim();
      }
      if (!sellSameAsBuy && sellWebhookInput.trim()) {
        payload.sellWebhookUrl = sellWebhookInput.trim();
      }

      const saved = await saveNotificationSettings(payload);
      setNotifSettings(saved);
      setMentionInput(saved.discordMention ?? '');
      setBuyWebhookInput('');
      setSellWebhookInput('');
      setDiscordNotice('Discord settings saved! All your alerts will use this automatically.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Discord settings.');
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleClearWebhook = async (which: 'buy' | 'sell') => {
    setSavingDiscord(true);
    setError(null);
    setDiscordNotice(null);
    try {
      const saved = await saveNotificationSettings(
        which === 'buy'
          ? { buyWebhookUrl: null, sellSameAsBuy }
          : { sellSameAsBuy: false, sellWebhookUrl: null }
      );
      setNotifSettings(saved);
      setDiscordNotice(`${which === 'buy' ? 'Buy' : 'Sell'} Discord webhook removed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove webhook.');
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleTestDiscord = async (target: 'buy' | 'sell') => {
    setTestingTarget(target);
    setError(null);
    setDiscordNotice(null);
    try {
      await testDiscordNotification(target);
      setDiscordNotice(
        `Test ${target === 'buy' ? 'Buy' : 'Sell'} alert sent! Check your Discord channel.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discord test failed.');
    } finally {
      setTestingTarget(null);
    }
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
      });
      setTargetPrice('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (alert: PriceAlert) => {
    setEditingId(alert.id);
    setEditDirection(alert.direction);
    setEditTargetPrice(String(alert.targetPrice));
    setEditNote(alert.note ?? '');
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
      await onUpdateAlert(id, {
        direction: editDirection,
        targetPrice: Math.round(numericPrice),
        note: editNote.trim() || undefined,
      });
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update alert.');
    } finally {
      setSavingEdit(false);
    }
  };

  const hasAnyDiscord = Boolean(notifSettings?.hasBuyWebhook || notifSettings?.hasSellWebhook);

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

        <div className="d-flex align-items-center gap-1 flex-wrap">
          <button
            type="button"
            className={`btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1 ${
              hasAnyDiscord ? 'btn-outline-success' : 'btn-outline-secondary'
            }`}
            style={{ fontSize: '0.74rem', height: '26px' }}
            onClick={() => {
              setShowDiscordSettings((v) => !v);
              setDiscordNotice(null);
            }}
            title="Configure your personal Discord Webhooks once for Buy & Sell alerts"
          >
            <i className="bi bi-discord" />
            <span>{hasAnyDiscord ? 'Discord On' : 'Discord Settings'}</span>
          </button>

          {notifPerm !== 'unsupported' && notifPerm !== 'granted' && (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary py-0 px-2"
              style={{ fontSize: '0.74rem', height: '26px' }}
              onClick={() => void requestNotificationPermission()}
            >
              <i className="bi bi-bell me-1" />
              Browser Alerts
            </button>
          )}
          {notifPerm === 'granted' && (
            <span
              className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle"
              style={{ fontSize: '0.7rem' }}
            >
              <i className="bi bi-check-circle me-1" />
              Browser On
            </span>
          )}
        </div>
      </div>

      {/* Collapsible Per-User Discord Settings (1x Setup) */}
      {showDiscordSettings && (
        <form
          onSubmit={(e) => void handleSaveDiscord(e)}
          className="p-2 mb-3 rounded-2 border"
          style={{
            borderColor: 'var(--hairline)',
            backgroundColor: 'var(--surface-sunken)',
          }}
        >
          <div className="d-flex align-items-center justify-content-between mb-2">
            <span className="small fw-semibold">
              <i className="bi bi-discord text-primary me-1" />
              Personal Discord Webhook Settings
            </span>
            <button
              type="button"
              className="btn-close"
              style={{ fontSize: '0.65rem' }}
              aria-label="Close Discord settings"
              onClick={() => setShowDiscordSettings(false)}
            />
          </div>

          {/* Buy Webhook */}
          <div className="mb-2">
            <div className="d-flex align-items-center justify-content-between mb-1">
              <label className="form-label mb-0 small text-body-secondary">
                Buy Alerts Webhook{' '}
                {notifSettings?.hasBuyWebhook && (
                  <span className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle ms-1">
                    Connected
                  </span>
                )}
              </label>
              {notifSettings?.hasBuyWebhook && (
                <div className="d-inline-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none"
                    style={{ fontSize: '0.72rem' }}
                    disabled={testingTarget !== null}
                    onClick={() => void handleTestDiscord('buy')}
                  >
                    {testingTarget === 'buy' ? 'Sending...' : 'Test Buy'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                    style={{ fontSize: '0.72rem' }}
                    disabled={savingDiscord}
                    onClick={() => void handleClearWebhook('buy')}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
            <input
              type="url"
              className="form-control form-control-sm font-mono"
              placeholder={
                notifSettings?.hasBuyWebhook
                  ? 'Saved (encrypted) — paste new URL only to replace'
                  : 'https://discord.com/api/webhooks/...'
              }
              value={buyWebhookInput}
              onChange={(e) => setBuyWebhookInput(e.target.value)}
            />
          </div>

          {/* Sell Webhook Mode */}
          <div className="form-check form-switch mb-2">
            <input
              id="sellSameAsBuySwitch"
              className="form-check-input"
              type="checkbox"
              checked={sellSameAsBuy}
              onChange={(e) => setSellSameAsBuy(e.target.checked)}
            />
            <label
              htmlFor="sellSameAsBuySwitch"
              className="form-check-label small text-body-secondary"
            >
              Sell Alerts use the same Buy Webhook channel
            </label>
          </div>

          {!sellSameAsBuy && (
            <div className="mb-2">
              <div className="d-flex align-items-center justify-content-between mb-1">
                <label className="form-label mb-0 small text-body-secondary">
                  Sell Alerts Webhook{' '}
                  {notifSettings?.hasSellWebhook && (
                    <span className="badge text-bg-success bg-opacity-10 text-success border border-success-subtle ms-1">
                      Connected
                    </span>
                  )}
                </label>
                {notifSettings?.hasSellWebhook && (
                  <div className="d-inline-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-decoration-none"
                      style={{ fontSize: '0.72rem' }}
                      disabled={testingTarget !== null}
                      onClick={() => void handleTestDiscord('sell')}
                    >
                      {testingTarget === 'sell' ? 'Sending...' : 'Test Sell'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                      style={{ fontSize: '0.72rem' }}
                      disabled={savingDiscord}
                      onClick={() => void handleClearWebhook('sell')}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
              <input
                type="url"
                className="form-control form-control-sm font-mono"
                placeholder={
                  notifSettings?.hasSellWebhook
                    ? 'Saved (encrypted) — paste new URL only to replace'
                    : 'https://discord.com/api/webhooks/...'
                }
                value={sellWebhookInput}
                onChange={(e) => setSellWebhookInput(e.target.value)}
              />
            </div>
          )}

          {/* Discord Ping / Mention (User ID or @everyone) */}
          <div className="mb-2">
            <label className="form-label mb-1 small text-body-secondary">
              Ping / Mention User (Optional)
            </label>
            <input
              type="text"
              className="form-control form-control-sm font-mono"
              placeholder="Discord User ID (e.g. 382910472819203841) or @everyone"
              value={mentionInput}
              onChange={(e) => setMentionInput(e.target.value)}
            />
            <div className="text-body-secondary mt-1" style={{ fontSize: '0.69rem' }}>
              Paste your Discord User ID (Developer Mode → Right-click profile → Copy User ID) or{' '}
              <code>@everyone</code> so Discord pings your phone.
            </div>
          </div>

          {discordNotice && (
            <div className="text-success small mb-2">
              <i className="bi bi-check-circle me-1" />
              {discordNotice}
            </div>
          )}

          <div className="d-flex align-items-center justify-content-between">
            <span className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
              Encrypted at rest • Runs 24/7 on server
            </span>
            <button
              type="submit"
              className="btn btn-sm btn-primary py-0 px-3"
              disabled={savingDiscord}
            >
              {savingDiscord ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      )}

      {/* Quick Add Alert Form (No repetitive webhook pasting!) */}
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

        <div className="col-12">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Optional note (e.g. Buy 500 Gold dip)"
            maxLength={120}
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

      {/* Alerts List */}
      {alerts.length === 0 ? (
        <div
          className="text-body-secondary small py-2 text-center border rounded-2"
          style={{ borderColor: 'var(--hairline)' }}
        >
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
            const discordActiveForAlert = Boolean(
              alert.webhookUrl ||
                (isBuy ? notifSettings?.hasBuyWebhook : notifSettings?.hasSellWebhook)
            );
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
                    {!alert.active && <span className="badge text-bg-warning">Triggered</span>}
                    {discordActiveForAlert && (
                      <i className="bi bi-discord text-primary" title="Discord webhook active" />
                    )}
                  </div>
                  {alert.note && (
                    <div
                      className="text-body-secondary text-truncate mt-1"
                      style={{ fontSize: '0.75rem' }}
                    >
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
