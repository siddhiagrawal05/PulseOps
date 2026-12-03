import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, errorMessage } from '../api/client.js';
import { useSocketEvent } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ErrorBox, Loader } from '../components/States.jsx';
import Icon from '../components/Icons.jsx';
import { useAsync } from '../utils/hooks.js';
import { formatTime, timeAgo } from '../utils/format.js';

const STATE_LABELS = {
  down: 'Down',
  slow: 'Slow (3s)',
  error: 'HTTP 500 errors',
  'wrong-content': 'Wrong page content',
  ok: 'Back to normal',
};

const COMPONENT_LABELS = {
  login: 'Login',
  feed: 'Feed',
  stories: 'Stories',
  dms: 'Direct Messages',
  checkout: 'Checkout',
  refunds: 'Refunds',
};

const SCENARIO_ICONS = {
  crash: 'alert',
  'crash-hard': 'incidents',
  recover: 'refresh',
  component: 'chaos',
  reports: 'users2',
  'job-stop': 'database',
  'job-fail': 'database',
  'job-start': 'heart',
};

function ServiceState({ service }) {
  const broken = service.components.filter((c) => c.state !== 'ok');
  let tone = 'green';
  let label = 'Running';
  if (!service.running) {
    tone = 'red';
    label = service.healBlocked ? 'Crashed · restarts blocked' : 'Crashed';
  } else if (broken.length) {
    tone = 'orange';
    label = 'Running · degraded';
  }
  return (
    <div className={`chaos-service tone-${tone}`}>
      <div className="chaos-service-head">
        <span className={`dot dot-${tone === 'orange' ? 'orange' : tone} ${tone !== 'green' ? 'pulse' : ''}`} />
        <strong>{service.name === 'pixelgram' ? 'PixelGram' : 'PayFlow API'}</strong>
        <span className="muted small mono">:{service.port}</span>
        <span className={`chaos-pill pill-${tone}`}>{label}</span>
      </div>
      <div className="chaos-components">
        {service.components.map((c) => (
          <span key={c.name} className={`chaos-chip ${c.state !== 'ok' ? 'chip-bad' : ''}`}>
            {COMPONENT_LABELS[c.name] || c.name}
            {c.state !== 'ok' && <em>{c.state}</em>}
          </span>
        ))}
      </div>
      <div className="muted small">
        {service.running ? `pid ${service.pid} · up since ${formatTime(service.startedAt)}` : 'process stopped'} · {service.restarts}{' '}
        auto-heal restart{service.restarts === 1 ? '' : 's'}
      </div>
    </div>
  );
}

