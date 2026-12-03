import { useState } from 'react';
import { get, post, put, del, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocketEvent } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ComponentDot, ServiceStatusBadge } from '../components/Badges.jsx';
import { Empty, ErrorBox, Loader } from '../components/States.jsx';
import Modal from '../components/Modal.jsx';
import Sparkline from '../components/Sparkline.jsx';
import { useAsync, useLiveReload, useNow } from '../utils/hooks.js';
import { BUDGET_LABELS, CHECK_TYPE_HELP, CHECK_TYPE_LABELS, formatDateTime, timeAgo } from '../utils/format.js';

const URL_PLACEHOLDERS = {
  http: 'http://localhost:4000/api/login',
  keyword: 'http://localhost:4000/api/feed',
  tcp: 'tcp://localhost:5432',
  ssl: 'https://github.com',
};

const blankComponent = {
  name: '',
  type: 'http',
  checkUrl: '',
  keyword: '',
  intervalSeconds: 30,
  timeoutMs: 5000,
  degradedThresholdMs: 2000,
  failureThreshold: 2,
  sslWarningDays: 14,
  graceSeconds: 30,
};

const toNumber = (value) => (value === '' || value === null || value === undefined ? undefined : Number(value));

function componentPayload(form) {
  const payload = {
    name: form.name,
    type: form.type,
    intervalSeconds: toNumber(form.intervalSeconds),
    timeoutMs: toNumber(form.timeoutMs),
    failureThreshold: toNumber(form.failureThreshold),
  };
  if (form.type !== 'heartbeat') payload.checkUrl = form.checkUrl;
  if (['http', 'keyword', 'tcp'].includes(form.type)) payload.degradedThresholdMs = toNumber(form.degradedThresholdMs);
  if (form.type === 'keyword') payload.keyword = form.keyword;
  if (form.type === 'ssl') payload.sslWarningDays = toNumber(form.sslWarningDays);
  if (form.type === 'heartbeat') payload.graceSeconds = toNumber(form.graceSeconds);
  return payload;
}

const heartbeatUrl = (token) => `${window.location.origin}/api/heartbeat/${token}`;

