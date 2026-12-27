import { useEffect, useState } from 'react';
import { AppLayout } from './layouts/AppLayout';
import { GoldMarketPage } from './pages/GoldMarketPage';
import type { AlbionServerId, ThemeMode } from './types/gold';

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

  useEffect(() => {
    document.documentElement.setAttribute('data-bs-theme', theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const handleServerChange = (nextServer: AlbionServerId) => {
    setServer(nextServer);
    localStorage.setItem(SERVER_STORAGE_KEY, nextServer);
  };

  return (
    <AppLayout
      server={server}
      onServerChange={handleServerChange}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      sseConnected={sseConnected}
    >
      <GoldMarketPage
        server={server}
        theme={theme}
        onSseConnectionChange={setSseConnected}
      />
    </AppLayout>
  );
}

export default App;
