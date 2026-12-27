import { useState, type FormEvent } from 'react';
import { loginAccount, registerAccount } from '../services/goldApi';
import type { AuthUser } from '../types/gold';

interface AuthModalProps {
  open: boolean;
  googleEnabled: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthModal({
  open,
  googleEnabled,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const user =
        mode === 'register'
          ? await registerAccount({ email, displayName, password })
          : await loginAccount({ email, password });
      setPassword('');
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal d-block"
      tabIndex={-1}
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.62)' }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-dialog-centered"
        style={{ maxWidth: '420px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content metis-card border">
          <div className="modal-header border-bottom" style={{ borderColor: 'var(--hairline)' }}>
            <div>
              <h5 className="modal-title fw-bold d-flex align-items-center gap-2">
                <i className="bi bi-shield-lock-fill text-primary" />
                {mode === 'login' ? 'Sign In to AlbionHub' : 'Create AlbionHub Account'}
              </h5>
              <div className="text-body-secondary small">
                Save private Price Alerts, Trade Journal &amp; Personal Wallet Watcher
              </div>
            </div>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>

          <div className="modal-body">
            {googleEnabled && (
              <>
                <a
                  href="/api/auth/google"
                  className="btn btn-outline-secondary w-100 d-flex align-items-center justify-content-center gap-2 mb-3 fw-semibold"
                >
                  <i className="bi bi-google text-danger" />
                  Continue with Google
                </a>
                <div className="d-flex align-items-center gap-2 text-body-secondary small mb-3">
                  <hr className="flex-grow-1 my-0" />
                  <span>or with email</span>
                  <hr className="flex-grow-1 my-0" />
                </div>
              </>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="d-flex flex-column gap-3">
              {mode === 'register' && (
                <div>
                  <label className="form-label small fw-semibold text-body-secondary mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. Nabil"
                    minLength={2}
                    maxLength={50}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>
              )}

              <div>
                <label className="form-label small fw-semibold text-body-secondary mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  className="form-control form-control-sm"
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="form-label small fw-semibold text-body-secondary mb-1">
                  Password
                </label>
                <input
                  type="password"
                  className="form-control form-control-sm"
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Your password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {error && <div className="alert alert-danger py-2 px-3 small mb-0">{error}</div>}

              <button type="submit" className="btn btn-primary w-100 fw-semibold" disabled={submitting}>
                {submitting
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>

            <div className="text-center mt-3 small text-body-secondary">
              {mode === 'login' ? (
                <>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                  >
                    Register
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
