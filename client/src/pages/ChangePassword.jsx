import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { put, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Loader, Logo } from '../components/States.jsx';

export default function ChangePassword() {
  const { user, loading, refreshUser, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <Loader full label="Loading" />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.mustChangePassword) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirm) {
      setError('The new passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await put('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      const updated = await refreshUser();
      toast.success(`Welcome, ${updated.name.split(' ')[0]}`, 'Your password is set.');
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <div className="login-card card">
        <Logo size={36} />
        <h2>Set your own password</h2>
        <p className="muted">
          Hi {user.name.split(' ')[0]}, your account was created with a temporary password. Choose a new password to continue.
        </p>
        <form className="form" onSubmit={submit}>
          <label>
            Temporary password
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
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Saving…' : 'Save password and continue'}
          </button>
        </form>
        <button
          className="link-button"
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
