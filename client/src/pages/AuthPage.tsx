import { useState, type FormEvent } from 'react';
import { loginAccount, registerAccount } from '../services/goldApi';
import type { AuthUser } from '../types/gold';

interface AuthPageProps {
  mode: 'login' | 'register';
  googleEnabled: boolean;
  onSwitchMode: (nextMode: 'login' | 'register') => void;
  onBack: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthPage({
  mode,
  googleEnabled,
  onSwitchMode,
  onBack,
  onAuthenticated,
}: AuthPageProps) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const user =
        mode === 'register'
          ? await registerAccount({ email, displayName: username, password })
          : await loginAccount({ email, password });
      setPassword('');
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleClick = () => {
    if (!googleEnabled) {
      setNotice(
        'Google SSO is not configured yet on this server. Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in /etc/albionhub/env on the VPS to enable it.'
      );
      return;
    }
    window.location.href = '/api/auth/google';
  };

  return (
    <div className="auth-screen">
      <button
        type="button"
        className="btn btn-sm auth-back-btn"
        onClick={onBack}
      >
        <i className="bi bi-arrow-left me-1" />
        Back to Dashboard
      </button>

      <div className="auth-card">
        {/* Stylized 'A' Emblem */}
        <div className="auth-emblem mx-auto mb-3" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="albionA" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="55%" stopColor="#cbd5e1" />
                <stop offset="100%" stopColor="#64748b" />
              </linearGradient>
            </defs>
            <path
              d="M16 4L6 27H10.2L12.6 21.2H19.4L21.8 27H26L16 4ZM13.9 18L16 12.6L18.1 18H13.9Z"
              fill="url(#albionA)"
            />
          </svg>
        </div>

        <h1 className="auth-title text-center mb-1">Albion Online Hub</h1>
        <p className="auth-subtitle text-center mb-4">
          Market Analysis &amp; Crafting Optimization
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="d-flex flex-column gap-3">
          {mode === 'register' && (
            <div>
              <label className="auth-label" htmlFor="auth-username">
                USERNAME
              </label>
              <div className="auth-input-wrap">
                <i className="bi bi-person-fill auth-input-icon" />
                <input
                  id="auth-username"
                  type="text"
                  className="auth-input"
                  placeholder="e.g., AlbionLegend420"
                  minLength={2}
                  maxLength={50}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          <div>
            <label className="auth-label" htmlFor="auth-email">
              EMAIL
            </label>
            <div className="auth-input-wrap">
              <i className="bi bi-envelope-fill auth-input-icon" />
              <input
                id="auth-email"
                type="email"
                className="auth-input"
                placeholder="name@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <div className="d-flex align-items-center justify-content-between mb-1">
              <label className="auth-label mb-0" htmlFor="auth-password">
                PASSWORD
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() =>
                    setNotice('Password reset via email is not enabled yet. Contact the server admin if you forgot your password.')
                  }
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="auth-input-wrap">
              <i className="bi bi-lock-fill auth-input-icon" />
              <input
                id="auth-password"
                type="password"
                className="auth-input"
                placeholder={mode === 'register' ? 'Min. 8 characters' : '••••••••'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          {error && (
            <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
              {error}
            </div>
          )}

          {notice && (
            <div className="alert alert-info py-2 px-3 small mb-0" role="status">
              {notice}
            </div>
          )}

          <button type="submit" className="auth-submit-btn mt-1" disabled={submitting}>
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : 'Sign Up'}
          </button>
        </form>

        <div className="text-center mt-3 auth-switch-text">
          {mode === 'login' ? (
            <>
              Don&apos;t have an account?{' '}
              <button
                type="button"
                className="auth-link-btn fw-semibold"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  onSwitchMode('register');
                }}
              >
                Sign Up
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                className="auth-link-btn fw-semibold"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  onSwitchMode('login');
                }}
              >
                Sign In
              </button>
            </>
          )}
        </div>

        {mode === 'login' && (
          <>
            <div className="auth-divider my-3">
              <span>OR</span>
            </div>

            <button
              type="button"
              className="auth-google-btn"
              onClick={handleGoogleClick}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.8-.07-1.56-.21-2.3H12v4.36h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.67z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.29 14.29A7.18 7.18 0 0 1 4.91 12c0-.79.14-1.56.38-2.29V6.61H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
                />
              </svg>
              <span>Sign in with Google</span>
            </button>
          </>
        )}

        <p className="auth-footer text-center mt-4 mb-0">
          By signing in, you agree to our{' '}
          <span className="auth-footer-link">terms of service</span> and usage limits.
        </p>
      </div>
    </div>
  );
}
