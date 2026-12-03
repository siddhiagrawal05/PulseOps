import { Link } from 'react-router-dom';
import { get, put, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocketEvent } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ComponentDot, ServiceStatusBadge, SeverityBadge, StatusBadge } from '../components/Badges.jsx';
import Sparkline from '../components/Sparkline.jsx';
import { Empty, ErrorBox, Loader, StatCard } from '../components/States.jsx';
import Icon, { PulseLine } from '../components/Icons.jsx';
import { useAsync, useLiveReload, useNow } from '../utils/hooks.js';
import { firstName, formatDuration, formatTime, incidentDuration, timeAgo } from '../utils/format.js';

const HEALTH = {
  operational: { tone: 'green', title: 'All systems operational', text: 'Every component is passing its health checks.' },
  degraded: { tone: 'amber', title: 'Performance is degraded', text: 'Some components are slow. PulseOps is watching them closely.' },
  partial_outage: { tone: 'orange', title: 'Partial outage', text: 'Some features are down. The response is under way.' },
  major_outage: { tone: 'red', title: 'Major outage', text: 'A service is down. The on-call engineer has been alerted.' },
};

const RANK = { operational: 0, degraded: 1, partial_outage: 2, major_outage: 3 };

function HealthHero({ services, openCount, canChaos }) {
  const list = services || [];
  const worst = list.reduce((acc, s) => (RANK[s.status] > RANK[acc] ? s.status : acc), 'operational');
  let health = HEALTH[worst] || HEALTH.operational;
  if (worst === 'operational' && openCount > 0) {
    health = {
      tone: 'amber',
      title: `${openCount} open incident${openCount === 1 ? '' : 's'}`,
      text: 'Health checks are passing, but the team is still working on reported problems.',
    };
  }
  const components = list.reduce((sum, s) => sum + s.components.length, 0);
  const affected = list.filter((s) => s.status !== 'operational').map((s) => s.name);
  return (
    <section className={`health-hero tone-${health.tone}`}>
      <div className="health-hero-main">
        <span className="health-orb">
          <Icon name={health.tone === 'green' ? 'check' : 'alert'} size={22} strokeWidth={2.6} />
        </span>
        <div>
          <h2>{services ? health.title : 'Checking services…'}</h2>
          <p>{affected.length ? `Affected: ${affected.join(', ')}. ${health.text}` : health.text}</p>
        </div>
      </div>
      <PulseLine className="health-hero-line" color="currentColor" />
      <div className="health-hero-stats">
        <div>
          <strong>{list.length}</strong>
          <span>services</span>
        </div>
        <div>
          <strong>{components}</strong>
          <span>components watched</span>
        </div>
        <div>
          <strong>10s</strong>
          <span>check interval</span>
        </div>
        <div>
          <strong>{openCount}</strong>
          <span>open incidents</span>
        </div>
        {canChaos && (
          <Link to="/chaos" className="btn btn-sm health-hero-btn">
            <Icon name="chaos" size={14} />
            Chaos Lab
          </Link>
        )}
      </div>
    </section>
  );
}

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

