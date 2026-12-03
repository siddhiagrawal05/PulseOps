import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import axios from 'axios';
import { errorMessage } from '../api/client.js';
import { Logo } from '../components/States.jsx';
import { COMPONENT_STATUS_LABELS, formatDateTime, SERVICE_STATUS_LABELS, STATUS_LABELS, timeAgo } from '../utils/format.js';

const publicApi = axios.create({ baseURL: '/api/public' });
const SUBSCRIPTIONS_KEY = 'pulseops_subscriptions';

const OVERALL_TEXT = {
  operational: 'All systems operational',
  degraded: 'Some systems are slow',
  partial_outage: 'Partial outage',
  major_outage: 'Major outage',
};

function readSubscriptions() {
  try {
    return JSON.parse(window.localStorage.getItem(SUBSCRIPTIONS_KEY) || '[]');
  } catch (err) {
    return [];
  }
}

function writeSubscriptions(list) {
  try {
    window.localStorage.setItem(SUBSCRIPTIONS_KEY, JSON.stringify(list));
  } catch (err) {
    return;
  }
}

function UptimeBars({ slug, refreshKey }) {
  const [history, setHistory] = useState(null);

  useEffect(() => {
    publicApi
      .get(`/services/${slug}/history`, { params: { days: 90 } })
      .then((res) => setHistory(res.data.data))
      .catch(() => setHistory(null));
  }, [slug, refreshKey]);

  if (!history) return <div className="uptime-bars skeleton" />;

  return (
    <div className="uptime">
      <div className="uptime-bars">
        {history.bars.map((bar) => (
          <span
            key={bar.date}
            className={`ubar ubar-${bar.level}`}
            title={
              bar.incidents
                ? `${bar.date}: ${bar.incidents} incident${bar.incidents > 1 ? 's' : ''}, ${bar.downtimeMinutes} min affected`
                : `${bar.date}: no incidents`
            }
          />
        ))}
      </div>
      <div className="uptime-legend">
        <span>90 days ago</span>
        <span>{history.uptimePercent.toFixed(2)}% uptime</span>
        <span>Today</span>
      </div>
      <div className="uptime-source">{history.source === 'health-checks' ? 'Based on health checks' : 'Based on incident history'}</div>
    </div>
  );
}

