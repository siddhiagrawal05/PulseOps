import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext.jsx';
import { Logo } from '../components/States.jsx';
import Icon, { PulseLine } from '../components/Icons.jsx';

const STEPS = [
  {
    icon: 'activity',
    title: 'Detect',
    text: 'Every component is checked every 10 seconds: HTTP, keyword, TCP port, SSL certificate and cron heartbeats.',
  },
  {
    icon: 'refresh',
    title: 'Auto-heal',
    text: 'A crashed service is restarted automatically. Most incidents close before anyone wakes up.',
  },
  { icon: 'bell', title: 'Page', text: 'If healing fails, the on-call engineer is paged, then the team lead, then the admin.' },
  { icon: 'teams', title: 'Fix together', text: 'Every incident gets a live war room with chat, presence and a tamper-proof timeline.' },
  {
    icon: 'globe',
    title: 'Inform users',
    text: 'A public status page turns red instantly. Users can report problems and get notified when it is fixed.',
  },
  { icon: 'sparkles', title: 'Learn', text: 'AI writes the postmortem. Dashboards track MTTA, MTTR, uptime and SLO error budgets.' },
];

const FEATURES = [
  {
    icon: 'activity',
    title: '5 kinds of health check',
    text: 'HTTP, keyword, TCP, SSL expiry and push-based heartbeats for scheduled jobs.',
  },
  { icon: 'bot', title: 'Self-healing', text: 'Restarts crashed services through a supervisor and closes the incident by itself.' },
  { icon: 'bell', title: 'Escalation engine', text: 'On-call rotations with timed escalation levels and a full-screen paging alarm.' },
  { icon: 'users2', title: 'User report spikes', text: '"Not working for me" reports open an incident even when health checks look fine.' },
  { icon: 'clock', title: 'Maintenance windows', text: 'Planned work pauses alerts, shows a banner to users and re-checks when it ends.' },
  {
    icon: 'analytics',
    title: 'SLOs and latency',
    text: 'Error budgets, p50, p95 and p99 latency and 90-day uptime from MongoDB aggregation.',
  },
  { icon: 'sparkles', title: 'AI built in', text: 'Postmortems, plain-English summaries, similar past incidents and an assistant.' },
  { icon: 'shield', title: 'Secure by design', text: 'bcrypt, rotating JWT sessions, two-factor auth, lockout, roles and an audit log.' },
];

const ROLES = [
  { name: 'Admin', text: 'Manages users, teams, services, health checks, API keys and the audit log.' },
  { name: 'Team Lead', text: 'Runs the on-call rotation, declares incidents, posts updates and writes postmortems.' },
  { name: 'On-call Engineer', text: 'Gets paged, acknowledges, fixes the problem in the war room and resolves it.' },
  { name: 'Stakeholder', text: 'Follows incidents in plain English with read-only access to every dashboard.' },
];

const STACK = [
  'Node.js',
  'Express',
  'MongoDB',
  'Mongoose',
  'Socket.IO',
  'EventEmitter',
  'JWT',
  'bcrypt',
  'React',
  'Vite',
  'Recharts',
  'Gemini AI',
];

const REPLAY = [
  { at: '02:00:00', tone: 'red', text: 'Feed on PixelGram stops responding' },
  { at: '02:00:07', tone: 'red', text: 'Health check fails → incident INC-2041 opened' },
  { at: '02:00:08', tone: 'purple', text: 'Auto-heal sends a restart command' },
  { at: '02:00:15', tone: 'green', text: 'All components healthy again' },
  { at: '02:00:15', tone: 'green', text: 'Incident closed by itself. Nobody was woken up.' },
];

const STATUS_TEXT = {
  operational: 'All systems operational',
  degraded: 'Some systems are degraded',
  partial_outage: 'Partial outage in progress',
  major_outage: 'Major outage in progress',
};

const DOT = { operational: 'green', degraded: 'amber', partial_outage: 'orange', major_outage: 'red' };

