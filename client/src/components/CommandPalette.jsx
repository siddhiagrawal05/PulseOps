import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

export default function CommandPalette({ open, onClose, onAsk }) {
  const navigate = useNavigate();
  const { hasRole, logout } = useAuth();
  const { toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [incidents, setIncidents] = useState([]);
  const [services, setServices] = useState([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setTimeout(() => inputRef.current && inputRef.current.focus(), 0);
    get('/incidents', { limit: 30 })
      .then((d) => setIncidents(d.items))
      .catch(() => setIncidents([]));
    get('/services')
      .then(setServices)
      .catch(() => setServices([]));
  }, [open]);

  const commands = useMemo(() => {
    const go = (to) => () => navigate(to);
    const base = [
      { label: 'Go to Dashboard', hint: 'page', run: go('/') },
      { label: 'Go to Incidents', hint: 'page', run: go('/incidents') },
      { label: 'Go to Open incidents', hint: 'page', run: go('/incidents') },
      { label: 'Go to Services', hint: 'page', run: go('/services') },
      { label: 'Go to Teams & On-call', hint: 'page', run: go('/teams') },
      { label: 'Go to Analytics', hint: 'page', run: go('/analytics') },
      { label: 'Go to My account', hint: 'page', run: go('/account') },
      ...(hasRole('admin')
        ? [
            { label: 'Go to Users', hint: 'page', run: go('/users') },
            { label: 'Go to Audit log', hint: 'page', run: go('/audit') },
          ]
        : []),
      { label: 'Open public status page', hint: 'page', run: () => window.open('/status', '_blank') },
      { label: 'Ask PulseOps AI…', hint: 'action', run: () => onAsk(query) },
      { label: 'Toggle light / dark theme', hint: 'action', run: toggleTheme },
      { label: 'Log out', hint: 'action', run: logout },
    ];
    const incidentItems = incidents.map((i) => ({
      label: `${i.code} · ${i.title}`,
      hint: i.status === 'resolved' ? 'resolved' : i.status.replace('_', ' '),
      run: go(`/incidents/${i._id}`),
    }));
    const serviceItems = services.map((s) => ({
      label: `${s.name}`,
      hint: `service · ${s.status.replace('_', ' ')}`,
      run: go('/services'),
    }));
    const q = query.trim().toLowerCase();
    const all = [...base, ...incidentItems, ...serviceItems];
    if (!q) return all.slice(0, 12);
    return all.filter((c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)).slice(0, 12);
  }, [query, incidents, services, hasRole, navigate, toggleTheme, logout, onAsk]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const run = (command) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(commands.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (commands.length) run(commands[active]);
      else if (query.trim()) {
        onClose();
        onAsk(query);
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <input
          ref={inputRef}
          className="palette-input"
          placeholder="Search incidents, services, pages… or ask a question"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <ul className="palette-list">
          {commands.map((c, i) => (
            <li
              key={`${c.label}-${i}`}
              className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)}
              onMouseDown={() => run(c)}
            >
              <span>{c.label}</span>
              <span className="palette-hint">{c.hint}</span>
            </li>
          ))}
          {!commands.length && (
            <li className="palette-empty">
              Press Enter to ask PulseOps AI: <strong>“{query}”</strong>
            </li>
          )}
        </ul>
        <div className="palette-footer">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
