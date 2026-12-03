import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post, put, del, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RoleBadge } from '../components/Badges.jsx';
import { ErrorBox, Loader } from '../components/States.jsx';
import Modal from '../components/Modal.jsx';
import { useAsync } from '../utils/hooks.js';
import { formatDateTime, timeAgo } from '../utils/format.js';

function RecoveryCodes({ codes, onClose }) {
  const toast = useToast();
  const text = codes.join('\n');
  return (
    <Modal
      title="Save your recovery codes"
      onClose={onClose}
      footer={
        <button className="btn btn-primary" onClick={onClose}>
          I have saved them
        </button>
      }
    >
      <p>If you lose your phone, each code lets you sign in once. They will not be shown again.</p>
      <div className="recovery-grid mono">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="card-actions">
        <button
          className="btn btn-sm"
          onClick={() => navigator.clipboard && navigator.clipboard.writeText(text).then(() => toast.success('Copied'))}
        >
          Copy
        </button>
        <button
          className="btn btn-sm"
          onClick={() => {
            const blob = new Blob([`PulseOps recovery codes\n\n${text}\n`], { type: 'text/plain' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'pulseops-recovery-codes.txt';
            link.click();
            URL.revokeObjectURL(link.href);
          }}
        >
          Download .txt
        </button>
      </div>
    </Modal>
  );
}

function TwoFactorCard() {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState(null);
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const enabled = user.twoFactor && user.twoFactor.enabled;

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error('Something went wrong', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const res = await post('/auth/2fa/setup');
      setSetup(res.data);
      setCode('');
    });

  const enable = (e) => {
    e.preventDefault();
    run(async () => {
      const res = await post('/auth/2fa/enable', { code });
      setSetup(null);
      setCodes(res.data.recoveryCodes);
      await refreshUser();
      toast.success('Two-factor authentication is on');
    });
  };

  const disable = (e) => {
    e.preventDefault();
    run(async () => {
      await post('/auth/2fa/disable', { password, code });
      setMode(null);
      setPassword('');
      setCode('');
      await refreshUser();
      toast.success('Two-factor authentication is off');
    });
  };

  const regenerate = (e) => {
    e.preventDefault();
    run(async () => {
      const res = await post('/auth/2fa/recovery-codes', { code });
      setMode(null);
      setCode('');
      setCodes(res.data.recoveryCodes);
    });
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Two-factor authentication</h2>
        <span className={`badge ${enabled ? 'b-green' : 'b-gray'}`}>{enabled ? 'On' : 'Off'}</span>
      </div>
      <p className="muted">
        Protect your account with a 6-digit code from Google Authenticator, Microsoft Authenticator or Authy, in addition to your password.
      </p>

      {!enabled && !setup && (
        <button className="btn btn-primary" onClick={start} disabled={busy}>
          Set up two-factor authentication
        </button>
      )}

      {setup && (
        <div className="twofa-setup">
          <img src={setup.qrCode} alt="QR code for your authenticator app" width={180} height={180} />
          <div className="twofa-steps">
            <ol>
              <li>Open your authenticator app and scan this QR code.</li>
              <li>
                Can't scan? Enter this key manually: <span className="mono key-inline">{setup.secret}</span>
              </li>
              <li>Type the 6-digit code the app shows.</li>
            </ol>
            <form className="inline-form" onSubmit={enable}>
              <input
                className="input code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                maxLength={6}
                inputMode="numeric"
                autoFocus
              />
              <button className="btn btn-primary" disabled={busy || code.length !== 6}>
                Turn on
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSetup(null)}>
                Cancel
              </button>
            </form>
          </div>
        </div>
      )}

      {enabled && (
        <>
          <p className="small muted">Enabled {formatDateTime(user.twoFactor.enabledAt)}</p>
          {!mode && (
            <div className="card-actions">
              <button className="btn btn-sm" onClick={() => setMode('regenerate')}>
                New recovery codes
              </button>
              <button className="btn btn-sm btn-ghost danger" onClick={() => setMode('disable')}>
                Turn off
              </button>
            </div>
          )}
          {mode === 'regenerate' && (
            <form className="inline-form" onSubmit={regenerate}>
              <input
                className="input code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Current 6-digit code"
                maxLength={6}
                autoFocus
              />
              <button className="btn btn-primary" disabled={busy || code.length !== 6}>
                Generate
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
                Cancel
              </button>
            </form>
          )}
          {mode === 'disable' && (
            <form className="form narrow-form" onSubmit={disable}>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                required
              />
              <input
                className="input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code or recovery code"
                required
              />
              <div className="card-actions">
                <button className="btn btn-danger" disabled={busy}>
                  Turn off two-factor
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setMode(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {codes && <RecoveryCodes codes={codes} onClose={() => setCodes(null)} />}
    </section>
  );
}

function SessionsCard() {
  const toast = useToast();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const sessions = useAsync(() => get('/auth/sessions'), []);

  const revoke = async (session) => {
    try {
      const res = await del(`/auth/sessions/${session._id}`);
      if (res.data.current) {
        await logout();
        navigate('/login');
        return;
      }
      toast.success('Device signed out', session.device);
      sessions.reload(true);
    } catch (err) {
      toast.error('Could not sign out device', errorMessage(err));
    }
  };

  const revokeOthers = async () => {
    try {
      const res = await del('/auth/sessions');
      toast.success(res.message);
      sessions.reload(true);
    } catch (err) {
      toast.error('Could not sign out devices', errorMessage(err));
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Active sessions</h2>
        {sessions.data && sessions.data.length > 1 && (
          <button className="btn btn-sm" onClick={revokeOthers}>
            Sign out all other devices
          </button>
        )}
      </div>
      {sessions.loading && !sessions.data && <Loader />}
      {sessions.error && <ErrorBox message={sessions.error} onRetry={sessions.reload} />}
      <ul className="session-list">
        {(sessions.data || []).map((s) => (
          <li key={s._id} className={s.current ? 'current' : ''}>
            <div>
              <strong>{s.device}</strong> {s.current && <span className="badge b-green">This device</span>}
              {s.twoFactorVerified && <span className="badge b-purple">2FA</span>}
              <div className="muted small">
                {s.ip || 'unknown IP'} · signed in {timeAgo(s.createdAt)} · last active {timeAgo(s.lastUsedAt)}
              </div>
            </div>
            <button className="btn btn-sm btn-ghost danger" onClick={() => revoke(s)}>
              {s.current ? 'Sign out' : 'Revoke'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PasswordCard() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirm) {
      setError('The new passwords do not match');
      return;
    }
    setBusy(true);
    try {
      const res = await put('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast.success('Password changed', res.message);
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Change password</h2>
      </div>
      <form className="form narrow-form" onSubmit={submit}>
        <label>
          Current password
          <input
            className="input"
            type="password"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
            required
            autoComplete="current-password"
          />
        </label>
        <label>
          New password
          <input
            className="input"
            type="password"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </label>
        <label>
          Confirm new password
          <input
            className="input"
            type="password"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
        <p className="muted small">Changing your password signs out every other device.</p>
      </form>
    </section>
  );
}

function PreferencesCard() {
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported');

  const enableNotifications = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      toast.success('Desktop notifications on', 'You will get a notification when you are paged, even in another tab.');
      new Notification('PulseOps notifications are on', { body: 'This is what a page will look like.' });
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Preferences</h2>
      </div>
      <div className="pref-row">
        <div>
          <strong>Theme</strong>
          <p className="muted small">Currently {theme}</p>
        </div>
        <button className="btn btn-sm" onClick={toggleTheme}>
          Switch to {theme === 'dark' ? 'light' : 'dark'}
        </button>
      </div>
      <div className="pref-row">
        <div>
          <strong>Desktop notifications</strong>
          <p className="muted small">
            {permission === 'granted' && 'On: you will be notified when paged, even if PulseOps is in the background.'}
            {permission === 'default' && 'Get a system notification when you are paged.'}
            {permission === 'denied' && 'Blocked in your browser settings.'}
            {permission === 'unsupported' && 'Not supported in this browser.'}
          </p>
        </div>
        {permission === 'default' && (
          <button className="btn btn-sm btn-primary" onClick={enableNotifications}>
            Enable
          </button>
        )}
      </div>
    </section>
  );
}

export default function Account() {
  const { user } = useAuth();
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>My account</h1>
          <p className="muted">Security, sessions and preferences.</p>
        </div>
      </div>
      <section className="card profile-card">
        <div className="avatar avatar-lg">{user.name.slice(0, 1)}</div>
        <div>
          <h2>{user.name}</h2>
          <p className="muted">{user.email}</p>
          <div className="chips">
            <RoleBadge role={user.role} />
            {user.team && <span className="badge b-gray">{user.team.name} team</span>}
          </div>
        </div>
      </section>
      <div className="grid grid-2">
        <div className="stack">
          <TwoFactorCard />
          <PreferencesCard />
        </div>
        <div className="stack">
          <SessionsCard />
          <PasswordCard />
        </div>
      </div>
    </div>
  );
}