function ComponentFields({ form, setField }) {
  const field = (key, label, type = 'text', extra = {}) => (
    <label>
      {label}
      <input className="input" type={type} value={form[key]} onChange={(e) => setField(key, e.target.value)} {...extra} />
    </label>
  );
  return (
    <>
      <div className="form-row">
        {field('name', 'Name', 'text', { required: true, minLength: 2 })}
        <label>
          Check type
          <select className="input" value={form.type} onChange={(e) => setField('type', e.target.value)}>
            {Object.entries(CHECK_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small type-help">{CHECK_TYPE_HELP[form.type]}</p>
      {form.type !== 'heartbeat' &&
        field('checkUrl', form.type === 'tcp' ? 'Address (tcp://host:port)' : 'URL', 'text', {
          required: true,
          placeholder: URL_PLACEHOLDERS[form.type],
        })}
      {form.type === 'keyword' &&
        field('keyword', 'Text that must appear on the page', 'text', { required: true, placeholder: 'e.g. posts' })}
      <div className="form-row">
        {field('intervalSeconds', form.type === 'heartbeat' ? 'Expected every (s)' : 'Check every (s)', 'number', { min: 5 })}
        {form.type === 'heartbeat'
          ? field('graceSeconds', 'Grace period (s)', 'number', { min: 0 })
          : field('timeoutMs', 'Timeout (ms)', 'number', { min: 500 })}
      </div>
      <div className="form-row">
        {['http', 'keyword', 'tcp'].includes(form.type) && field('degradedThresholdMs', 'Slow above (ms)', 'number', { min: 100 })}
        {form.type === 'ssl' && field('sslWarningDays', 'Warn when expiring within (days)', 'number', { min: 1, max: 90 })}
        {field('failureThreshold', 'Failures before down', 'number', { min: 1, max: 10 })}
      </div>
    </>
  );
}

function ServiceForm({ teams, service, onClose, onSaved }) {
  const toast = useToast();
  const editing = Boolean(service);
  const [form, setForm] = useState(() => ({
    name: service ? service.name : '',
    description: service ? service.description : '',
    team: service ? service.team._id : teams[0] ? teams[0]._id : '',
    isPublic: service ? service.isPublic : true,
    reportThreshold: service ? service.reportThreshold : 5,
    sloTarget: service ? service.sloTarget : 99.9,
    autoHeal: service
      ? {
          enabled: service.autoHeal.enabled,
          healUrl: service.autoHeal.healUrl,
          maxAttempts: service.autoHeal.maxAttempts,
          waitSeconds: service.autoHeal.waitSeconds,
        }
      : { enabled: false, healUrl: '', maxAttempts: 2, waitSeconds: 20 },
    components: [],
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setHeal = (field, value) => setForm((f) => ({ ...f, autoHeal: { ...f.autoHeal, [field]: value } }));
  const setComponent = (index, field, value) =>
    setForm((f) => ({ ...f, components: f.components.map((c, i) => (i === index ? { ...c, [field]: value } : c)) }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      name: form.name,
      description: form.description,
      team: form.team,
      isPublic: form.isPublic,
      reportThreshold: Number(form.reportThreshold),
      sloTarget: Number(form.sloTarget),
      autoHeal: { ...form.autoHeal, maxAttempts: Number(form.autoHeal.maxAttempts), waitSeconds: Number(form.autoHeal.waitSeconds) },
    };
    if (!editing) payload.components = form.components.map(componentPayload);
    try {
      const res = editing ? await put(`/services/${service._id}`, payload) : await post('/services', payload);
      toast.success(editing ? 'Service updated' : 'Service created', res.data.name);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title={editing ? `Edit ${service.name}` : 'New service'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="service-form" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="service-form" className="form" onSubmit={submit}>
        <div className="form-row">
          <label>
            Name
            <input
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              minLength={2}
            />
          </label>
          <label>
            Owning team
            <select className="input" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })}>
              {teams.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Description
          <input
            className="input"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            maxLength={300}
          />
        </label>
        <div className="form-row">
          <label>
            SLO target (%)
            <input
              className="input"
              type="number"
              step="0.001"
              min={90}
              max={99.999}
              value={form.sloTarget}
              onChange={(e) => setForm({ ...form, sloTarget: e.target.value })}
            />
          </label>
          <label>
            User reports needed to open an incident
            <input
              className="input"
              type="number"
              min={2}
              value={form.reportThreshold}
              onChange={(e) => setForm({ ...form, reportThreshold: e.target.value })}
            />
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} />
          Show on public status page
        </label>

        <fieldset className="fieldset">
          <legend>Auto-heal</legend>
          <label className="checkbox">
            <input type="checkbox" checked={form.autoHeal.enabled} onChange={(e) => setHeal('enabled', e.target.checked)} />
            Try to restart the service automatically before paging a human
          </label>
          <div className="form-row">
            <label>
              Restart URL (POST)
              <input
                className="input"
                value={form.autoHeal.healUrl}
                onChange={(e) => setHeal('healUrl', e.target.value)}
                placeholder="http://localhost:4100/restart/pixelgram"
              />
            </label>
            <label>
              Max attempts
              <input
                className="input"
                type="number"
                min={1}
                max={5}
                value={form.autoHeal.maxAttempts}
                onChange={(e) => setHeal('maxAttempts', e.target.value)}
              />
            </label>
            <label>
              Wait for recovery (s)
              <input
                className="input"
                type="number"
                min={5}
                max={300}
                value={form.autoHeal.waitSeconds}
                onChange={(e) => setHeal('waitSeconds', e.target.value)}
              />
            </label>
          </div>
        </fieldset>

        {!editing && (
          <fieldset className="fieldset">
            <legend>Components to monitor</legend>
            {form.components.map((c, i) => (
              <div key={i} className="form-row component-form-row">
                <input
                  className="input"
                  placeholder="Name"
                  value={c.name}
                  onChange={(e) => setComponent(i, 'name', e.target.value)}
                  required
                />
                <select className="input narrow-select" value={c.type} onChange={(e) => setComponent(i, 'type', e.target.value)}>
                  {Object.entries(CHECK_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                {c.type !== 'heartbeat' && (
                  <input
                    className="input grow"
                    placeholder={URL_PLACEHOLDERS[c.type]}
                    value={c.checkUrl}
                    onChange={(e) => setComponent(i, 'checkUrl', e.target.value)}
                    required
                  />
                )}
                {c.type === 'keyword' && (
                  <input
                    className="input"
                    placeholder="Keyword"
                    value={c.keyword}
                    onChange={(e) => setComponent(i, 'keyword', e.target.value)}
                    required
                  />
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setForm((f) => ({ ...f, components: f.components.filter((_, j) => j !== i) }))}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setForm((f) => ({ ...f, components: [...f.components, { ...blankComponent }] }))}
            >
              + Add component
            </button>
          </fieldset>
        )}
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

function ComponentForm({ service, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ ...blankComponent });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await post(`/services/${service._id}/components`, componentPayload(form));
      toast.success('Component added', `${form.name} is now being monitored`);
      onSaved(res.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Add component to ${service.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="component-form" disabled={busy}>
            {busy ? 'Adding…' : 'Add component'}
          </button>
        </>
      }
    >
      <form id="component-form" className="form" onSubmit={submit}>
        <ComponentFields form={form} setField={(key, value) => setForm((f) => ({ ...f, [key]: value }))} />
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

const toLocalInput = (date) => {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function MaintenanceForm({ service, onClose, onSaved }) {
  const toast = useToast();
  const start = new Date(Date.now() + 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const [form, setForm] = useState({
    title: '',
    description: '',
    startsAt: toLocalInput(start),
    endsAt: toLocalInput(new Date(start.getTime() + 60 * 60 * 1000)),
    componentIds: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggle = (id) =>
    setForm((f) => ({
      ...f,
      componentIds: f.componentIds.includes(id) ? f.componentIds.filter((c) => c !== id) : [...f.componentIds, id],
    }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/maintenance', {
        serviceId: service._id,
        title: form.title,
        description: form.description,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
        componentIds: form.componentIds,
      });
      toast.success('Maintenance scheduled', 'No one will be paged for this service during the window.');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Schedule maintenance · ${service.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="maintenance-form" disabled={busy}>
            {busy ? 'Scheduling…' : 'Schedule'}
          </button>
        </>
      }
    >
      <form id="maintenance-form" className="form" onSubmit={submit}>
        <label>
          Title
          <input
            className="input"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
            minLength={5}
            placeholder="e.g. Database upgrade"
          />
        </label>
        <label>
          Message for users (shown on the status page)
          <textarea
            className="input"
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            maxLength={1000}
          />
        </label>
        <div className="form-row">
          <label>
            Starts
            <input
              className="input"
              type="datetime-local"
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
              required
            />
          </label>
          <label>
            Ends
            <input
              className="input"
              type="datetime-local"
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
              required
            />
          </label>
        </div>
        <fieldset className="checkbox-group">
          <legend>Affected components (leave empty for the whole service)</legend>
          {service.components.map((c) => (
            <label key={c._id} className="checkbox">
              <input type="checkbox" checked={form.componentIds.includes(c._id)} onChange={() => toggle(c._id)} />
              {c.name}
            </label>
          ))}
        </fieldset>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

function ComponentStatusCell({ component }) {
  if (component.isPaused) return <span className="badge b-gray">Paused</span>;
  return (
    <div>
      <ComponentDot status={component.status} withLabel />
      {component.type === 'ssl' && component.sslDaysLeft !== undefined && component.sslDaysLeft !== null && (
        <div className={`tiny ${component.sslDaysLeft <= component.sslWarningDays ? 'warn-text' : 'muted'}`}>
          cert expires in {component.sslDaysLeft} days
        </div>
      )}
      {component.type === 'heartbeat' && (
        <div className="tiny muted">last ping {component.lastHeartbeatAt ? timeAgo(component.lastHeartbeatAt) : 'never'}</div>
      )}
    </div>
  );
}

export default function Services() {
  const { hasRole } = useAuth();
  const toast = useToast();
  useNow(5000);
  const [editing, setEditing] = useState(null);
  const [addingTo, setAddingTo] = useState(null);
  const [scheduling, setScheduling] = useState(null);
  const [apiKey, setApiKey] = useState(null);
  const [heartbeat, setHeartbeat] = useState(null);
  const [busy, setBusy] = useState('');

  const services = useAsync(() => get('/services'), []);
  const teams = useAsync(() => get('/teams'), []);
  const slo = useAsync(() => get('/analytics/slo', { days: 30 }), []);
  const maintenance = useAsync(() => get('/maintenance', { scope: 'current' }), []);
  const isAdmin = hasRole('admin');
  const isManager = hasRole('admin', 'lead');
  const isResponder = hasRole('admin', 'lead', 'engineer');

  useLiveReload(['service:updated', 'incident:new', 'incident:updated'], services.reload, 600);
  useLiveReload(['maintenance:updated'], (silent) => {
    maintenance.reload(silent);
    services.reload(silent);
  });

  useSocketEvent('component:checked', (check) => {
    services.setData((list) =>
      list
        ? list.map((s) =>
            String(s._id) === String(check.service)
              ? {
                  ...s,
                  components: s.components.map((c) =>
                    c._id === check._id
                      ? {
                          ...c,
                          status: check.status,
                          lastResponseTimeMs: check.responseTimeMs,
                          lastCheckedAt: check.checkedAt,
                          lastError: check.error,
                          sslDaysLeft: check.sslDaysLeft ?? c.sslDaysLeft,
                          lastHeartbeatAt: check.lastHeartbeatAt ?? c.lastHeartbeatAt,
                          recentChecks: [...(c.recentChecks || []), { t: check.checkedAt, ms: check.responseTimeMs, ok: check.ok }].slice(
                            -30
                          ),
                        }
                      : c
                  ),
                }
              : s
          )
        : list
    );
  });

  const act = async (key, fn, title) => {
    setBusy(key);
    try {
      const res = await fn();
      if (title) toast.success(title, res && res.message);
      services.reload(true);
      return res;
    } catch (err) {
      toast.error('Action failed', errorMessage(err));
      return null;
    } finally {
      setBusy('');
    }
  };

  const sloFor = (serviceId) => (slo.data ? slo.data.services.find((s) => s.serviceId === serviceId) : null);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Services</h1>
          <p className="muted">Everything PulseOps watches. Health checks run continuously and update live.</p>
        </div>
        {isAdmin && (
          <button className="btn btn-primary" onClick={() => setEditing('new')} disabled={!teams.data}>
            + New service
          </button>
        )}
      </div>

      {maintenance.data && maintenance.data.length > 0 && (
        <section className="card maintenance-card">
          <div className="card-header">
            <h2>🛠 Planned maintenance</h2>
            <span className="muted small">alerts are paused during these windows</span>
          </div>
          <ul className="maintenance-list">
            {maintenance.data.map((m) => (
              <li key={m._id}>
                <div>
                  <span className={`badge ${m.status === 'in_progress' ? 'b-blue' : 'b-gray'}`}>
                    {m.status === 'in_progress' ? 'In progress' : 'Scheduled'}
                  </span>{' '}
                  <strong>{m.title}</strong> <span className="muted">· {m.service ? m.service.name : ''}</span>
                  <div className="muted small">
                    {formatDateTime(m.startsAt)} → {formatDateTime(m.endsAt)}
                    {m.components.length ? ` · ${m.components.map((c) => c.name).join(', ')}` : ' · whole service'}
                  </div>
                </div>
                {isManager && (
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      try {
                        const res = await del(`/maintenance/${m._id}`);
                        toast.success(res.message);
                        maintenance.reload(true);
                      } catch (err) {
                        toast.error('Action failed', errorMessage(err));
                      }
                    }}
                  >
                    {m.status === 'in_progress' ? 'End now' : 'Cancel'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {services.loading && !services.data && <Loader />}
      {services.error && <ErrorBox message={services.error} onRetry={services.reload} />}
      {services.data && !services.data.length && (
        <Empty title="No services yet">Create a service and add health checks to start monitoring.</Empty>
      )}

      <div className="service-grid">
        {(services.data || []).map((service) => {
          const budget = sloFor(service._id);
          const inMaintenance = (service.maintenance || []).some((m) => m.status === 'in_progress');
          return (
            <section key={service._id} className="card service-card">
              <div className="service-card-head">
                <div>
                  <h2>{service.name}</h2>
                  <p className="muted small">
                    {service.team ? service.team.name : '—'} team · {service.isPublic ? 'public' : 'internal'}
                    {service.openIncidents ? ` · ${service.openIncidents} open incident${service.openIncidents > 1 ? 's' : ''}` : ''}
                  </p>
                </div>
                <div className="head-badges">
                  {inMaintenance && <span className="badge b-blue">🛠 Maintenance</span>}
                  <ServiceStatusBadge status={service.status} />
                </div>
              </div>
              {service.description && <p className="muted">{service.description}</p>}

              <div className="chips">
                {budget && (
                  <span
                    className={`badge budget-${budget.budgetStatus}`}
                    title={`Availability ${budget.availability ?? '—'}% over 30 days`}
                  >
                    🎯 SLO {budget.target}% ·{' '}
                    {budget.errorBudgetRemaining === null
                      ? 'no data'
                      : `${Math.max(0, budget.errorBudgetRemaining).toFixed(0)}% budget left`}{' '}
                    · {BUDGET_LABELS[budget.budgetStatus]}
                  </span>
                )}
                <span className={`badge ${service.autoHeal.enabled ? 'b-purple' : 'b-gray'}`}>
                  🤖 Auto-heal {service.autoHeal.enabled ? `on · ${service.autoHeal.maxAttempts} tries` : 'off'}
                </span>
                <span className="badge b-gray">📣 {service.reportThreshold} reports → incident</span>
                {service.apiKeyPrefix && <span className="badge b-gray mono">🔑 {service.apiKeyPrefix}</span>}
              </div>

              <div className="table-wrap">
                <table className="table compact">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Status</th>
                      <th>Last hour</th>
                      <th>Response</th>
                      {isAdmin && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {service.components.map((c) => (
                      <tr key={c._id} className={c.isPaused ? 'paused' : ''}>
                        <td>
                          <strong>{c.name}</strong> <span className="badge b-gray type-badge">{CHECK_TYPE_LABELS[c.type] || 'HTTP'}</span>
                          {isAdmin && c.type !== 'heartbeat' && <div className="muted tiny mono">{c.checkUrl}</div>}
                          {c.type === 'keyword' && <div className="muted tiny">must contain “{c.keyword}”</div>}
                          {c.type === 'heartbeat' && isManager && (
                            <button className="link-button tiny" onClick={() => setHeartbeat(c)}>
                              show heartbeat URL
                            </button>
                          )}
                          {c.lastError && c.status !== 'operational' && <div className="error-text tiny">{c.lastError}</div>}
                        </td>
                        <td>
                          <ComponentStatusCell component={c} />
                        </td>
                        <td>
                          {c.type === 'heartbeat' ? (
                            <span className="muted tiny">push-based</span>
                          ) : (
                            <Sparkline points={c.recentChecks || []} />
                          )}
                        </td>
                        <td className="mono">
                          {c.lastResponseTimeMs != null ? `${c.lastResponseTimeMs}ms` : '—'}
                          <div className="muted tiny">{timeAgo(c.lastCheckedAt)}</div>
                        </td>
                        {isAdmin && (
                          <td>
                            <div className="row-actions">
                              <button
                                className="btn btn-ghost btn-xs"
                                onClick={() =>
                                  act(
                                    `pause-${c._id}`,
                                    () => put(`/services/${service._id}/components/${c._id}`, { isPaused: !c.isPaused }),
                                    c.isPaused ? 'Monitoring resumed' : 'Monitoring paused'
                                  )
                                }
                              >
                                {c.isPaused ? 'Resume' : 'Pause'}
                              </button>
                              <button
                                className="btn btn-ghost btn-xs danger"
                                onClick={() =>
                                  window.confirm(`Delete ${c.name}? Its check history will be removed.`) &&
                                  act(`del-${c._id}`, () => del(`/services/${service._id}/components/${c._id}`), 'Component deleted')
                                }
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="card-actions">
                {isResponder && (
                  <button
                    className="btn btn-sm"
                    disabled={busy === `check-${service._id}`}
                    onClick={() => act(`check-${service._id}`, () => post(`/services/${service._id}/check`), 'Checks complete')}
                  >
                    {busy === `check-${service._id}` ? 'Checking…' : '⟳ Check now'}
                  </button>
                )}
                {isResponder && service.autoHeal.healUrl && (
                  <button
                    className="btn btn-sm"
                    disabled={busy === `heal-${service._id}`}
                    onClick={() => act(`heal-${service._id}`, () => post(`/services/${service._id}/heal`), 'Restart sent')}
                  >
                    ↻ Restart
                  </button>
                )}
                {isManager && (
                  <button className="btn btn-sm" onClick={() => setScheduling(service)}>
                    🛠 Schedule maintenance
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button className="btn btn-sm" onClick={() => setAddingTo(service)}>
                      + Component
                    </button>
                    <button className="btn btn-sm" onClick={() => setEditing(service)}>
                      Edit
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        if (!window.confirm(`Generate a new API key for ${service.name}? The old key stops working immediately.`)) return;
                        const res = await act(`key-${service._id}`, () => post(`/services/${service._id}/api-key`));
                        if (res) setApiKey({ service: service.name, key: res.data.apiKey });
                      }}
                    >
                      New API key
                    </button>
                    <button
                      className="btn btn-sm btn-ghost danger"
                      onClick={() =>
                        window.confirm(`Delete ${service.name}? This cannot be undone.`) &&
                        act(`delete-${service._id}`, () => del(`/services/${service._id}`), 'Service deleted')
                      }
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {editing && teams.data && (
        <ServiceForm
          teams={teams.data}
          service={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            services.reload(true);
            slo.reload(true);
          }}
        />
      )}

      {addingTo && (
        <ComponentForm
          service={addingTo}
          onClose={() => setAddingTo(null)}
          onSaved={(component) => {
            setAddingTo(null);
            services.reload(true);
            if (component && component.type === 'heartbeat') setHeartbeat(component);
          }}
        />
      )}

      {scheduling && (
        <MaintenanceForm
          service={scheduling}
          onClose={() => setScheduling(null)}
          onSaved={() => {
            setScheduling(null);
            maintenance.reload(true);
            services.reload(true);
          }}
        />
      )}

      {heartbeat && (
        <Modal
          title={`Heartbeat URL · ${heartbeat.name}`}
          onClose={() => setHeartbeat(null)}
          footer={
            <button className="btn btn-primary" onClick={() => setHeartbeat(null)}>
              Done
            </button>
          }
        >
          <p>
            Call this URL from your cron job or worker at least every {heartbeat.intervalSeconds} seconds. If PulseOps does not hear from it
            within {heartbeat.intervalSeconds + heartbeat.graceSeconds} seconds, an incident opens.
          </p>
          <div className="key-box mono">{heartbeatUrl(heartbeat.heartbeatToken)}</div>
          <p className="muted small">Example for a cron job:</p>
          <pre className="code-block">{`curl -fsS ${heartbeatUrl(heartbeat.heartbeatToken)}\ncurl -fsS -X POST -H "Content-Type: application/json" -d '{"status":"fail","message":"disk full"}' ${heartbeatUrl(heartbeat.heartbeatToken)}`}</pre>
        </Modal>
      )}

      {apiKey && (
        <Modal
          title={`API key for ${apiKey.service}`}
          onClose={() => setApiKey(null)}
          footer={
            <button className="btn btn-primary" onClick={() => setApiKey(null)}>
              I have copied it
            </button>
          }
        >
          <p>Copy this key now. For security it is stored hashed and will never be shown again.</p>
          <div className="key-box mono">{apiKey.key}</div>
          <button
            className="btn btn-sm"
            onClick={() => navigator.clipboard && navigator.clipboard.writeText(apiKey.key).then(() => toast.success('Copied'))}
          >
            Copy to clipboard
          </button>
          <p className="muted small">
            Send alerts with: <span className="mono">POST /api/integrations/alerts</span> and header <span className="mono">x-api-key</span>
            .
          </p>
        </Modal>
      )}
    </div>
  );
}
