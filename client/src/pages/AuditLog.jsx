import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api/client.js';
import { ErrorBox, Loader } from '../components/States.jsx';
import { useAsync, useLiveReload } from '../utils/hooks.js';
import { formatDateTime } from '../utils/format.js';

const FILTERS = [
  { value: '', label: 'Everything' },
  { value: 'incident', label: 'Incidents' },
  { value: 'heal', label: 'Auto-heal' },
  { value: 'user', label: 'Users' },
  { value: 'team', label: 'Teams' },
  { value: 'service', label: 'Services' },
  { value: 'policy', label: 'Policies' },
];

export default function AuditLog() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const logs = useAsync(() => get('/audit-logs', { action: action || undefined, page, limit: 40 }), [action, page]);
  useLiveReload(['incident:updated', 'incident:new'], logs.reload, 800);
  const data = logs.data;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Audit log</h1>
          <p className="muted">Every action by people and automation. Entries can never be edited or deleted.</p>
        </div>
      </div>

      <div className="card filters">
        <div className="segmented">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              className={action === f.value ? 'active' : ''}
              onClick={() => {
                setAction(f.value);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card no-pad">
        {logs.loading && !data && <Loader />}
        {logs.error && <ErrorBox message={logs.error} onRetry={logs.reload} />}
        {data && (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>What happened</th>
                  <th>Incident</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((entry) => (
                  <tr key={entry._id}>
                    <td className="muted small nowrap">{formatDateTime(entry.createdAt)}</td>
                    <td className="nowrap">{entry.actorLabel}</td>
                    <td>
                      <span className="badge b-gray mono">{entry.action}</span>
                    </td>
                    <td>{entry.message}</td>
                    <td className="nowrap">
                      {entry.incident ? (
                        <Link to={`/incidents/${entry.incident._id}`}>{entry.incident.code}</Link>
                      ) : (
                        <span className="muted">—</span>
                      )}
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
              ← Newer
            </button>
            <span className="muted small">
              Page {data.page} of {data.pages} · {data.total} entries
            </span>
            <button className="btn btn-sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
              Older →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
