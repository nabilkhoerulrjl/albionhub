import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  SERVER_OPTIONS,
  type AlbionServerId,
  type AuthUser,
  type ThemeMode,
} from '../types/gold';

export type NavPageId = 'gold' | 'pockets' | 'farming';

interface AppLayoutProps {
  activePage: NavPageId;
  onNavigatePage: (page: NavPageId) => void;
  server: AlbionServerId;
  onServerChange: (server: AlbionServerId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  sseConnected: boolean;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppLayout({
  activePage,
  onNavigatePage,
  server,
  onServerChange,
  theme,
  onToggleTheme,
  sseConnected,
  user,
  onOpenAuth,
  onLogout,
  children,
}: AppLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [soonToast, setSoonToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showComingSoon = (moduleName: string) => {
    setSoonToast(`${moduleName}: Coming soon — currently in development`);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setSoonToast(null);
    }, 2600);
  };

  return (
    <div className="admin-wrapper">
      {/* Metis Standardized Header */}
      <header className="admin-header">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary border-0"
          onClick={() => setSidebarOpen((prev) => !prev)}
          aria-label="Toggle navigation sidebar"
          title="Toggle sidebar"
        >
          <i className="bi bi-list fs-5" />
        </button>

        <div className="d-flex align-items-center gap-2 me-2">
          <span className="brand-mark">
            <i className="bi bi-hexagon-fill" />
          </span>
          <div className="lh-1">
            <div className="fw-bold fs-6 tracking-tight">AlbionHub</div>
            <div className="text-body-secondary" style={{ fontSize: '0.68rem' }}>
              Economy Suite
            </div>
          </div>
        </div>

        <div className="ms-auto d-flex align-items-center gap-2 flex-wrap">
          {/* Multi-server Switcher */}
          <div className="server-switcher" role="group" aria-label="Albion Online Server">
            {SERVER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`server-btn ${server === opt.id ? 'active' : ''}`}
                onClick={() => onServerChange(opt.id)}
              >
                <span className="d-none d-sm-inline">{opt.label}</span>
                <span className="d-inline d-sm-none">{opt.shortLabel}</span>
              </button>
            ))}
          </div>

          {/* Live SSE Connection Pill */}
          <span
            className={`live-pill ${sseConnected ? 'is-live' : ''}`}
            title={
              sseConnected
                ? 'Connected to live SSE price stream (auto-sync every 5 min)'
                : 'Reconnecting to live stream...'
            }
          >
            <span className="live-dot" />
            <span className="d-none d-md-inline">{sseConnected ? 'Live' : 'Connecting'}</span>
          </span>

          {/* Metis Light / Dark Theme Switch */}
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={onToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-label="Toggle color theme"
          >
            <i className={`bi ${theme === 'dark' ? 'bi-sun-fill' : 'bi-moon-stars-fill'}`} />
          </button>

          {/* Auth User Menu / Sign In */}
          {user ? (
            <div className="d-inline-flex align-items-center gap-2 ps-2 border-start" style={{ borderColor: 'var(--hairline)' }}>
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.displayName}
                  width={26}
                  height={26}
                  className="rounded-circle"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span
                  className="rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center fw-bold"
                  style={{ width: '26px', height: '26px', fontSize: '0.75rem' }}
                >
                  {user.displayName.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="small fw-semibold d-none d-lg-inline">{user.displayName}</span>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary py-0 px-2"
                onClick={onLogout}
                title="Sign out"
              >
                <i className="bi bi-box-arrow-right" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
              onClick={onOpenAuth}
            >
              <i className="bi bi-person-circle" />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </header>

      <div className="admin-body">
        {/* Metis Modular Sidebar */}
        <aside className={`admin-sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
          <div className="sidebar-section-label">Economy &amp; Finance</div>
          <nav className="nav flex-column gap-1">
            <a
              href="/"
              className={`nav-link ${activePage === 'gold' ? 'active' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigatePage('gold');
              }}
            >
              <i className="bi bi-coin text-warning" />
              <span>Gold Market</span>
            </a>
            <a
              href="/pockets"
              className={`nav-link ${activePage === 'pockets' ? 'active' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigatePage('pockets');
              }}
            >
              <i className="bi bi-safe2-fill text-info" />
              <span>Virtual Pockets</span>
            </a>
            <button
              type="button"
              className="nav-link soon-nav-item w-100 border-0 bg-transparent text-start"
              title="Coming soon — currently in development"
              onClick={() => showComingSoon('Market Items')}
            >
              <i className="bi bi-shop" />
              <span>Market Items</span>
              <span className="badge text-bg-secondary ms-auto" style={{ fontSize: '0.65rem' }}>
                Soon
              </span>
            </button>
          </nav>

          <div className="sidebar-section-label mt-3">Production</div>
          <nav className="nav flex-column gap-1">
            <a
              href="/farming"
              className={`nav-link ${activePage === 'farming' ? 'active' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigatePage('farming');
              }}
            >
              <i className="bi bi-flower1 text-success" />
              <span>Island Farming</span>
            </a>
            <button
              type="button"
              className="nav-link soon-nav-item w-100 border-0 bg-transparent text-start"
              title="Coming soon — currently in development"
              onClick={() => showComingSoon('Refining')}
            >
              <i className="bi bi-layers" />
              <span>Refining</span>
              <span className="badge text-bg-secondary ms-auto" style={{ fontSize: '0.65rem' }}>
                Soon
              </span>
            </button>
            <button
              type="button"
              className="nav-link soon-nav-item w-100 border-0 bg-transparent text-start"
              title="Coming soon — currently in development"
              onClick={() => showComingSoon('Crafting')}
            >
              <i className="bi bi-hammer" />
              <span>Crafting</span>
              <span className="badge text-bg-secondary ms-auto" style={{ fontSize: '0.65rem' }}>
                Soon
              </span>
            </button>
            <button
              type="button"
              className="nav-link soon-nav-item w-100 border-0 bg-transparent text-start"
              title="Coming soon — currently in development"
              onClick={() => showComingSoon('Black Market & Transport')}
            >
              <i className="bi bi-truck" />
              <span>Black Market &amp; Transport</span>
              <span className="badge text-bg-secondary ms-auto" style={{ fontSize: '0.65rem' }}>
                Soon
              </span>
            </button>
          </nav>

          <div className="mt-auto pt-3 border-top" style={{ borderColor: 'var(--hairline)' }}>
            <div className="px-2 text-body-secondary" style={{ fontSize: '0.73rem' }}>
              <div className="fw-semibold mb-1">Data Source</div>
              <a
                href="https://www.albion-online-data.com/"
                target="_blank"
                rel="noreferrer"
                className="text-decoration-none"
              >
                Albion Online Data Project <i className="bi bi-box-arrow-up-right ms-1" />
              </a>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="admin-main">{children}</main>
      </div>

      {soonToast && (
        <div
          role="status"
          aria-live="polite"
          className="position-fixed bottom-0 end-0 m-3 px-3 py-2 rounded-2 border shadow-lg d-flex align-items-center gap-2"
          style={{
            zIndex: 1080,
            backgroundColor: 'var(--surface-panel)',
            borderColor: 'var(--hairline)',
            color: 'var(--ink-primary)',
            fontSize: '0.82rem',
          }}
        >
          <i className="bi bi-clock-history text-primary" />
          <span>{soonToast}</span>
        </div>
      )}
    </div>
  );
}
