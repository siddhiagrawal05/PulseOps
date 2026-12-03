import { useState } from 'react';
import { get, post, put, del, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ErrorBox, Loader } from '../components/States.jsx';
import Modal from '../components/Modal.jsx';
import { useAsync } from '../utils/hooks.js';
import { ROLE_LABELS, timeAgo } from '../utils/format.js';

function NewUser({ teams, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'engineer', team: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/users', { ...form, team: form.team || undefined });
      toast.success('User created', form.email);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add user"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="user-form" disabled={busy}>
            Create user
          </button>
        </>
      }
    >
      <form id="user-form" className="form" onSubmit={submit}>
        <label>
          Name
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} />
        </label>
        <label>
          Email
          <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </label>
        <label>
          Temporary password (they must change it when they first sign in)
          <input
            className="input"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
            minLength={8}
          />
        </label>
        <div className="form-row">
          <label>
            Role
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Team
            <select className="input" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })}>
              <option value="">No team</option>
              {teams.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const users = useAsync(() => get('/users', query ? { q: query } : undefined), [query]);
  const teams = useAsync(() => get('/teams'), []);

  const update = async (user, body, message) => {
    try {
      await put(`/users/${user._id}`, body);
      toast.success(message, user.name);
      users.reload(true);
    } catch (err) {
      toast.error('Update failed', errorMessage(err));
    }
  };

  const remove = async (user) => {
    if (!window.confirm(`Delete ${user.name}? This cannot be undone.`)) return;
    try {
      await del(`/users/${user._id}`);
      toast.success('User deleted', user.name);
      users.reload(true);
    } catch (err) {
      toast.error('Delete failed', errorMessage(err));
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Users</h1>
          <p className="muted">Manage accounts, roles and team membership.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          + Add user
        </button>
      </div>

      <div className="card filters">
        <input className="input input-sm" placeholder="Search name or email…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="card no-pad">
        {users.loading && !users.data && <Loader />}
        {users.error && <ErrorBox message={users.error} onRetry={users.reload} />}
        {users.data && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Team</th>
                  <th>Status</th>
                  <th>Last login</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.data.map((u) => {
                  const isMe = u._id === me._id;
                  return (
                    <tr key={u._id} className={u.isActive ? '' : 'paused'}>
                      <td>
                        <strong>{u.name}</strong> {isMe && <span className="muted small">(you)</span>}
                      </td>
                      <td className="muted">{u.email}</td>
                      <td>
                        <select
                          className="input input-sm"
                          value={u.role}
                          disabled={isMe}
                          onChange={(e) => update(u, { role: e.target.value }, 'Role updated')}
                        >
                          {Object.entries(ROLE_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          className="input input-sm"
                          value={u.team ? u.team._id : ''}
                          onChange={(e) => update(u, { team: e.target.value || null }, 'Team updated')}
                        >
                          <option value="">No team</option>
                          {(teams.data || []).map((t) => (
                            <option key={t._id} value={t._id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <div className="cell-badges">
                          <button
                            className={`badge ${u.isActive ? 'b-green' : 'b-gray'} badge-button`}
                            disabled={isMe}
                            onClick={() => update(u, { isActive: !u.isActive }, u.isActive ? 'User deactivated' : 'User reactivated')}
                          >
                            {u.isActive ? 'Active' : 'Deactivated'}
                          </button>
                          {u.twoFactor && u.twoFactor.enabled && <span className="badge b-purple">2FA</span>}
                          {u.isLocked && (
                            <button
                              className="badge b-red badge-button"
                              title="Unlock account"
                              onClick={() => update(u, { unlock: true }, 'Account unlocked')}
                            >
                              🔒 Locked · unlock
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="muted small">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'never'}</td>
                      <td>
                        {!isMe && (
                          <div className="row-actions">
                            {u.twoFactor && u.twoFactor.enabled && (
                              <button
                                className="btn btn-ghost btn-xs"
                                onClick={() =>
                                  window.confirm(`Reset two-factor authentication for ${u.name}? They will be signed out everywhere.`) &&
                                  update(u, { resetTwoFactor: true }, '2FA reset')
                                }
                              >
                                Reset 2FA
                              </button>
                            )}
                            <button className="btn btn-ghost btn-xs danger" onClick={() => remove(u)}>
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {creating && (
        <NewUser
          teams={teams.data || []}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            users.reload(true);
          }}
        />
      )}
    </div>
  );
}