export default function Dashboard() {
  const { user, hasRole } = useAuth();
  const toast = useToast();
  useNow(1000);

  const open = useAsync(() => get('/incidents', { status: 'open', limit: 50 }), []);
  const recent = useAsync(() => get('/incidents', { status: 'resolved', limit: 5 }), []);
  const services = useAsync(() => get('/services'), []);
  const stats = useAsync(() => get('/analytics/overview', { days: 30 }), []);
  const teams = useAsync(() => get('/teams'), []);
  const activity = useAsync(() => get('/assistant/activity', { limit: 15 }), []);

  useSocketEvent('activity:new', (entry) => {
    activity.setData((list) => (list ? [entry, ...list.filter((e) => e._id !== entry._id)].slice(0, 15) : [entry]));
  });

  useLiveReload(['incident:new', 'incident:updated'], (silent) => {
    open.reload(silent);
    recent.reload(silent);
    stats.reload(silent);
  });
  useLiveReload(['service:updated'], services.reload);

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

  const acknowledge = async (incident) => {
    try {
      await put(`/incidents/${incident._id}/acknowledge`);
      toast.success('Acknowledged', `${incident.code}: escalation stopped`);
      open.reload(true);
    } catch (err) {
      toast.error('Could not acknowledge', errorMessage(err));
    }
  };

  const onCallTeams = (teams.data || []).filter((t) => t.currentOnCall && t.currentOnCall._id === user._id);
  const openItems = open.data ? open.data.items : [];
  const unacked = openItems.filter((i) => i.status === 'triggered' || i.status === 'auto_healing').length;
  const totals = stats.data ? stats.data.totals : null;
  const isResponder = hasRole('admin', 'lead', 'engineer');

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>
            {greeting()}, {firstName(user.name)}
          </h1>
          <p className="muted">
            {onCallTeams.length ? (
              <span className="oncall-chip">
                <span className="dot dot-green pulse" /> You are on call for {onCallTeams.map((t) => t.name).join(', ')}
              </span>
            ) : (
              'Here is what is happening across your services right now.'
            )}
          </p>
        </div>
        <Link to="/incidents" className="btn">
          <Icon name="incidents" size={15} />
          All incidents
        </Link>
      </div>

      <HealthHero services={services.data} openCount={open.data ? open.data.total : 0} canChaos={hasRole('admin', 'lead')} />

      <div className="grid grid-stats">
        <StatCard
          label="Open incidents"
          value={open.data ? open.data.total : '…'}
          tone={openItems.length ? 'red' : 'green'}
          icon="incidents"
        />
        <StatCard
          label="Waiting for a human"
          value={open.data ? unacked : '…'}
          hint="triggered or auto-healing"
          tone={unacked ? 'orange' : undefined}
          icon="bell"
        />
        <StatCard
          label="MTTA · 30 days"
          value={totals ? formatDuration(totals.mttaMs) : '…'}
          hint="mean time to acknowledge"
          icon="clock"
        />
        <StatCard label="MTTR · 30 days" value={totals ? formatDuration(totals.mttrMs) : '…'} hint="mean time to resolve" icon="timer" />
        <StatCard
          label="Auto-healed · 30 days"
          value={totals ? totals.autoHealed : '…'}
          hint={totals && totals.total ? `${Math.round((totals.autoHealed / totals.total) * 100)}% fixed with no human` : ''}
          tone="purple"
          icon="bot"
        />
      </div>

      <div className="grid grid-main">
        <div className="stack">
          <section className="card">
            <div className="card-header">
              <h2>Open incidents</h2>
              <span className="muted small">updates live</span>
            </div>
            {open.loading && !open.data && <Loader />}
            {open.error && <ErrorBox message={open.error} onRetry={open.reload} />}
            {open.data && !openItems.length && <Empty title="All clear">No open incidents. Everything is running normally.</Empty>}
            <ul className="incident-list">
              {openItems.map((incident) => (
                <li key={incident._id} className={`incident-row sev-${incident.severity}`}>
                  <Link to={`/incidents/${incident._id}`} className="incident-main">
                    <div className="incident-title">
                      <span className="mono">{incident.code}</span>
                      <SeverityBadge severity={incident.severity} />
                      <StatusBadge status={incident.status} />
                    </div>
                    <strong>{incident.title}</strong>
                    <span className="muted small">
                      {incident.service ? incident.service.name : 'Deleted service'} · {formatDuration(incidentDuration(incident))} ·{' '}
                      {incident.assignedTo ? `assigned to ${incident.assignedTo.name}` : 'unassigned'}
                    </span>
                  </Link>
                  {isResponder && ['triggered', 'auto_healing'].includes(incident.status) && (
                    <button className="btn btn-primary btn-sm" onClick={() => acknowledge(incident)}>
                      Acknowledge
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Live activity</h2>
              <span className="muted small">every action, as it happens</span>
            </div>
            {activity.data && !activity.data.length && <p className="muted">Nothing yet.</p>}
            <ul className="activity-feed">
              {(activity.data || []).map((entry) => (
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
        </div>

        <section className="card">
          <div className="card-header">
            <h2>Services</h2>
            <Link to="/services" className="muted small">
              manage →
            </Link>
          </div>
          {services.loading && !services.data && <Loader />}
          {services.data && !services.data.length && <Empty title="No services yet" />}
          <div className="service-mini-list">
            {(services.data || []).map((service) => (
              <div key={service._id} className="service-mini">
                <div className="service-mini-head">
                  <strong>{service.name}</strong>
                  <ServiceStatusBadge status={service.status} />
                </div>
                <div className="component-lines">
                  {service.components.map((c) => (
                    <div key={c._id} className="component-line">
                      <ComponentDot status={c.status} />
                      <span className="component-line-name">{c.name}</span>
                      {c.type === 'heartbeat' ? (
                        <span className="muted small">♥ {c.lastHeartbeatAt ? timeAgo(c.lastHeartbeatAt) : 'waiting'}</span>
                      ) : (
                        <Sparkline points={c.recentChecks || []} width={110} height={22} />
                      )}
                      <span className="muted small mono">{c.lastResponseTimeMs != null ? `${c.lastResponseTimeMs}ms` : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="card-header spaced">
            <h2>Recently resolved</h2>
          </div>
          <ul className="simple-list">
            {(recent.data ? recent.data.items : []).map((incident) => (
              <li key={incident._id}>
                <Link to={`/incidents/${incident._id}`}>
                  <span className="mono">{incident.code}</span> {incident.title}
                </Link>
                <span className="muted small">
                  {incident.resolution === 'auto_healed' ? '🤖 auto-healed' : 'resolved'} {timeAgo(incident.resolvedAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
