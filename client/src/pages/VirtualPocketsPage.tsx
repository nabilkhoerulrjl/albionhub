import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QuickUpdateModal } from '../components/QuickUpdateModal';
import {
  applyAutoDeltaToPocket,
  cancelAutoDeltaSession,
  createVirtualPocket,
  deleteVirtualPocket,
  fetchPocketsOverview,
  startAutoDeltaSession,
  transactVirtualPocket,
  transferVirtualPocket,
  updateVirtualPocket,
} from '../services/farmingApi';
import { subscribeGoldStream } from '../services/goldApi';
import type { AlbionServerId, AuthUser } from '../types/gold';
import type {
  PocketTxType,
  PocketsOverviewResponse,
  VirtualPocket,
} from '../types/pockets';

interface VirtualPocketsPageProps {
  server: AlbionServerId;
  user: AuthUser | null;
  onRequireAuth: () => void;
  onNavigateFarming: () => void;
  onSseConnectionChange: (connected: boolean) => void;
}

const POCKET_ICON_OPTIONS = [
  { id: 'bi-wallet2', label: 'Wallet' },
  { id: 'bi-shield-check', label: 'Repair / Gear' },
  { id: 'bi-arrow-repeat', label: 'Working Capital' },
  { id: 'bi-safe2', label: 'Business Vault' },
  { id: 'bi-piggy-bank', label: 'Savings' },
  { id: 'bi-flower1', label: 'Farming / Herbs' },
  { id: 'bi-hammer', label: 'Crafting' },
  { id: 'bi-gem', label: 'Premium / Goal' },
];

const POCKET_COLOR_OPTIONS = [
  '#2563eb',
  '#0891b2',
  '#16a34a',
  '#d97706',
  '#dc2626',
  '#8b5cf6',
  '#ec4899',
  '#64748b',
];

