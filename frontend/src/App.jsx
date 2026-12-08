import { useState } from 'react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import Login from './pages/Login';
import Home from './pages/Home';
import Versions from './pages/Versions';
import Tickets from './pages/Tickets';
import PullRequests from './pages/PullRequests';
import Settings from './pages/Settings';

const BASE_TABS = { home: 'Inicio', versions: 'Versiones', tickets: 'Tickets', pullRequests: 'Pull Requests' };

function Shell() {
  const { user, loading, authError } = useAuth();
  const [tab, setTab] = useState('home');
  if (loading) return null;
  if (!user) return <Login errorMessage={authError} />;

  const tabs = user.capabilities && user.capabilities.settings ? { ...BASE_TABS, settings: 'Configuración' } : BASE_TABS;

  return (
    <div>
      <nav style={{ display: 'flex', gap: 4, padding: '12px 20px', borderBottom: '1px solid var(--border)' }}>
        {Object.entries(tabs).map(([key, label]) => (
          <button key={key} className={tab === key ? 'primary' : ''} style={{ minHeight: 34, padding: '0 14px' }} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'home' && <Home />}
      {tab === 'versions' && <Versions />}
      {tab === 'tickets' && <Tickets />}
      {tab === 'pullRequests' && <PullRequests />}
      {tab === 'settings' && <Settings />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
