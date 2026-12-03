import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { RoleBadge } from './Badges.jsx';
import { Logo } from './States.jsx';
import PageAlert from './PageAlert.jsx';
import CommandPalette from './CommandPalette.jsx';
import AssistantDrawer from './AssistantDrawer.jsx';
import Icon from './Icons.jsx';

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/incidents', label: 'Incidents', icon: 'incidents' },
  { to: '/services', label: 'Services', icon: 'services' },
  { to: '/teams', label: 'Teams & On-call', icon: 'teams' },
  { to: '/analytics', label: 'Analytics', icon: 'analytics' },
  { to: '/chaos', label: 'Chaos Lab', icon: 'chaos', roles: ['admin', 'lead'], tag: 'Demo' },
  { to: '/users', label: 'Users', icon: 'users', roles: ['admin'] },
  { to: '/audit', label: 'Audit Log', icon: 'audit', roles: ['admin'] },
];

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

export default function Layout() {
  const { user, logout } = useAuth();
  const { connected } = useSocket();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [assistant, setAssistant] = useState({ open: false, question: '' });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openAssistant = useCallback((question = '') => setAssistant({ open: true, question: question.trim() }), []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <div>
            <strong>PulseOps</strong>
            <span>Incident command</span>
          </div>
        </div>

        <button className="search-trigger" onClick={() => setPaletteOpen(true)}>
          <span className="search-trigger-label">
            <Icon name="search" size={15} />
            Search…
          </span>
          <kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd>
        </button>

        <nav className="nav">
          {NAV.filter((item) => !item.roles || item.roles.includes(user.role)).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={item.icon} size={17} className="nav-icon" />
              <span className="nav-label">{item.label}</span>
              {item.tag && <span className="nav-tag">{item.tag}</span>}
            </NavLink>
          ))}
          <a href="/status" target="_blank" rel="noreferrer">
            <Icon name="globe" size={17} className="nav-icon" />
            <span className="nav-label">Public status page</span>
            <span className="nav-external">↗</span>
          </a>
        </nav>

        <div className="sidebar-footer">
          <div className="live-indicator">
            <span className={`dot ${connected ? 'dot-green' : 'dot-gray'}`} />
            {connected ? 'Live updates on' : 'Connecting…'}
            <button className="theme-toggle" onClick={toggleTheme} title="Toggle light / dark theme" aria-label="Toggle theme">
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
            </button>
          </div>
          <NavLink to="/account" className={({ isActive }) => `user-card ${isActive ? 'active' : ''}`}>
            <div className="avatar">{user.name.slice(0, 1)}</div>
            <div className="user-meta">
              <strong>{user.name}</strong>
              <span className="user-badges">
                <RoleBadge role={user.role} />
                {user.twoFactor && user.twoFactor.enabled && (
                  <span className="badge b-green" title="Two-factor authentication on">
                    2FA
                  </span>
                )}
              </span>
            </div>
          </NavLink>
          <button className="btn btn-ghost btn-block" onClick={handleLogout}>
            <Icon name="logout" size={15} />
            Log out
          </button>
        </div>
      </aside>

      <main className="main">
        <PageAlert />
        <Outlet context={{ openAssistant }} />
      </main>

      {!assistant.open && (
        <button className="assistant-fab" onClick={() => openAssistant()} aria-label="Ask PulseOps AI">
          <Icon name="sparkles" size={16} />
          Ask PulseOps
        </button>
      )}
      <AssistantDrawer
        open={assistant.open}
        initialQuestion={assistant.question}
        onClose={() => setAssistant({ open: false, question: '' })}
      />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onAsk={openAssistant} />
    </div>
  );
}
