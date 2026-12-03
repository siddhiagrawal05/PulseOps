import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get } from '../api/client.js';
import { ServiceStatusBadge } from '../components/Badges.jsx';
import { Empty, ErrorBox, Loader, StatCard } from '../components/States.jsx';
import { useAsync } from '../utils/hooks.js';
import { BUDGET_LABELS, formatDuration, SOURCE_LABELS } from '../utils/format.js';

const SEVERITY_COLORS = { SEV1: '#ef4444', SEV2: '#f97316', SEV3: '#f59e0b' };
const SOURCE_COLORS = ['#7c5cff', '#22d3ee', '#22c55e', '#f59e0b'];

const tooltipStyle = {
  contentStyle: { background: 'var(--panel)', border: '1px solid var(--border-strong)', borderRadius: 8, color: 'var(--text)' },
  labelStyle: { color: 'var(--muted)' },
  cursor: { fill: 'rgba(124, 92, 255, 0.08)' },
};

function SloSection({ days }) {
  const slo = useAsync(() => get('/analytics/slo', { days: Math.min(days, 90) }), [days]);
  return (
    <section className="card">
      <div className="card-header">
        <h2>SLOs & error budgets · {Math.min(days, 90)} days</h2>
        <span className="muted small">from daily uptime rollups ($merge)</span>
      </div>
      {slo.loading && !slo.data && <Loader />}
      <div className="slo-grid">
        {(slo.data ? slo.data.services : []).map((s) => {
          const remaining = s.errorBudgetRemaining === null ? null : Math.max(0, Math.min(100, s.errorBudgetRemaining));
          return (
            <div key={s.serviceId} className={`slo-card budget-border-${s.budgetStatus}`}>
              <div className="slo-head">
                <strong>{s.name}</strong>
                <span className={`badge budget-${s.budgetStatus}`}>{BUDGET_LABELS[s.budgetStatus]}</span>
              </div>
              <div className="slo-numbers">
                <div>
                  <span className="stat-label">Availability</span>
                  <span className="slo-big">{s.availability === null ? '—' : `${s.availability.toFixed(3)}%`}</span>
                </div>
                <div>
                  <span className="stat-label">Target</span>
                  <span className="slo-big muted">{s.target}%</span>
                </div>
              </div>
              <div className="budget-bar" title={remaining === null ? 'No data' : `${remaining.toFixed(1)}% of error budget left`}>
                <span style={{ width: `${remaining ?? 0}%` }} />
              </div>
              <div className="slo-foot muted small">
                {remaining === null ? 'Not enough data yet' : `${remaining.toFixed(1)}% budget left`}
                {s.burnRate !== null && ` · burn rate ${s.burnRate}×`}
                {` · allows ${s.allowedDowntimeMinutes} min downtime`}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function LatencyChart({ services }) {
  const [serviceId, setServiceId] = useState('');
  const [hours, setHours] = useState(24);
  useEffect(() => {
    if (!serviceId && services.length) setServiceId(services[0]._id);
  }, [services, serviceId]);
  const latency = useAsync(
    () => (serviceId ? get(`/analytics/services/${serviceId}/latency`, { hours }) : Promise.resolve(null)),
    [serviceId, hours]
  );
  const points = latency.data
    ? latency.data.points.map((p) => ({
        ...p,
        label: new Date(p.bucket).toLocaleString(
          undefined,
          latency.data.unit === 'day' ? { month: 'short', day: 'numeric' } : { hour: '2-digit', minute: '2-digit' }
        ),
      }))
    : [];

  return (
    <section className="card">
      <div className="card-header">
        <h2>Response time percentiles</h2>
        <div className="inline-controls">
          <select className="input input-sm" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {services.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
          <select className="input input-sm" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            <option value={6}>6 hours</option>
            <option value={24}>24 hours</option>
            <option value={168}>7 days</option>
          </select>
        </div>
      </div>
      <p className="muted small">p50 / p95 / p99 computed in MongoDB with the $percentile operator, grouped with $dateTrunc.</p>
      {latency.loading && !latency.data && <Loader />}
      {latency.data && !points.length && <Empty title="No latency data for this service" />}
      {points.length > 0 && (
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={points}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" stroke="#64748b" fontSize={11} interval="preserveStartEnd" />
            <YAxis stroke="#64748b" fontSize={11} width={44} unit="ms" />
            <Tooltip {...tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line type="monotone" dataKey="p50" name="p50" stroke="#22c55e" dot={false} strokeWidth={2} />
            <Line type="monotone" dataKey="p95" name="p95" stroke="#f59e0b" dot={false} strokeWidth={2} />
            <Line type="monotone" dataKey="p99" name="p99" stroke="#ef4444" dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}

function TeamPerformance({ teams }) {
  const [teamId, setTeamId] = useState('');
  useEffect(() => {
    if (!teamId && teams.length) setTeamId(teams[0]._id);
  }, [teams, teamId]);
  const perf = useAsync(() => (teamId ? get(`/analytics/teams/${teamId}/performance`, { days: 90 }) : Promise.resolve(null)), [teamId]);

  return (
    <section className="card">
      <div className="card-header">
        <h2>Responder performance · 90 days</h2>
        <select className="input input-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          {teams.map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {perf.loading && <Loader />}
      {perf.data && !perf.data.responders.length && <Empty title="No acknowledged incidents yet" />}
      {perf.data && perf.data.responders.length > 0 && (
        <table className="table compact">
          <thead>
            <tr>
              <th>Responder</th>
              <th>Handled</th>
              <th>SEV1</th>
              <th>Avg time to ack</th>
              <th>Avg time to resolve</th>
            </tr>
          </thead>
          <tbody>
            {perf.data.responders.map((r) => (
              <tr key={r.userId}>
                <td>
                  <strong>{r.name}</strong>
                </td>
                <td>{r.handled}</td>
                <td>{r.sev1}</td>
                <td className="mono">{formatDuration(r.avgAckMs)}</td>
                <td className="mono">{formatDuration(r.avgResolveMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function Analytics() {
  const [days, setDays] = useState(30);
  const overview = useAsync(() => get('/analytics/overview', { days }), [days]);
  const uptime = useAsync(() => get('/analytics/uptime', { days: 7 }), []);
  const teams = useAsync(() => get('/teams'), []);
  const services = useAsync(() => get('/services'), []);

  const data = overview.data;
  const totals = data ? data.totals : null;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Analytics</h1>
          <p className="muted">Reliability metrics computed live with MongoDB aggregation pipelines.</p>
        </div>
        <div className="segmented">
          {[7, 30, 90].map((d) => (
            <button key={d} className={days === d ? 'active' : ''} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      {overview.loading && !data && <Loader />}
      {overview.error && <ErrorBox message={overview.error} onRetry={overview.reload} />}

      {data && (
        <>
          <div className="grid grid-stats">
            <StatCard label="Incidents" value={totals.total} hint={`${totals.open} still open`} />
            <StatCard label="MTTA" value={formatDuration(totals.mttaMs)} hint="mean time to acknowledge" />
            <StatCard label="MTTR" value={formatDuration(totals.mttrMs)} hint="mean time to resolve" />
            <StatCard
              label="Auto-healed"
              value={totals.total ? `${Math.round((totals.autoHealed / totals.total) * 100)}%` : '—'}
              hint={`${totals.autoHealed} with no human needed`}
              tone="purple"
            />
            <StatCard
              label="Escalated"
              value={totals.escalated}
              hint="first responder did not answer"
              tone={totals.escalated ? 'orange' : undefined}
            />
          </div>

          <div className="grid grid-2">
            <section className="card">
              <div className="card-header">
                <h2>Incidents per day</h2>
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={data.perDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} stroke="#64748b" fontSize={11} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} width={28} />
                    <Tooltip {...tooltipStyle} />
                    <Bar dataKey="count" name="Incidents" fill="#7c5cff" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="sev1" name="SEV1" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2>By severity and source</h2>
              </div>
              <div className="chart-pair">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={data.bySeverity}>
                    <XAxis dataKey="severity" stroke="#64748b" fontSize={11} />
                    <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} width={28} />
                    <Tooltip {...tooltipStyle} />
                    <Bar dataKey="count" name="Incidents" radius={[4, 4, 0, 0]}>
                      {data.bySeverity.map((s) => (
                        <Cell key={s.severity} fill={SEVERITY_COLORS[s.severity]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={data.bySource.map((s) => ({ ...s, label: SOURCE_LABELS[s.source] || s.source }))} layout="vertical">
                    <XAxis type="number" allowDecimals={false} stroke="#64748b" fontSize={11} />
                    <YAxis type="category" dataKey="label" stroke="#64748b" fontSize={11} width={110} />
                    <Tooltip {...tooltipStyle} />
                    <Bar dataKey="count" name="Incidents" radius={[0, 4, 4, 0]}>
                      {data.bySource.map((s, i) => (
                        <Cell key={s.source} fill={SOURCE_COLORS[i % SOURCE_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <div className="grid grid-2">
            <section className="card">
              <div className="card-header">
                <h2>Uptime · last 7 days</h2>
                <span className="muted small">from health checks</span>
              </div>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Status</th>
                    <th>Uptime</th>
                    <th>Avg response</th>
                    <th>Checks</th>
                  </tr>
                </thead>
                <tbody>
                  {(uptime.data ? uptime.data.services : []).map((s) => (
                    <tr key={s.serviceId}>
                      <td>
                        <strong>{s.name}</strong>
                      </td>
                      <td>
                        <ServiceStatusBadge status={s.status} />
                      </td>
                      <td className={`mono ${s.uptimePercent < 99 ? 'error-text' : 'ok-text'}`}>{s.uptimePercent.toFixed(2)}%</td>
                      <td className="mono">{s.avgResponseMs != null ? `${s.avgResponseMs}ms` : '—'}</td>
                      <td className="muted">{s.checks.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="card">
              <div className="card-header">
                <h2>Noisiest services</h2>
              </div>
              {!data.topServices.length && <Empty title="No incidents in this period" />}
              <table className="table compact">
                <tbody>
                  {data.topServices.map((s) => (
                    <tr key={s.serviceId}>
                      <td>
                        <strong>{s.name}</strong>
                      </td>
                      <td>{s.count} incidents</td>
                      <td className="muted">MTTR {formatDuration(s.mttrMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          <SloSection days={days} />

          {services.data && services.data.length > 0 && (
            <LatencyChart services={services.data.filter((s) => s.components.some((c) => c.type !== 'heartbeat'))} />
          )}

          {teams.data && <TeamPerformance teams={teams.data} />}
        </>
      )}
    </div>
  );
}
