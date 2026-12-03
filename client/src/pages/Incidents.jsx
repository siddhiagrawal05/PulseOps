import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { SeverityBadge, SourceBadge, StatusBadge } from '../components/Badges.jsx';
import { Empty, ErrorBox, Loader } from '../components/States.jsx';
import Modal from '../components/Modal.jsx';
import { useAsync, useLiveReload } from '../utils/hooks.js';
import { formatDuration, incidentDuration, timeAgo } from '../utils/format.js';

function DeclareIncident({ services, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({
    serviceId: services[0] ? services[0]._id : '',
    title: '',
    description: '',
    severity: 'SEV2',
    componentIds: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const service = services.find((s) => s._id === form.serviceId);

  const toggleComponent = (id) =>
    setForm((f) => ({
      ...f,
      componentIds: f.componentIds.includes(id) ? f.componentIds.filter((c) => c !== id) : [...f.componentIds, id],
    }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await post('/incidents', form);
      toast.success('Incident declared', `${res.data.code} is open and the on-call engineer is being paged`);
      onCreated(res.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Declare an incident"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-danger" form="declare-form" disabled={busy}>
            {busy ? 'Declaring…' : 'Declare incident'}
          </button>
        </>
      }
    >
      <form id="declare-form" className="form" onSubmit={submit}>
        <label>
          Service
          <select
            className="input"
            value={form.serviceId}
            onChange={(e) => setForm({ ...form, serviceId: e.target.value, componentIds: [] })}
          >
            {services.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {service && service.components.length > 0 && (
          <fieldset className="checkbox-group">
            <legend>Affected components (optional)</legend>
            {service.components.map((c) => (
              <label key={c._id} className="checkbox">
                <input type="checkbox" checked={form.componentIds.includes(c._id)} onChange={() => toggleComponent(c._id)} />
                {c.name}
              </label>
            ))}
          </fieldset>
        )}
        <label>
          Title
          <input
            className="input"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            minLength={5}
            maxLength={140}
            required
            placeholder="e.g. Image uploads failing for Android users"
          />
        </label>
        <label>
          Severity
          <select className="input" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
            <option value="SEV1">SEV1 · full outage</option>
            <option value="SEV2">SEV2 · major feature broken</option>
            <option value="SEV3">SEV3 · minor or few users</option>
          </select>
        </label>
        <label>
          Description
          <textarea
            className="input"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            maxLength={2000}
          />
        </label>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}

export default function Incidents() {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ status: 'open', severity: '', service: '', q: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [declaring, setDeclaring] = useState(false);

  const services = useAsync(() => get('/services'), []);
  const incidents = useAsync(() => {
    const params = { page, limit: 15 };
    Object.entries(filters).forEach(([k, v]) => {
      if (v && !(k === 'status' && v === 'all')) params[k] = v;
    });
    return get('/incidents', params);
  }, [filters, page]);

  useLiveReload(['incident:new', 'incident:updated'], incidents.reload);

  const setFilter = (key, value) => {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: value }));
  };

  const data = incidents.data;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Incidents</h1>
          <p className="muted">Every outage, alert and report, from detection to postmortem.</p>
        </div>
        {hasRole('admin', 'lead') && (
          <button className="btn btn-danger" onClick={() => setDeclaring(true)} disabled={!services.data || !services.data.length}>
            + Declare incident
          </button>
        )}
      </div>

      <div className="card filters">
        <div className="segmented">
          {['open', 'resolved', 'all'].map((s) => (
            <button key={s} className={filters.status === s ? 'active' : ''} onClick={() => setFilter('status', s)}>
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
        <select className="input input-sm" value={filters.severity} onChange={(e) => setFilter('severity', e.target.value)}>
          <option value="">All severities</option>
          <option value="SEV1">SEV1</option>
          <option value="SEV2">SEV2</option>
          <option value="SEV3">SEV3</option>
        </select>
        <select className="input input-sm" value={filters.service} onChange={(e) => setFilter('service', e.target.value)}>
          <option value="">All services</option>
          {(services.data || []).map((s) => (
            <option key={s._id} value={s._id}>
              {s.name}
            </option>
          ))}
        </select>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', search.trim());
          }}
        >
          <input className="input input-sm" placeholder="Search titles…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
      </div>

      <div className="card no-pad">
        {incidents.loading && !data && <Loader />}
        {incidents.error && <ErrorBox message={incidents.error} onRetry={incidents.reload} />}
        {data && !data.items.length && <Empty title="No incidents match these filters" />}
        {data && data.items.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Incident</th>
                  <th>Service</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Source</th>
                  <th>Assigned</th>
                  <th>Started</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((incident) => (
                  <tr key={incident._id} className="clickable" onClick={() => navigate(`/incidents/${incident._id}`)}>
                    <td>
                      <Link to={`/incidents/${incident._id}`} onClick={(e) => e.stopPropagation()} className="cell-title">
                        <span className="mono">{incident.code}</span>
                        <span>{incident.title}</span>
                      </Link>
                    </td>
                    <td>{incident.service ? incident.service.name : '—'}</td>
                    <td>
                      <SeverityBadge severity={incident.severity} />
                    </td>
                    <td>
                      <StatusBadge status={incident.status} />
                    </td>
                    <td>
                      <SourceBadge source={incident.source} />
                    </td>
                    <td>{incident.assignedTo ? incident.assignedTo.name : <span className="muted">—</span>}</td>
                    <td className="muted">{timeAgo(incident.triggeredAt)}</td>
                    <td>
                      {incident.resolution === 'auto_healed'
                        ? `🤖 ${formatDuration(incidentDuration(incident))}`
                        : formatDuration(incidentDuration(incident))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.pages > 1 && (
          <div className="pagination">
            <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ← Previous
            </button>
            <span className="muted small">
              Page {data.page} of {data.pages} · {data.total} incidents
            </span>
            <button className="btn btn-sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
              Next →
            </button>
          </div>
        )}
      </div>

      {declaring && services.data && (
        <DeclareIncident
          services={services.data}
          onClose={() => setDeclaring(false)}
          onCreated={(incident) => {
            setDeclaring(false);
            navigate(`/incidents/${incident._id}`);
          }}
        />
      )}
    </div>
  );
}
