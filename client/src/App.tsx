import { useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { AppLayout } from './layouts/AppLayout';
import { GoldMarketPage } from './pages/GoldMarketPage';
import { fetchAuthMe, logoutAccount } from './services/goldApi';
import type { AlbionServerId, AuthUser, ThemeMode } from './types/gold';

const THEME_STORAGE_KEY = 'albionhub-theme';
const SERVER_STORAGE_KEY = 'albionhub-server';

function getInitialTheme(): ThemeMode {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'dark';
}

function getInitialServer(): AlbionServerId {
  const saved = localStorage.getItem(SERVER_STORAGE_KEY);
  return saved === 'east' || saved === 'west' || saved === 'europe' ? saved : 'east';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [server, setServer] = useState<AlbionServerId>(getInitialServer);
  const [sseConnected, setSseConnected] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-bs-theme', theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    void fetchAuthMe().then((res) => {
      setUser(res.user);
      setGoogleEnabled(res.googleEnabled);
    });
  }, []);

  const handleServerChange = (nextServer: AlbionServerId) => {
    setServer(nextServer);
    localStorage.setItem(SERVER_STORAGE_KEY, nextServer);
  };

  const handleLogout = async () => {
    await logoutAccount();
    setUser(null);
  };

  return (
    <AppLayout
      server={server}
      onServerChange={handleServerChange}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      sseConnected={sseConnected}
      user={user}
      onOpenAuth={() => setAuthModalOpen(true)}
      onLogout={() => void handleLogout()}
    >
      <GoldMarketPage
        server={server}
        theme={theme}
        user={user}
        onRequireAuth={() => setAuthModalOpen(true)}
        onSseConnectionChange={setSseConnected}
      />

      <AuthModal
        open={authModalOpen}
        googleEnabled={googleEnabled}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(loggedInUser) => setUser(loggedInUser)}
      />
    </AppLayout>
  );
}

export default App;
