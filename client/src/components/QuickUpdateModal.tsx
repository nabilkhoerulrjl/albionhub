import { useEffect, useState, type FormEvent } from 'react';
import { fetchAgentConfig, rotateAgentKey, submitQuickInGameUpdate } from '../services/goldApi';
import type {
  AgentConfigResponse,
  AlbionServerId,
  ServerCalibration,
  UserWallet,
} from '../types/gold';

interface QuickUpdateModalProps {
  open: boolean;
  server: AlbionServerId;
  serverLabel: string;
  currentPrice: number | null;
  calibration: ServerCalibration | null;
  wallet: UserWallet | null;
  onClose: () => void;
  onSaved: () => void;
}

export function QuickUpdateModal({
  open,
  server,
  serverLabel,
  currentPrice,
  calibration,
  wallet,
  onClose,
  onSaved,
}: QuickUpdateModalProps) {
  const [tab, setTab] = useState<'watcher' | 'manual'>('watcher');
  const [config, setConfig] = useState<AgentConfigResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  const [goldBalance, setGoldBalance] = useState('');
  const [silverBalance, setSilverBalance] = useState('');
  const [spreadPercent, setSpreadPercent] = useState('0.20');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGoldBalance(wallet ? String(wallet.goldBalance) : '');
    setSilverBalance(wallet ? String(wallet.silverBalance) : '');
    setSpreadPercent(String(calibration?.spreadPercent ?? 0.2));
    setError(null);

    void fetchAgentConfig(server)
      .then((res) => setConfig(res))
      .catch(() => setConfig(null));
  }, [open, server, wallet, calibration]);

  if (!open) return null;

  const ingestUrl = `${window.location.origin}${config?.ingestPath ?? '/api/agent/ingest'}`;
  const watcherCmd = config
    ? `powershell -ExecutionPolicy Bypass -File .\\watcher\\albionhub-watcher.ps1 -Url "${ingestUrl}" -ApiKey "${config.agentToken}" -Server ${server}`
    : '';

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRotateKey = async () => {
    setRotating(true);
    try {
      const nextToken = await rotateAgentKey();
      setConfig((prev) => (prev ? { ...prev, agentToken: nextToken } : prev));
    } finally {
      setRotating(false);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const gold = goldBalance.trim() ? Number(goldBalance) : undefined;
    const silver = silverBalance.trim() ? Number(silverBalance) : undefined;
    const spread = spreadPercent.trim() ? Number(spreadPercent) : undefined;

    setSaving(true);
    setError(null);
    try {
      await submitQuickInGameUpdate({
        server,
        goldBalance: gold,
        silverBalance: silver,
        spreadPercent: spread,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save update.');
    } finally {
      setSaving(false);
    }
  };

  const estSpreadSilver =
    currentPrice && Number.isFinite(Number(spreadPercent))
      ? Math.round((currentPrice * Number(spreadPercent)) / 100)
      : null;

  return (
    <div
      className="modal d-block"
      tabIndex={-1}
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-lg modal-dialog-centered"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content metis-card border">
          <div className="modal-header border-bottom" style={{ borderColor: 'var(--hairline)' }}>
            <div>
              <h5 className="modal-title fw-bold d-flex align-items-center gap-2">
                <i className="bi bi-wallet2 text-primary" />
                Wallet &amp; Auto Watcher ({serverLabel})
              </h5>
              <div className="text-body-secondary small">
                Auto-sync your personal Gold &amp; Silver wallet via Windows Built-in OCR (ToS-safe)
              </div>
            </div>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>

          <div className="modal-body">
            {/* Tabs */}
            <ul className="nav nav-pills nav-fill mb-3 p-1 rounded-2" style={{ backgroundColor: 'var(--surface-sunken)' }}>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link py-1 small fw-semibold ${tab === 'watcher' ? 'active' : ''}`}
                  onClick={() => setTab('watcher')}
                >
                  <i className="bi bi-eye me-1" />
                  Auto Screen Watcher (PC)
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link py-1 small fw-semibold ${tab === 'manual' ? 'active' : ''}`}
                  onClick={() => setTab('manual')}
                >
                  <i className="bi bi-sliders me-1" />
                  Manual Wallet &amp; Spread
                </button>
              </li>
            </ul>

            {tab === 'watcher' ? (
              <div className="d-flex flex-column gap-3">
                <div className="small text-body-secondary">
                  Download your pre-configured <strong>Windows OCR Auto Watcher (.zip)</strong> —
                  contains your personal API key &amp; server URL ready to run. Just extract and
                  double-click <code>start-watcher.bat</code>!
                </div>

                <div className="d-flex flex-wrap align-items-center gap-2">
                  <a
                    href={config?.downloadPath ?? `/api/agent/download?server=${server}`}
                    className="btn btn-primary d-inline-flex align-items-center gap-2 fw-semibold"
                  >
                    <i className="bi bi-download" />
                    Download Watcher (.zip)
                  </a>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                    disabled={rotating || !config}
                    onClick={() => void handleRotateKey()}
                    title="Invalidate old key and generate a new personal API key"
                  >
                    <i className="bi bi-arrow-repeat" />
                    {rotating ? 'Rotating...' : 'Rotate API Key'}
                  </button>
                </div>

                <div>
                  <label className="form-label small fw-semibold text-body-secondary mb-1">
                    Or run manually in PowerShell
                  </label>
                  <div className="input-group input-group-sm">
                    <input
                      type="text"
                      className="form-control font-mono"
                      value={watcherCmd}
                      readOnly
                    />
                    <button
                      type="button"
                      className="btn btn-outline-primary"
                      onClick={() => void copyText('cmd', watcherCmd)}
                    >
                      {copied === 'cmd' ? 'Copied!' : 'Copy Cmd'}
                    </button>
                  </div>
                </div>

                <div className="row g-2">
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold text-body-secondary mb-1">
                      Ingest URL
                    </label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      value={ingestUrl}
                      readOnly
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold text-body-secondary mb-1">
                      Personal API Key (<code>X-Agent-Key</code>)
                    </label>
                    <div className="input-group input-group-sm">
                      <input
                        type="text"
                        className="form-control font-mono"
                        value={config?.agentToken ?? ''}
                        readOnly
                      />
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        onClick={() => void copyText('key', config?.agentToken ?? '')}
                      >
                        {copied === 'key' ? 'Copied!' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>
                <div
                  className="p-2 rounded-2 border d-flex flex-wrap align-items-center justify-content-between gap-2"
                  style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-sunken)' }}
                >
                  <div className="small text-body-secondary">
                    <strong className="text-body">Optional — Faster Market &amp; Gold Updates:</strong>{' '}
                    Run the official <strong>Albion Data Client</strong> while playing to upload fresh
                    hourly Gold &amp; Market prices to AODP.
                  </div>
                  <a
                    href="https://www.albion-online-data.com/client"
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-outline-warning text-nowrap"
                  >
                    <i className="bi bi-box-arrow-up-right me-1" />
                    Albion Data Client
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleManualSubmit(e)} className="d-flex flex-column gap-3">
                <div className="row g-2">
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold text-body-secondary mb-1">
                      My Gold Balance
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-sm font-mono"
                      placeholder="e.g. 271"
                      min={0}
                      value={goldBalance}
                      onChange={(e) => setGoldBalance(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold text-body-secondary mb-1">
                      My Silver Balance
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-sm font-mono"
                      placeholder="e.g. 132072"
                      min={0}
                      value={silverBalance}
                      onChange={(e) => setSilverBalance(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold text-body-secondary mb-1">
                      Server Spread (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={10}
                      className="form-control form-control-sm font-mono"
                      value={spreadPercent}
                      onChange={(e) => setSpreadPercent(e.target.value)}
                    />
                  </div>
                </div>

                {estSpreadSilver !== null && (
                  <div className="text-body-secondary small">
                    At current AODP price ({currentPrice?.toLocaleString('en-US')} Silver),{' '}
                    <strong>{spreadPercent}%</strong> spread ≈{' '}
                    <strong className="font-mono">{estSpreadSilver} Silver</strong> between Auto Buy
                    &amp; Auto Sell.
                  </div>
                )}

                {error && <div className="alert alert-danger py-2 px-3 small mb-0">{error}</div>}

                <div className="d-flex justify-content-end gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                    {saving ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