function ServiceBlock({ service, refreshKey, subscribed, onSubscribed, notify }) {
  const [reporting, setReporting] = useState(false);
  const [component, setComponent] = useState('');
  const [reportResult, setReportResult] = useState(null);
  const [email, setEmail] = useState('');
  const [showSubscribe, setShowSubscribe] = useState(false);
  const [busy, setBusy] = useState(false);

  const sendReport = async () => {
    setBusy(true);
    try {
      const res = await publicApi.post(`/services/${service.slug}/reports`, component ? { componentId: component } : {});
      setReportResult({
        ok: true,
        text: `Thanks! ${res.data.data.count} ${res.data.data.count === 1 ? 'person has' : 'people have'} reported problems in the last ${res.data.data.windowMinutes} minutes.`,
      });
      setReporting(false);
    } catch (err) {
      setReportResult({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const subscribe = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await publicApi.post(`/services/${service.slug}/subscribe`, { email });
      onSubscribed(service.slug);
      notify(res.data.message);
      setShowSubscribe(false);
      setEmail('');
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`status-service status-${service.status}`}>
      <div className="status-service-head">
        <div>
          <h2>{service.name}</h2>
          {service.description && <p>{service.description}</p>}
        </div>
        {service.inMaintenance && service.status === 'operational' ? (
          <span className="status-pill pill-maintenance">Under maintenance</span>
        ) : (
          <span className={`status-pill pill-${service.status}`}>{SERVICE_STATUS_LABELS[service.status]}</span>
        )}
      </div>

      {service.maintenance &&
        service.maintenance.active.map((m) => (
          <div key={m._id} className="status-maintenance active">
            <div className="status-incident-head">
              <strong>🛠 {m.title}</strong>
              <span className="small">In progress · until {formatDateTime(m.endsAt)}</span>
            </div>
            {m.description && <p>{m.description}</p>}
            {m.components.length > 0 && <p className="small">Affects: {m.components.join(', ')}</p>}
          </div>
        ))}
      {service.maintenance &&
        service.maintenance.upcoming.map((m) => (
          <div key={m._id} className="status-maintenance">
            <div className="status-incident-head">
              <strong>Scheduled: {m.title}</strong>
              <span className="small">
                {formatDateTime(m.startsAt)} → {formatDateTime(m.endsAt)}
              </span>
            </div>
            {m.description && <p>{m.description}</p>}
          </div>
        ))}

      {service.activeIncidents.map((incident) => (
        <div key={incident.code} className="status-incident">
          <div className="status-incident-head">
            <strong>{incident.title}</strong>
            <span className="muted small">
              {STATUS_LABELS[incident.status]} · started {timeAgo(incident.triggeredAt)}
            </span>
          </div>
          {incident.publicMessage && (
            <p>
              <strong>Update:</strong> {incident.publicMessage.text}{' '}
              <span className="muted small">({timeAgo(incident.publicMessage.updatedAt)})</span>
            </p>
          )}
          {!incident.publicMessage && <p className="muted">We are aware of this issue and our team has been alerted.</p>}
        </div>
      ))}

      <ul className="status-components">
        {service.components.map((c) => (
          <li key={c._id}>
            <span>{c.name}</span>
            <span className={`comp-status comp-${c.status}`}>{COMPONENT_STATUS_LABELS[c.status]}</span>
          </li>
        ))}
      </ul>

      <UptimeBars slug={service.slug} refreshKey={refreshKey} />

      <div className="status-actions">
        {!reporting ? (
          <button className="btn-public" onClick={() => setReporting(true)}>
            Not working for me
          </button>
        ) : (
          <div className="report-box">
            <select value={component} onChange={(e) => setComponent(e.target.value)}>
              <option value="">Something is wrong (not sure what)</option>
              {service.components.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} is not working
                </option>
              ))}
            </select>
            <button className="btn-public primary" onClick={sendReport} disabled={busy}>
              Send report
            </button>
            <button className="btn-public ghost" onClick={() => setReporting(false)}>
              Cancel
            </button>
          </div>
        )}
        {subscribed ? (
          <span className="subscribed">🔔 You will be notified when issues are resolved</span>
        ) : showSubscribe ? (
          <form className="report-box" onSubmit={subscribe}>
            <input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn-public primary" disabled={busy}>
              Notify me
            </button>
          </form>
        ) : (
          <button className="btn-public ghost" onClick={() => setShowSubscribe(true)}>
            🔔 Notify me when fixed
          </button>
        )}
      </div>
      {reportResult && <p className={reportResult.ok ? 'report-ok' : 'report-error'}>{reportResult.text}</p>}
      {service.reports.count > 0 && (
        <p className="muted small">
          {service.reports.count} user report{service.reports.count === 1 ? '' : 's'} in the last {service.reports.windowMinutes} minutes
        </p>
      )}

      {service.recentIncidents.length > 0 && (
        <details className="past-incidents">
          <summary>Past incidents (7 days)</summary>
          <ul>
            {service.recentIncidents.map((incident) => (
              <li key={incident.code}>
                <strong>{incident.title}</strong>
                <span className="muted small"> · resolved {formatDateTime(incident.resolvedAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export default function StatusPage() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [subscriptions, setSubscriptions] = useState(readSubscriptions);
  const [banner, setBanner] = useState(null);
  const timer = useRef(null);
  const subscriptionsRef = useRef(subscriptions);
  subscriptionsRef.current = subscriptions;

  const load = () =>
    publicApi
      .get('/status')
      .then((res) => {
        setStatus(res.data.data);
        setError('');
      })
      .catch((err) => setError(errorMessage(err)));

  const notify = (text, isError = false) => {
    setBanner({ text, isError });
    setTimeout(() => setBanner(null), 7000);
  };

  useEffect(() => {
    document.title = 'System Status · PulseOps';
    load();
    const fallback = setInterval(load, 30000);
    const socket = io('/public', { transports: ['websocket', 'polling'] });
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        load();
        setRefreshKey((k) => k + 1);
      }, 500);
    };
    socket.on('status:refresh', refresh);
    socket.on('reports:count', refresh);
    socket.on('incident:resolved', (payload) => {
      refresh();
      if (subscriptionsRef.current.includes(payload.slug)) {
        notify(`✅ Resolved: ${payload.serviceName} is working again (${payload.title})`);
      }
    });
    return () => {
      clearInterval(fallback);
      clearTimeout(timer.current);
      socket.disconnect();
      document.title = 'PulseOps';
    };
  }, []);

  const onSubscribed = (slug) => {
    const next = [...new Set([...subscriptions, slug])];
    setSubscriptions(next);
    writeSubscriptions(next);
  };

  return (
    <div className="status-page">
      <header className="status-header">
        <div className="status-brand">
          <Logo size={30} />
          <span>System Status</span>
        </div>
        <Link to="/login" className="status-login">
          Team login →
        </Link>
      </header>

      {banner && <div className={`status-banner ${banner.isError ? 'error' : ''}`}>{banner.text}</div>}

      <main className="status-main">
        {error && <div className="status-overall overall-major_outage">Status is temporarily unavailable: {error}</div>}
        {!status && !error && <div className="status-overall">Loading status…</div>}
        {status && (
          <>
            <div className={`status-overall overall-${status.overall}`}>
              <span className="overall-icon">{status.overall === 'operational' ? '✓' : '!'}</span>
              <div>
                <strong>{OVERALL_TEXT[status.overall]}</strong>
                <span>Updated live · last refreshed {timeAgo(status.updatedAt)}</span>
              </div>
            </div>
            {status.services.map((service) => (
              <ServiceBlock
                key={service.slug}
                service={service}
                refreshKey={refreshKey}
                subscribed={subscriptions.includes(service.slug)}
                onSubscribed={onSubscribed}
                notify={notify}
              />
            ))}
          </>
        )}
      </main>
      <footer className="status-footer">Powered by PulseOps · health checks run every 10 seconds</footer>
    </div>
  );
}
