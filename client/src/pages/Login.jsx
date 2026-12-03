import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { post, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Logo } from '../components/States.jsx';
import { PulseLine } from '../components/Icons.jsx';

const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== 'false';
const DEMO_PASSWORD = 'Pulse@123';

const PERSONAS = [
  { label: 'Admin', email: 'admin@pulseops.dev', hint: 'Aarav · full control' },
  { label: 'Team Lead', email: 'lead@pulseops.dev', hint: 'Riya · Platform team' },
  { label: 'On-call Engineer', email: 'engineer@pulseops.dev', hint: 'Kabir · gets paged' },
  { label: 'Stakeholder', email: 'stakeholder@pulseops.dev', hint: 'Neha · read-only' },
];

export default function Login() {
  const { user, login, verifyTwoFactor } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={(location.state && location.state.from) || '/'} replace />;

  const destination = (location.state && location.state.from) || '/';
  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const finish = (loggedIn, extra = {}) => {
    toast.success(`Welcome, ${loggedIn.name.split(' ')[0]}`);
    if (extra.recoveryCodesLeft !== undefined) {
      toast.push({
        type: 'warning',
        title: 'Recovery code used',
        message: `${extra.recoveryCodesLeft} recovery codes left. Generate new ones from your account page.`,
        timeout: 10000,
      });
    }
    navigate(destination, { replace: true });
  };

  const doLogin = async (email, password) => {
    setBusy(true);
    setError('');
    try {
      const result = await login(email, password);
      if (result.twoFactorRequired) {
        setChallenge(result.challengeToken);
        setCode('');
      } else {
        finish(result.user);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await verifyTwoFactor(challenge, code.trim());
      finish(data.user, data);
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      if (/expired/i.test(message)) setChallenge(null);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (mode === 'login') {
      await doLogin(form.email, form.password);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await post('/auth/register', form);
      toast.success('Account created', 'You have read-only access until an admin changes your role.');
      await doLogin(form.email, form.password);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <Logo size={44} />
        <h1>PulseOps</h1>
        <p>Detect outages in seconds, page the right engineer, heal services automatically and keep users informed, all in one place.</p>
        <ul className="hero-points">
          <li>HTTP, keyword, TCP, SSL and heartbeat checks</li>
          <li>Auto-heal before waking anyone up</li>
          <li>Escalation, maintenance windows and SLO error budgets</li>
          <li>AI postmortems and an assistant that knows your incidents</li>
        </ul>
        <PulseLine className="login-pulse" />
        <Link to="/status" className="hero-link">
          View public status page →
        </Link>
      </div>

      <div className="login-card card">
        {challenge ? (
          <>
            <h2>Two-factor authentication</h2>
            <p className="muted">Open your authenticator app and enter the 6-digit code for PulseOps. You can also use a recovery code.</p>
            <form onSubmit={submitCode} className="form">
              <label>
                Code
                <input
                  className="input code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  autoFocus
                  autoComplete="one-time-code"
                  inputMode="text"
                  maxLength={20}
                  required
                />
              </label>
              {error && <div className="form-error">{error}</div>}
              <button className="btn btn-primary btn-block" disabled={busy || code.trim().length < 6}>
                {busy ? 'Checking…' : 'Verify and sign in'}
              </button>
            </form>
            <button
              className="link-button"
              onClick={() => {
                setChallenge(null);
                setError('');
              }}
            >
              ← Back to sign in
            </button>
          </>
        ) : (
          <>
            <h2>{mode === 'login' ? 'Sign in' : 'Create a viewer account'}</h2>
            <form onSubmit={submit} className="form">
              {mode === 'register' && (
                <label>
                  Name
                  <input className="input" value={form.name} onChange={update('name')} required minLength={2} />
                </label>
              )}
              <label>
                Email
                <input className="input" type="email" value={form.email} onChange={update('email')} required autoComplete="email" />
              </label>
              <label>
                Password
                <input
                  className="input"
                  type="password"
                  value={form.password}
                  onChange={update('password')}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
              </label>
              {error && <div className="form-error">{error}</div>}
              <button className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <button className="link-button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? 'New here? Create a read-only account' : 'Already have an account? Sign in'}
            </button>

            {DEMO_MODE && mode === 'login' && (
              <div className="personas">
                <span className="muted small">Quick demo login (password {DEMO_PASSWORD})</span>
                <div className="persona-grid">
                  {PERSONAS.map((p) => (
                    <button key={p.email} className="persona" onClick={() => doLogin(p.email, DEMO_PASSWORD)} disabled={busy}>
                      <strong>{p.label}</strong>
                      <span>{p.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