function ScenarioCard({ scenario, meta, busy, onRun }) {
  const [service, setService] = useState('pixelgram');
  const [component, setComponent] = useState('feed');
  const [state, setState] = useState('down');

  return (
    <div className={`card scenario tone-${scenario.tone}`}>
      <div className="scenario-head">
        <span className="scenario-icon">
          <Icon name={SCENARIO_ICONS[scenario.id]} size={18} />
        </span>
        <h3>{scenario.title}</h3>
      </div>
      <p className="muted">{scenario.description}</p>
      <div className="scenario-expect">
        <Icon name="activity" size={14} />
        <span>{scenario.expect}</span>
      </div>

      {scenario.needs.includes('service') && (
        <div className="segmented">
          {meta.services.map((s) => (
            <button key={s.id} className={service === s.id ? 'active' : ''} onClick={() => setService(s.id)} type="button">
              {s.name}
            </button>
          ))}
        </div>
      )}

      {scenario.needs.includes('component') && (
        <div className="scenario-selects">
          <select className="input" value={component} onChange={(e) => setComponent(e.target.value)}>
            {meta.components.map((c) => (
              <option key={c.id} value={c.id}>
                {COMPONENT_LABELS[c.id]} ({c.service === 'pixelgram' ? 'PixelGram' : 'PayFlow'})
              </option>
            ))}
          </select>
          <select className="input" value={state} onChange={(e) => setState(e.target.value)}>
            {meta.states.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        className={`btn ${scenario.tone === 'green' ? 'btn-success' : 'btn-danger-solid'} btn-block`}
        disabled={busy}
        onClick={() => onRun({ scenario: scenario.id, service, component, state })}
      >
        <Icon name="play" size={14} />
        {busy ? 'Running…' : 'Run scenario'}
      </button>
    </div>
  );
}

export default function ChaosLab() {
  const toast = useToast();
  const meta = useAsync(() => get('/chaos'), []);
  const history = useAsync(() => get('/chaos/history'), []);
  const [running, setRunning] = useState(null);
  const [reactions, setReactions] = useState([]);

  useEffect(() => {
    const id = setInterval(() => meta.reload(true), 2500);
    return () => clearInterval(id);
  }, [meta.reload]);

  useSocketEvent('chaos:ran', (event) => {
    history.setData((list) => [event, ...(list || []).filter((e) => e._id !== event._id)].slice(0, 15));
  });

  useSocketEvent('activity:new', (entry) => {
    setReactions((list) => [entry, ...list.filter((e) => e._id !== entry._id)].slice(0, 12));
  });

  const run = async (body) => {
    setRunning(body.scenario);
    try {
      const res = await post('/chaos/run', body);
      toast.success('Scenario started', res.message);
      meta.reload(true);
    } catch (err) {
      toast.error('Could not run scenario', errorMessage(err));
    } finally {
      setRunning(null);
    }
  };

  const data = meta.data;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="title-with-icon">
            <span className="title-icon chaos-title-icon">
              <Icon name="chaos" size={20} />
            </span>
            Chaos Lab
          </h1>
          <p className="muted">
            Break the demo apps on purpose and watch PulseOps detect, heal, page and recover. Every run is recorded in the audit log.
          </p>
        </div>
        <a className="btn" href="/status" target="_blank" rel="noreferrer">
          <Icon name="globe" size={15} />
          Open status page
        </a>
      </div>

      {meta.loading && !data && <Loader />}
      {meta.error && !data && <ErrorBox message={meta.error} onRetry={meta.reload} />}

      {data && (
        <>
          <section className="card chaos-live">
            <div className="card-header">
              <h2>Demo services right now</h2>
              <span className="muted small">
                <span className="dot dot-green pulse" /> refreshes every 2.5s
              </span>
            </div>
            {!data.reachable ? (
              <div className="chaos-offline">
                <Icon name="alert" size={18} />
                The demo services are not running. Start everything with <code>npm run dev</code> from the project folder.
              </div>
            ) : (
              <div className="chaos-live-grid">
                {data.status.services.map((s) => (
                  <ServiceState key={s.name} service={s} />
                ))}
                <div className={`chaos-service tone-${data.status.backupJob.enabled ? 'green' : 'orange'}`}>
                  <div className="chaos-service-head">
                    <span className={`dot ${data.status.backupJob.enabled ? 'dot-green' : 'dot-orange pulse'}`} />
                    <strong>Nightly backup job</strong>
                    <span className={`chaos-pill pill-${data.status.backupJob.enabled ? 'green' : 'orange'}`}>
                      {data.status.backupJob.enabled ? 'Sending heartbeats' : 'Heartbeats stopped'}
                    </span>
                  </div>
                  <div className="chaos-components">
                    <span className="chaos-chip">Database Backup</span>
                  </div>
                  <div className="muted small">
                    last heartbeat {data.status.backupJob.lastSentAt ? timeAgo(data.status.backupJob.lastSentAt) : 'never'}
                  </div>
                </div>
              </div>
            )}
          </section>

          <div className="chaos-layout">
            <div className="scenario-grid">
              {data.scenarios.map((s) => (
                <ScenarioCard key={s.id} scenario={s} meta={data} busy={running === s.id || !data.reachable} onRun={run} />
              ))}
            </div>

            <div className="stack">
              <section className="card">
                <div className="card-header">
                  <h2>How PulseOps reacted</h2>
                  <Link to="/incidents" className="muted small">
                    incidents →
                  </Link>
                </div>
                {!reactions.length && <p className="muted small">Run a scenario. Every step PulseOps takes will appear here live.</p>}
                <ul className="activity-feed compact">
                  {reactions.map((entry) => (
                    <li key={entry._id}>
                      <span className="activity-time mono">{formatTime(entry.createdAt)}</span>
                      <div>
                        <span className="activity-actor">{entry.actorLabel}</span>{' '}
                        {entry.incident && entry.incident.code && (
                          <Link to={`/incidents/${entry.incident._id}`} className="mono activity-code">
                            {entry.incident.code}
                          </Link>
                        )}
                        <p>{entry.message}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="card">
                <div className="card-header">
                  <h2>Recent runs</h2>
                </div>
                {history.data && !history.data.length && <p className="muted small">No scenarios run yet.</p>}
                <ul className="simple-list">
                  {(history.data || []).map((e) => (
                    <li key={e._id}>
                      <span>{e.message}</span>
                      <span className="muted small">
                        {e.actorLabel} · {timeAgo(e.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