function LiveStatus() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      axios
        .get('/api/public/status')
        .then((res) => active && setStatus(res.data.data))
        .catch(() => active && setStatus(null));
    load();
    const id = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  return (
    <div className="landing-status">
      <div className="landing-status-head">
        <span className="landing-live">
          <span className="dot dot-green pulse" /> LIVE
        </span>
        <span className="muted small">from this PulseOps server</span>
      </div>
      <h3>{status ? STATUS_TEXT[status.overall] || 'Checking…' : 'Checking services…'}</h3>
      <PulseLine className="landing-status-line" color={status && status.overall !== 'operational' ? 'var(--red)' : 'var(--green)'} />
      <ul>
        {(status ? status.services : []).map((s) => (
          <li key={s.slug}>
            <span className={`dot dot-${DOT[s.status] || 'gray'} ${s.status !== 'operational' ? 'pulse' : ''}`} />
            <strong>{s.name}</strong>
            <span className="muted small">{s.components.length} components</span>
            <span className={`landing-status-tag tag-${DOT[s.status] || 'gray'}`}>{s.status.replace('_', ' ')}</span>
          </li>
        ))}
      </ul>
      <Link to="/status" className="landing-status-link">
        Open the public status page →
      </Link>
    </div>
  );
}

function Replay() {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setShown((n) => (n >= REPLAY.length + 2 ? 0 : n + 1)), 1300);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="landing-replay">
      <div className="landing-replay-head">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="muted small mono">example: a 2 AM outage, handled</span>
      </div>
      <ul>
        {REPLAY.slice(0, Math.min(shown, REPLAY.length)).map((line, i) => (
          <li key={i} className={`replay-${line.tone}`}>
            <span className="mono">{line.at}</span>
            <span>{line.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/" replace />;

  return (
    <div className="landing">
      <div className="landing-glow glow-1" />
      <div className="landing-glow glow-2" />

      <header className="landing-nav">
        <div className="landing-brand">
          <Logo size={30} />
          <strong>PulseOps</strong>
        </div>
        <nav>
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#roles">Roles</a>
          <Link to="/status">Status</Link>
        </nav>
        <Link to="/login" className="btn btn-primary">
          Sign in
        </Link>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-copy">
          <span className="landing-eyebrow">
            <Icon name="activity" size={14} /> Incident management · Uptime monitoring
          </span>
          <h1>
            When your app goes down,
            <br />
            <span className="gradient-text">PulseOps is already on it.</span>
          </h1>
          <p>
            PulseOps watches every part of your product, heals simple failures by itself, pages the right engineer when it can't, and keeps
            your users informed until it is fixed.
          </p>
          <div className="landing-cta">
            <Link to="/login" className="btn btn-primary btn-lg">
              Sign in to the console
            </Link>
            <Link to="/status" className="btn btn-lg">
              <Icon name="globe" size={16} />
              View live status
            </Link>
          </div>
          <div className="landing-proof">
            <span>
              <strong>10s</strong> detection
            </span>
            <span>
              <strong>~15s</strong> auto-heal
            </span>
            <span>
              <strong>4</strong> roles
            </span>
            <span>
              <strong>52</strong> automated tests
            </span>
          </div>
        </div>
        <div className="landing-hero-visual">
          <LiveStatus />
          <Replay />
        </div>
      </section>

      <section className="landing-section" id="how">
        <h2>From outage to answer in six steps</h2>
        <p className="landing-sub">The same flow big tech companies use, automated end to end.</p>
        <div className="landing-steps">
          {STEPS.map((step, i) => (
            <div key={step.title} className="landing-step" style={{ animationDelay: `${i * 90}ms` }}>
              <span className="landing-step-num">{i + 1}</span>
              <span className="landing-step-icon">
                <Icon name={step.icon} size={20} />
              </span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" id="features">
        <h2>Everything an on-call team needs</h2>
        <p className="landing-sub">Built from scratch with Node.js, Express, MongoDB and React.</p>
        <div className="landing-features">
          {FEATURES.map((f) => (
            <div key={f.title} className="landing-feature">
              <span className="landing-feature-icon">
                <Icon name={f.icon} size={18} />
              </span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" id="roles">
        <h2>One platform, four roles</h2>
        <p className="landing-sub">Role-based access control decides what every person can see and do.</p>
        <div className="landing-roles">
          {ROLES.map((r) => (
            <div key={r.name} className="landing-role">
              <h3>{r.name}</h3>
              <p>{r.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-stack">
          {STACK.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      </section>

      <section className="landing-final">
        <h2>See it heal itself.</h2>
        <p>Sign in as an admin, open the Chaos Lab and crash a service. PulseOps does the rest.</p>
        <Link to="/login" className="btn btn-primary btn-lg">
          Sign in
        </Link>
      </section>

      <footer className="landing-footer">
        <Logo size={20} />
        <span>PulseOps · Web Development 3 capstone project</span>
      </footer>
    </div>
  );
}