function fmt(value: number | null | undefined): string {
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

function txBadgeMeta(txType: PocketTxType): { label: string; cls: string } {
  switch (txType) {
    case 'allocate':
      return { label: 'Allocate', cls: 'text-bg-primary bg-opacity-10 text-primary border border-primary-subtle' };
    case 'withdraw':
      return { label: 'Withdraw', cls: 'text-bg-secondary bg-opacity-10 text-body-secondary border' };
    case 'income':
      return { label: 'Income', cls: 'text-bg-success bg-opacity-10 text-success border border-success-subtle' };
    case 'expense':
      return { label: 'Expense', cls: 'text-bg-danger bg-opacity-10 text-danger border border-danger-subtle' };
    case 'transfer_in':
      return { label: 'Transfer In', cls: 'text-bg-info bg-opacity-10 text-info border border-info-subtle' };
    case 'transfer_out':
      return { label: 'Transfer Out', cls: 'text-bg-warning bg-opacity-10 text-warning border border-warning-subtle' };
    case 'crop_plant':
      return { label: 'Seed Escrow', cls: 'text-bg-warning bg-opacity-10 text-warning border border-warning-subtle' };
    case 'crop_refund':
      return { label: 'Cycle Refund', cls: 'text-bg-info bg-opacity-10 text-info border border-info-subtle' };
    case 'principal_return':
      return { label: 'Modal Balik', cls: 'text-bg-primary bg-opacity-10 text-primary border border-primary-subtle' };
    case 'profit_split':
      return { label: 'Harvest Profit', cls: 'text-bg-success bg-opacity-10 text-success border border-success-subtle' };
  }
}

export function VirtualPocketsPage({
  server,
  user,
  onRequireAuth,
  onNavigateFarming,
  onSseConnectionChange,
}: VirtualPocketsPageProps) {
  const [data, setData] = useState<PocketsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [watcherModalOpen, setWatcherModalOpen] = useState(false);

  // Active drawer / form mode
  const [activeAction, setActiveAction] = useState<
    | null
    | { kind: 'create' }
    | { kind: 'edit'; pocket: VirtualPocket }
    | { kind: 'transact'; pocket: VirtualPocket; defaultType: 'allocate' | 'withdraw' | 'expense' | 'income' }
    | { kind: 'transfer'; fromPocketId: string }
  >(null);

  // Create / Edit Pocket form fields
  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState('bi-wallet2');
  const [formColor, setFormColor] = useState('#8b5cf6');
  const [formInitial, setFormInitial] = useState('');
  const [formTarget, setFormTarget] = useState('');

  // Transact / Transfer form fields
  const [txType, setTxType] = useState<'allocate' | 'withdraw' | 'expense' | 'income'>('allocate');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');
  const [toPocketId, setToPocketId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Auto-Delta fields
  const [deltaPocketId, setDeltaPocketId] = useState('');
  const [deltaNote, setDeltaNote] = useState('');
  const [filterPocketId, setFilterPocketId] = useState<string>('all');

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
        const res = await fetchPocketsOverview(server, signal);
        setData(res);
        if (!deltaPocketId && res.pockets.length > 0) {
          setDeltaPocketId(res.pockets[0].id);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load Virtual Pockets.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [server, user, deltaPocketId]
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
      onUpdate: () => {
        void loadOverview(undefined, true);
      },
    });
    return () => {
      unsubscribe();
      onSseConnectionChange(false);
    };
  }, [server, user, loadOverview, onSseConnectionChange]);

  if (!user) {
    return (
      <div className="container-fluid px-0" style={{ maxWidth: '1440px' }}>
        <section className="metis-card p-5 text-center">
          <i className="bi bi-safe2-fill text-primary fs-1 d-block mb-3" />
          <h1 className="h4 fw-bold mb-2">Virtual Pockets — Albion Financial Separation</h1>
          <p className="text-body-secondary mx-auto mb-4" style={{ maxWidth: '540px' }}>
            Split your single in-game Albion Silver wallet into dedicated virtual pockets — Working
            Capital, Business Cash, Profit Savings, Repair Fund, or any custom goal — synced live
            with Watcher v2.0 and integrated with Island Farming.
          </p>
          <button type="button" className="btn btn-primary" onClick={onRequireAuth}>
            <i className="bi bi-person-circle me-2" />
            Sign In to Manage Virtual Pockets
          </button>
        </section>
      </div>
    );
  }

  const openCreateForm = () => {
    setFormName('');
    setFormIcon('bi-shield-check');
    setFormColor('#8b5cf6');
    setFormInitial('');
    setFormTarget('');
    setError(null);
    setActiveAction({ kind: 'create' });
  };

  const openEditForm = (p: VirtualPocket) => {
    setFormName(p.name);
    setFormIcon(p.icon);
    setFormColor(p.color);
    setFormTarget(p.targetAmount ? String(p.targetAmount) : '');
    setConfirmDeleteId(null);
    setError(null);
    setActiveAction({ kind: 'edit', pocket: p });
  };

  const openTransactForm = (
    p: VirtualPocket,
    defaultType: 'allocate' | 'withdraw' | 'expense' | 'income'
  ) => {
    setTxType(defaultType);
    setTxAmount('');
    setTxNote('');
    setError(null);
    setActiveAction({ kind: 'transact', pocket: p, defaultType });
  };

  const openTransferForm = (from: VirtualPocket) => {
    const other = data?.pockets.find((x) => x.id !== from.id);
    setToPocketId(other?.id ?? '');
    setTxAmount('');
    setTxNote('');
    setError(null);
    setActiveAction({ kind: 'transfer', fromPocketId: from.id });
  };

  const handleSavePocket = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAction) return;
    setSubmitting(true);
    setError(null);
    try {
      if (activeAction.kind === 'create') {
        const res = await createVirtualPocket({
          server,
          name: formName,
          icon: formIcon,
          color: formColor,
          initialBalance: formInitial ? Number(formInitial) : 0,
          targetAmount: formTarget ? Number(formTarget) : null,
        });
        setData(res.overview);
        setNotice(`Pocket "${res.pocket.name}" created.`);
      } else if (activeAction.kind === 'edit') {
        const res = await updateVirtualPocket(activeAction.pocket.id, {
          server,
          name: formName,
          icon: formIcon,
          color: formColor,
          targetAmount: formTarget ? Number(formTarget) : null,
        });
        setData(res.overview);
        setNotice(`Pocket "${res.pocket.name}" updated.`);
      }
      setActiveAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pocket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCustomPocket = async (pocketId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const next = await deleteVirtualPocket(pocketId, server);
      setData(next);
      setConfirmDeleteId(null);
      setActiveAction(null);
      setNotice('Custom pocket deleted (any remaining balance returned to Unallocated Silver).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete pocket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTransact = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAction || activeAction.kind !== 'transact') return;
    setSubmitting(true);
    setError(null);
    try {
      const next = await transactVirtualPocket({
        server,
        pocketId: activeAction.pocket.id,
        txType,
        amount: Number(txAmount),
        note: txNote.trim() || undefined,
      });
      setData(next);
      setActiveAction(null);
      setNotice('Pocket balance updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAction || activeAction.kind !== 'transfer') return;
    setSubmitting(true);
    setError(null);
    try {
      const next = await transferVirtualPocket({
        server,
        fromPocketId: activeAction.fromPocketId,
        toPocketId,
        amount: Number(txAmount),
        note: txNote.trim() || undefined,
      });
      setData(next);
      setActiveAction(null);
      setNotice('Funds transferred between pockets.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartDelta = async () => {
    setError(null);
    try {
      const next = await startAutoDeltaSession(server);
      setData(next);
      setNotice(
        'Auto-Delta session started! Buy/sell/repair in Albion Online, then open "Get Gold!" for 3 seconds so Watcher v2.0 syncs your new Silver.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Auto-Delta.');
    }
  };

  const handleCancelDelta = async () => {
    try {
      const next = await cancelAutoDeltaSession(server);
      setData(next);
      setNotice(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel Auto-Delta.');
    }
  };

  const handleApplyDelta = async (e: FormEvent) => {
    e.preventDefault();
    if (!deltaPocketId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await applyAutoDeltaToPocket({
        server,
        pocketId: deltaPocketId,
        note: deltaNote.trim() || undefined,
      });
      setData(res.overview);
      setDeltaNote('');
      setNotice(
        `Applied ${res.appliedDelta >= 0 ? '+' : ''}${fmt(res.appliedDelta)} Silver to selected pocket!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply Auto-Delta.');
    } finally {
      setSubmitting(false);
    }
  };

  const summary = data?.summary;
  const unallocated = summary?.unallocatedSilver ?? 0;
  const isDeficit = unallocated < 0;

  const filteredTx = (data?.transactions ?? []).filter(
    (t) => filterPocketId === 'all' || t.pocketId === filterPocketId
  );

  return (
    <div className="container-fluid px-0" style={{ maxWidth: '1440px' }}>
      {/* Page Header & Total Net Worth Hero */}
      <section className="metis-card p-3 mb-3">
        <div className="d-flex flex-wrap align-items-start justify-content-between gap-3">
          <div>
            <div className="d-flex align-items-center gap-2 mb-1">
              <span className="gold-coin-icon">
                <i className="bi bi-safe2-fill" />
              </span>
              <div>
                <h1 className="h5 mb-0 fw-bold">Virtual Pockets</h1>
                <div className="text-body-secondary small">
                  Separate business capital, profit savings, repair funds &amp; personal cash on top of 1 Albion wallet
                </div>
              </div>
            </div>

            <div className="mt-2">
              <div className="text-body-secondary small">Combined Total Net Worth</div>
              <div className="d-flex flex-wrap align-items-baseline gap-2">
                <span className="font-mono fw-bold" style={{ fontSize: '2rem' }}>
                  {fmt(summary?.totalNetWorthSilver)}
                </span>
                <span className="text-body-secondary fw-semibold">Silver</span>
              </div>
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
              onClick={openCreateForm}
            >
              <i className="bi bi-plus-lg" />
              <span>New Custom Pocket</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={() => setWatcherModalOpen(true)}
            >
              <i className="bi bi-eye" />
              <span>Wallet &amp; Watcher</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-success d-inline-flex align-items-center gap-1"
              onClick={onNavigateFarming}
            >
              <i className="bi bi-flower1" />
              <span>Island Farming</span>
            </button>
          </div>
        </div>

        {/* 4 Breakdown Stat Chips */}
        <div className="row g-2 mt-2">
          <div className="col-6 col-lg-3">
            <div className="stat-chip w-100 h-100">
              <div className="stat-label">In-Game Silver (Watcher)</div>
              <div className="stat-value font-mono fs-6">{fmt(summary?.liveSilver)} Silver</div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                Allocated in pockets: {fmt(summary?.totalAllocatedSilver)}
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div
              className="stat-chip w-100 h-100"
              style={{
                backgroundColor: isDeficit ? 'var(--bearish-soft)' : 'var(--bullish-soft)',
                borderColor: isDeficit ? 'rgba(239,68,68,0.35)' : 'rgba(34,197,94,0.3)',
              }}
            >
              <div className="d-flex align-items-center justify-content-between">
                <span
                  className="stat-label"
                  style={{ color: isDeficit ? 'var(--bearish)' : 'var(--bullish)' }}
                >
                  Unallocated / Personal Cash
                </span>
                <span
                  className={`badge ${isDeficit ? 'text-bg-danger' : 'text-bg-success'}`}
                  style={{ fontSize: '0.62rem' }}
                >
                  {isDeficit ? 'DEFICIT!' : 'SAFE TO SPEND'}
                </span>
              </div>
              <div
                className="stat-value font-mono fs-6"
                style={{ color: isDeficit ? 'var(--bearish)' : 'var(--bullish)' }}
              >
                {unallocated > 0 ? '' : ''}
                {fmt(unallocated)} Silver
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                {isDeficit
                  ? 'Warning: In-game spending dipped into your pockets!'
                  : 'Free personal Silver outside business pockets'}
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div className="stat-chip w-100 h-100">
              <div className="stat-label">In-Crop Escrow &amp; Harvest Stock</div>
              <div className="stat-value font-mono fs-6 text-info">
                {fmt((summary?.activeCropEscrowSilver ?? 0) + (summary?.keptStockValueSilver ?? 0))}{' '}
                Silver
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                Growing: {fmt(summary?.activeCropEscrowSilver)} • Kept stock:{' '}
                {fmt(summary?.keptStockValueSilver)}
              </div>
            </div>
          </div>

          <div className="col-6 col-lg-3">
            <div
              className="stat-chip w-100 h-100"
              style={{ backgroundColor: 'var(--gold-soft)' }}
            >
              <div className="stat-label text-warning">Safe Asset Vault (Gold)</div>
              <div className="stat-value font-mono fs-6 text-warning">
                {fmt(summary?.liveGold)} Gold
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                ≈ {fmt(summary?.goldSafeVaultSilver)} Silver (@ {fmt(data?.goldSellBid)} Bid)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Delta Watcher Session Bar */}
      <section className="metis-card p-3 mb-3">
        {!data?.deltaSession ? (
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
            <div>
              <div className="fw-bold small d-flex align-items-center gap-2">
                <i className="bi bi-lightning-charge-fill text-warning" />
                <span>Auto-Delta Session Tracker (Zero Manual Typing)</span>
              </div>
              <div className="text-body-secondary" style={{ fontSize: '0.76rem' }}>
                Start a session before buying gear/repairing/claiming market sales, then open{' '}
                <strong>Get Gold!</strong> in-game for 3s to auto-capture the exact Silver difference.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-warning text-dark fw-semibold"
              onClick={() => void handleStartDelta()}
            >
              <i className="bi bi-play-fill me-1" />
              Start Auto-Delta Session
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleApplyDelta(e)}>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
              <div className="d-flex flex-wrap align-items-center gap-3">
                <span className="badge text-bg-warning text-dark">
                  <i className="bi bi-record-circle me-1" />
                  SESSION ACTIVE
                </span>
                <span className="small text-body-secondary">
                  Start: <strong className="font-mono text-body">{fmt(data.deltaSession.startSilver)}</strong>
                </span>
                <span className="small text-body-secondary">
                  Now: <strong className="font-mono text-body">{fmt(data.deltaSession.currentSilver)}</strong>
                </span>
                <span className="small">
                  Delta:{' '}
                  <strong
                    className="font-mono"
                    style={{
                      color:
                        data.deltaSession.deltaSilver > 0
                          ? 'var(--bullish)'
                          : data.deltaSession.deltaSilver < 0
                            ? 'var(--bearish)'
                            : 'var(--ink-primary)',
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
                onClick={() => void handleCancelDelta()}
              >
                Cancel Session
              </button>
            </div>

            <div className="row g-2 align-items-center">
              <div className="col-sm-4">
                <select
                  className="form-select form-select-sm"
                  value={deltaPocketId}
                  onChange={(e) => setDeltaPocketId(e.target.value)}
                >
                  {(data.pockets ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {data.deltaSession!.deltaSilver >= 0 ? 'Credit (+)' : 'Deduct (-)'} → {p.name} (
                      {fmt(p.balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-sm-5">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Optional note (e.g. Gear repair after Mists)"
                  maxLength={120}
                  value={deltaNote}
                  onChange={(e) => setDeltaNote(e.target.value)}
                />
              </div>
              <div className="col-sm-3 d-grid">
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  disabled={submitting || data.deltaSession.deltaSilver === 0}
                >
                  Apply Delta to Pocket
                </button>
              </div>
            </div>
          </form>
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

      {/* Active Inline Form Drawer (Create / Edit / Transact / Transfer) */}
      {activeAction && (
        <section
          className="metis-card p-3 mb-3 border"
          style={{ borderColor: 'var(--bs-primary)' }}
        >
          {(activeAction.kind === 'create' || activeAction.kind === 'edit') && (
            <form onSubmit={(e) => void handleSavePocket(e)}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <h2 className="h6 mb-0 fw-bold">
                  {activeAction.kind === 'create'
                    ? 'Create New Custom Pocket'
                    : `Edit Pocket — ${activeAction.pocket.name}`}
                </h2>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setActiveAction(null)}
                />
              </div>

              <div className="row g-2 mb-3">
                <div className="col-md-4">
                  <label className="form-label small text-body-secondary mb-1">Pocket Name</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. Dana Repair & PvP Gear"
                    maxLength={60}
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    required
                  />
                </div>

                <div className="col-md-3">
                  <label className="form-label small text-body-secondary mb-1">Icon</label>
                  <select
                    className="form-select form-select-sm"
                    value={formIcon}
                    onChange={(e) => setFormIcon(e.target.value)}
                  >
                    {POCKET_ICON_OPTIONS.map((ic) => (
                      <option key={ic.id} value={ic.id}>
                        {ic.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-md-2">
                  <label className="form-label small text-body-secondary mb-1">Accent Color</label>
                  <div className="d-flex align-items-center gap-1 flex-wrap pt-1">
                    {POCKET_COLOR_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => setFormColor(c)}
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          backgroundColor: c,
                          border: formColor === c ? '2px solid #fff' : '1px solid transparent',
                        }}
                      />
                    ))}
                  </div>
                </div>

                {activeAction.kind === 'create' && (
                  <div className="col-md-3">
                    <label className="form-label small text-body-secondary mb-1">
                      Initial Allocation (Optional)
                    </label>
                    <input
                      type="number"
                      className="form-control form-control-sm font-mono"
                      min={0}
                      placeholder="0 Silver"
                      value={formInitial}
                      onChange={(e) => setFormInitial(e.target.value)}
                    />
                  </div>
                )}

                <div className="col-md-3">
                  <label className="form-label small text-body-secondary mb-1">
                    Target Goal Silver (Optional)
                  </label>
                  <input
                    type="number"
                    className="form-control form-control-sm font-mono"
                    min={0}
                    placeholder="e.g. 30000000 (Premium)"
                    value={formTarget}
                    onChange={(e) => setFormTarget(e.target.value)}
                  />
                </div>
              </div>

              <div className="d-flex align-items-center justify-content-between">
                <div>
                  {activeAction.kind === 'edit' && !activeAction.pocket.isSystem && (
                    <>
                      {confirmDeleteId === activeAction.pocket.id ? (
                        <span className="d-inline-flex align-items-center gap-2">
                          <span className="small text-danger">Delete this custom pocket?</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger py-0 px-2"
                            disabled={submitting}
                            onClick={() => void handleDeleteCustomPocket(activeAction.pocket.id)}
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary py-0 px-2"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => setConfirmDeleteId(activeAction.pocket.id)}
                        >
                          <i className="bi bi-trash me-1" />
                          Delete Pocket
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => setActiveAction(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
                    {submitting ? 'Saving...' : 'Save Pocket'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {activeAction.kind === 'transact' && (
            <form onSubmit={(e) => void handleSubmitTransact(e)}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <h2 className="h6 mb-0 fw-bold">
                  Adjust Balance — {activeAction.pocket.name} (Current:{' '}
                  {fmt(activeAction.pocket.balance)} Silver)
                </h2>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setActiveAction(null)}
                />
              </div>

              <div className="row g-2 align-items-end">
                <div className="col-sm-3">
                  <label className="form-label small text-body-secondary mb-1">Action</label>
                  <select
                    className="form-select form-select-sm"
                    value={txType}
                    onChange={(e) =>
                      setTxType(
                        e.target.value as 'allocate' | 'withdraw' | 'expense' | 'income'
                      )
                    }
                  >
                    <option value="allocate">+ Allocate from Personal Cash</option>
                    <option value="withdraw">- Release to Personal Cash</option>
                    <option value="expense">- Spend / Expense (e.g. Repair)</option>
                    <option value="income">+ Direct Income into Pocket</option>
                  </select>
                </div>

                <div className="col-sm-3">
                  <label className="form-label small text-body-secondary mb-1 d-flex justify-content-between">
                    <span>Amount (Silver)</span>
                    {txType === 'allocate' && unallocated > 0 && (
                      <button
                        type="button"
                        className="btn btn-link p-0 text-decoration-none"
                        style={{ fontSize: '0.7rem' }}
                        onClick={() => setTxAmount(String(unallocated))}
                      >
                        Max ({fmt(unallocated)})
                      </button>
                    )}
                    {(txType === 'withdraw' || txType === 'expense') &&
                      activeAction.pocket.balance > 0 && (
                        <button
                          type="button"
                          className="btn btn-link p-0 text-decoration-none"
                          style={{ fontSize: '0.7rem' }}
                          onClick={() => setTxAmount(String(activeAction.pocket.balance))}
                        >
                          Max ({fmt(activeAction.pocket.balance)})
                        </button>
                      )}
                  </label>
                  <input
                    type="number"
                    className="form-control form-control-sm font-mono"
                    min={1}
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="col-sm-4">
                  <label className="form-label small text-body-secondary mb-1">Note</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Optional note"
                    maxLength={140}
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                  />
                </div>

                <div className="col-sm-2 d-grid">
                  <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
                    {submitting ? 'Saving...' : 'Confirm'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {activeAction.kind === 'transfer' && (
            <form onSubmit={(e) => void handleSubmitTransfer(e)}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <h2 className="h6 mb-0 fw-bold">Transfer Funds Between Pockets</h2>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  onClick={() => setActiveAction(null)}
                />
              </div>

              <div className="row g-2 align-items-end">
                <div className="col-sm-3">
                  <label className="form-label small text-body-secondary mb-1">From Pocket</label>
                  <select
                    className="form-select form-select-sm"
                    value={activeAction.fromPocketId}
                    onChange={(e) =>
                      setActiveAction({ kind: 'transfer', fromPocketId: e.target.value })
                    }
                  >
                    {(data?.pockets ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({fmt(p.balance)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-sm-3">
                  <label className="form-label small text-body-secondary mb-1">To Pocket</label>
                  <select
                    className="form-select form-select-sm"
                    value={toPocketId}
                    onChange={(e) => setToPocketId(e.target.value)}
                  >
                    {(data?.pockets ?? [])
                      .filter((p) => p.id !== activeAction.fromPocketId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({fmt(p.balance)})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="col-sm-2">
                  <label className="form-label small text-body-secondary mb-1">Amount</label>
                  <input
                    type="number"
                    className="form-control form-control-sm font-mono"
                    min={1}
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="col-sm-2">
                  <label className="form-label small text-body-secondary mb-1">Note</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. Scale up farm"
                    maxLength={120}
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                  />
                </div>

                <div className="col-sm-2 d-grid">
                  <button type="submit" className="btn btn-sm btn-primary" disabled={submitting}>
                    {submitting ? 'Moving...' : 'Transfer'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Dynamic Pockets Cards Grid */}
      <div className="row g-3 mb-3">
        {loading && !data ? (
          <div className="col-12 text-center py-5 text-body-secondary">
            <div className="spinner-border spinner-border-sm me-2" />
            Loading Virtual Pockets...
          </div>
        ) : (
          <>
            {(data?.pockets ?? []).map((p) => {
              const pct =
                p.targetAmount && p.targetAmount > 0
                  ? Math.min(100, Math.round((p.balance / p.targetAmount) * 100))
                  : null;

              return (
                <div key={p.id} className="col-md-6 col-xl-4">
                  <section
                    className="metis-card p-3 h-100 d-flex flex-column justify-content-between"
                    style={{ borderTop: `3px solid ${p.color}` }}
                  >
                    <div>
                      <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                        <div className="d-flex align-items-center gap-2 min-w-0">
                          <span
                            className="d-inline-flex align-items-center justify-content-center rounded-2 flex-shrink-0"
                            style={{
                              width: '34px',
                              height: '34px',
                              backgroundColor: `${p.color}22`,
                              color: p.color,
                              fontSize: '1.05rem',
                            }}
                          >
                            <i className={`bi ${p.icon}`} />
                          </span>
                          <div className="min-w-0">
                            <h2 className="h6 mb-0 fw-bold text-truncate">{p.name}</h2>
                            <span className="text-body-secondary" style={{ fontSize: '0.7rem' }}>
                              {p.slugRole === 'working_capital'
                                ? 'Active Seed & Working Capital'
                                : p.slugRole === 'business_cash'
                                  ? 'Operational Reserve Cash'
                                  : p.slugRole === 'profit_vault'
                                    ? 'Accumulated Net Profit'
                                    : 'Custom Pocket'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary py-0 px-2"
                          title="Edit pocket name, icon, color, or goal"
                          onClick={() => openEditForm(p)}
                        >
                          <i className="bi bi-gear" />
                        </button>
                      </div>

                      <div className="my-2">
                        <div className="font-mono fw-bold fs-4">{fmt(p.balance)} Silver</div>
                        {pct !== null && (
                          <div className="mt-2">
                            <div
                              className="d-flex justify-content-between text-body-secondary mb-1"
                              style={{ fontSize: '0.72rem' }}
                            >
                              <span>Goal: {fmt(p.targetAmount)} Silver</span>
                              <span className="font-mono">{pct}%</span>
                            </div>
                            <div className="progress" style={{ height: '6px' }}>
                              <div
                                className="progress-bar"
                                role="progressbar"
                                style={{ width: `${pct}%`, backgroundColor: p.color }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="d-flex flex-wrap gap-1 pt-2 border-top" style={{ borderColor: 'var(--hairline)' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary py-0 px-2 flex-fill"
                        style={{ fontSize: '0.74rem', height: '28px' }}
                        onClick={() => openTransactForm(p, 'allocate')}
                      >
                        + Top Up
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger py-0 px-2 flex-fill"
                        style={{ fontSize: '0.74rem', height: '28px' }}
                        onClick={() => openTransactForm(p, 'expense')}
                      >
                        - Spend
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary py-0 px-2 flex-fill"
                        style={{ fontSize: '0.74rem', height: '28px' }}
                        onClick={() => openTransferForm(p)}
                      >
                        ⇄ Transfer
                      </button>
                    </div>
                  </section>
                </div>
              );
            })}

            {/* Add New Custom Pocket Card */}
            <div className="col-md-6 col-xl-4">
              <button
                type="button"
                onClick={openCreateForm}
                className="metis-card p-3 w-100 h-100 d-flex flex-column align-items-center justify-content-center text-center border-dashed bg-transparent"
                style={{
                  minHeight: '155px',
                  borderStyle: 'dashed',
                  cursor: 'pointer',
                  color: 'var(--ink-secondary)',
                }}
              >
                <i className="bi bi-plus-circle fs-3 text-primary mb-2" />
                <div className="fw-bold small">Create New Custom Pocket</div>
                <div className="text-body-secondary" style={{ fontSize: '0.74rem' }}>
                  Add Repair Fund, PvP Gear, Premium Goal, Crafting Capital, etc.
                </div>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Pocket Transactions Ledger */}
      <section className="metis-card p-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h2 className="h6 mb-0 fw-bold">Pocket Mutation Ledger</h2>
            <div className="text-body-secondary" style={{ fontSize: '0.75rem' }}>
              Complete audit trail of manual allocations, transfers, Auto-Delta sessions &amp; Island Farming settlements
            </div>
          </div>

          <select
            className="form-select form-select-sm"
            style={{ width: 'auto', minWidth: '180px' }}
            value={filterPocketId}
            onChange={(e) => setFilterPocketId(e.target.value)}
          >
            <option value="all">All Pockets</option>
            {(data?.pockets ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {filteredTx.length === 0 ? (
          <div className="text-center py-4 text-body-secondary small border rounded-2" style={{ borderColor: 'var(--hairline)' }}>
            No pocket mutations recorded yet. Top up your Working Capital orBusiness Cash to get started!
          </div>
        ) : (
          <div className="table-responsive" style={{ maxHeight: '360px' }}>
            <table className="table table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr className="text-body-secondary">
                  <th>Date</th>
                  <th>Pocket</th>
                  <th>Type</th>
                  <th className="text-end">Amount</th>
                  <th className="text-end">Pocket Balance</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {filteredTx.map((tx) => {
                  const meta = txBadgeMeta(tx.txType);
                  return (
                    <tr key={tx.id}>
                      <td className="text-body-secondary text-nowrap">{formatDate(tx.createdAt)}</td>
                      <td className="fw-semibold text-nowrap">{tx.pocketName}</td>
                      <td>
                        <span className={`badge ${meta.cls}`}>{meta.label}</span>
                      </td>
                      <td
                        className="text-end font-mono fw-semibold text-nowrap"
                        style={{
                          color: tx.amount >= 0 ? 'var(--bullish)' : 'var(--bearish)',
                        }}
                      >
                        {tx.amount > 0 ? '+' : ''}
                        {fmt(tx.amount)}
                      </td>
                      <td className="text-end font-mono text-nowrap">{fmt(tx.balanceAfter)}</td>
                      <td className="text-body-secondary small">{tx.note ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <QuickUpdateModal
        open={watcherModalOpen}
        server={server}
        serverLabel={server.toUpperCase()}
        currentPrice={data?.goldSellBid ?? null}
        calibration={null}
        wallet={data?.wallet ?? null}
        onClose={() => setWatcherModalOpen(false)}
        onSaved={() => void loadOverview(undefined, true)}
      />
    </div>
  );
}
