import { useEffect, useState } from 'react';
import { AppLayout, type NavPageId } from './layouts/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { GoldMarketPage } from './pages/GoldMarketPage';
import { IslandFarmingPage } from './pages/IslandFarmingPage';
import { VirtualPocketsPage } from './pages/VirtualPocketsPage';
import { fetchAuthMe, logoutAccount } from './services/goldApi';
import type { AlbionServerId, AuthUser, ThemeMode } from './types/gold';

const THEME_STORAGE_KEY = 'albionhub-theme';
const SERVER_STORAGE_KEY = 'albionhub-server';

type AppRoute = 'gold' | 'pockets' | 'farming' | 'login' | 'register';

function getInitialTheme(): ThemeMode {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'dark';
}

function getInitialServer(): AlbionServerId {
  const saved = localStorage.getItem(SERVER_STORAGE_KEY);
  return saved === 'east' || saved === 'west' || saved === 'europe' ? saved : 'east';
}

function parseRoute(pathname: string): AppRoute {
  if (pathname === '/login') return 'login';
  if (pathname === '/register') return 'register';
  if (pathname === '/pockets') return 'pockets';
  if (pathname === '/farming') return 'farming';
  return 'gold';
}

function routeToPath(route: AppRoute): string {
  if (route === 'gold') return '/';
  return `/${route}`;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [server, setServer] = useState<AlbionServerId>(getInitialServer);
  const [sseConnected, setSseConnected] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));

  const navigate = (next: AppRoute) => {
    const targetPath = routeToPath(next);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(next);
  };

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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

  if (route === 'login' || route === 'register') {
    return (
      <AuthPage
        mode={route}
        googleEnabled={googleEnabled}
        onSwitchMode={(nextMode) => navigate(nextMode)}
        onBack={() => navigate('gold')}
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
          navigate('gold');
        }}
      />
    );
  }

  const activePage: NavPageId = route;

  return (
    <AppLayout
      activePage={activePage}
      onNavigatePage={(page) => navigate(page)}
      server={server}
      onServerChange={handleServerChange}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      sseConnected={sseConnected}
      user={user}
      onOpenAuth={() => navigate('login')}
      onLogout={() => void handleLogout()}
    >
      {activePage === 'pockets' ? (
        <VirtualPocketsPage
          server={server}
          user={user}
          onRequireAuth={() => navigate('login')}
          onNavigateFarming={() => navigate('farming')}
          onSseConnectionChange={setSseConnected}
        />
      ) : activePage === 'farming' ? (
        <IslandFarmingPage
          server={server}
          user={user}
          onRequireAuth={() => navigate('login')}
          onNavigatePockets={() => navigate('pockets')}
          onSseConnectionChange={setSseConnected}
        />
      ) : (
        <GoldMarketPage
          server={server}
          theme={theme}
          user={user}
          onRequireAuth={() => navigate('login')}
          onSseConnectionChange={setSseConnected}
        />
      )}
    </AppLayout>
  );
}

export default App;
