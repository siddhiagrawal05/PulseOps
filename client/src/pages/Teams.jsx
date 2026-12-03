import { useEffect, useState } from 'react';
import { get, post, put, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RoleBadge } from '../components/Badges.jsx';
import { ErrorBox, Loader } from '../components/States.jsx';
import Modal from '../components/Modal.jsx';
import { useAsync } from '../utils/hooks.js';
import { TARGET_LABELS } from '../utils/format.js';

function EscalationPolicy({ team, canEdit }) {
  const toast = useToast();
  const policy = useAsync(() => get(`/escalation-policies/${team._id}`), [team._id]);
  const [levels, setLevels] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (policy.data) setLevels(policy.data.levels.map((l) => ({ ...l })));
  }, [policy.data]);

  if (policy.error) return <p className="muted small">{policy.error}</p>;
  if (!levels) return <Loader label="Loading policy" />;

  const update = (index, field, value) => setLevels((list) => list.map((l, i) => (i === index ? { ...l, [field]: value } : l)));

  const save = async () => {
    setSaving(true);
    try {
      await put(`/escalation-policies/${team._id}`, {
        levels: levels.map((l) => ({ target: l.target, waitSeconds: Number(l.waitSeconds) })),
      });
      toast.success('Escalation policy saved', team.name);
      policy.reload(true);
    } catch (err) {
      toast.error('Could not save policy', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="policy">
      <ol className="policy-steps">
        {levels.map((level, index) => (
          <li key={index}>
            <span className="step-number">{index + 1}</span>
            {canEdit ? (
              <>
                <select className="input input-sm" value={level.target} onChange={(e) => update(index, 'target', e.target.value)}>
                  {Object.entries(TARGET_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="muted small">wait</span>
                <input
                  className="input input-sm narrow"
                  type="number"
                  min={10}
                  value={level.waitSeconds}
                  onChange={(e) => update(index, 'waitSeconds', e.target.value)}
                />
                <span className="muted small">s</span>
                {levels.length > 1 && (
                  <button className="btn btn-ghost btn-xs" onClick={() => setLevels(levels.filter((_, i) => i !== index))}>
                    ✕
                  </button>
                )}
              </>
            ) : (
              <span>
                Page the <strong>{TARGET_LABELS[level.target].toLowerCase()}</strong>
                {index < levels.length - 1 ? `, wait ${level.waitSeconds}s for an acknowledgement` : ' (final level)'}
              </span>
            )}
          </li>
        ))}
      </ol>
      {canEdit && (
        <div className="card-actions">
          {levels.length < 5 && (
            <button className="btn btn-sm" onClick={() => setLevels([...levels, { target: 'admin', waitSeconds: 300 }])}>
              + Level
            </button>
          )}
          <button className="btn btn-sm btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save policy'}
          </button>
        </div>
      )}
    </div>
  );
}

function TeamCard({ team, canManageRotation, canViewPolicy, canEditPolicy, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const rotationIds = team.onCallRotation.map((u) => u._id);
  const eligible = team.members.filter((m) => ['engineer', 'lead'].includes(m.role) && m.isActive && !rotationIds.includes(m._id));
  const currentIndex = team.currentOnCall ? rotationIds.indexOf(team.currentOnCall._id) : -1;

  const save = async (body, message) => {
    setBusy(true);
    try {
      await put(`/teams/${team._id}/on-call`, body);
      toast.success(message);
      onChanged();
    } catch (err) {
      toast.error('Could not update rotation', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const move = (index, delta) => {
    const next = [...rotationIds];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    save({ rotation: next }, 'Rotation reordered');
  };

  return (
    <section className="card team-card">
      <div className="card-header">
        <div>
          <h2>{team.name}</h2>
          <p className="muted small">{team.description}</p>
        </div>
        <span className="muted small">Lead: {team.lead ? team.lead.name : '—'}</span>
      </div>

      <div className="oncall-banner">
        <span className="muted small">On call now</span>
        <strong>{team.currentOnCall ? team.currentOnCall.name : 'Nobody — incidents will go to the team lead'}</strong>
      </div>

      <h3 className="section-title">Rotation</h3>
      <ol className="rotation">
        {team.onCallRotation.map((member, index) => (
          <li key={member._id} className={index === currentIndex ? 'current' : ''}>
            <span className="rotation-name">
              {index === currentIndex && <span className="dot dot-green pulse" />}
              {member.name}
            </span>
            {canManageRotation && (
              <span className="row-actions">
                {index !== currentIndex && (
                  <button
                    className="btn btn-xs"
                    disabled={busy}
                    onClick={() => save({ onCallIndex: index }, `${member.name} is now on call`)}
                  >
                    Put on call
                  </button>
                )}
                <button className="btn btn-ghost btn-xs" disabled={busy || index === 0} onClick={() => move(index, -1)}>
                  ↑
                </button>
                <button className="btn btn-ghost btn-xs" disabled={busy || index === rotationIds.length - 1} onClick={() => move(index, 1)}>
                  ↓
                </button>
                <button
                  className="btn btn-ghost btn-xs danger"
                  disabled={busy}
                  onClick={() => save({ rotation: rotationIds.filter((id) => id !== member._id) }, `${member.name} removed from rotation`)}
                >
                  Remove
                </button>
              </span>
            )}
          </li>
        ))}
        {!team.onCallRotation.length && <li className="muted">Rotation is empty.</li>}
      </ol>
      {canManageRotation && eligible.length > 0 && (
        <select
          className="input input-sm"
          value=""
          onChange={(e) => e.target.value && save({ rotation: [...rotationIds, e.target.value] }, 'Added to rotation')}
        >
          <option value="">+ Add member to rotation…</option>
          {eligible.map((m) => (
            <option key={m._id} value={m._id}>
              {m.name}
            </option>
          ))}
        </select>
      )}

      <h3 className="section-title">Members</h3>
      <ul className="member-list">
        {team.members.map((m) => (
          <li key={m._id}>
            <span className={m.isActive ? '' : 'muted strike'}>{m.name}</span>
            <RoleBadge role={m.role} />
          </li>
        ))}
      </ul>

      <h3 className="section-title">Escalation policy</h3>
      {canViewPolicy ? (
        <EscalationPolicy team={team} canEdit={canEditPolicy} />
      ) : (
        <p className="muted small">
          If the on-call engineer does not acknowledge in time, PulseOps escalates to the team lead, then an admin.
        </p>
      )}
    </section>
  );
}

function NewTeam({ users, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '', lead: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const leads = users.filter((u) => ['lead', 'admin'].includes(u.role) && u.isActive);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/teams', { ...form, lead: form.lead || undefined });
      toast.success('Team created', form.name);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New team"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="team-form" disabled={busy}>
            Create team
          </button>
        </>
      }
    >
      <form id="team-form" className="form" onSubmit={submit}>
        <label>
          Name
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} />
        </label>
        <label>
          Description
          <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label>
          Team lead
          <select className="input" value={form.lead} onChange={(e) => setForm({ ...form, lead: e.target.value })}>
            <option value="">No lead yet</option>
            {leads.map((u) => (
              <option key={u._id} value={u._id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

export default function Teams() {
  const { user, hasRole } = useAuth();
  const teams = useAsync(() => get('/teams'), []);
  const users = useAsync(() => (hasRole('admin') ? get('/users') : Promise.resolve([])), []);
  const [creating, setCreating] = useState(false);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Teams & on-call</h1>
          <p className="muted">Who gets woken up, in what order, and how long PulseOps waits before escalating.</p>
        </div>
        {hasRole('admin') && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            + New team
          </button>
        )}
      </div>

      {teams.loading && !teams.data && <Loader />}
      {teams.error && <ErrorBox message={teams.error} onRetry={teams.reload} />}

      <div className="team-grid">
        {(teams.data || []).map((team) => (
          <TeamCard
            key={team._id}
            team={team}
            canManageRotation={hasRole('admin') || (user.role === 'lead' && team.lead && team.lead._id === user._id)}
            canViewPolicy={hasRole('admin', 'lead')}
            canEditPolicy={hasRole('admin')}
            onChanged={() => teams.reload(true)}
          />
        ))}
      </div>

      {creating && (
        <NewTeam
          users={users.data || []}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            teams.reload(true);
          }}
        />
      )}
    </div>
  );
}
