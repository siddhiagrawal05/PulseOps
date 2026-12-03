export const STATUS_LABELS = {
  auto_healing: 'Auto-healing',
  triggered: 'Triggered',
  acknowledged: 'Acknowledged',
  investigating: 'Investigating',
  resolved: 'Resolved',
};

export const SERVICE_STATUS_LABELS = {
  operational: 'Operational',
  degraded: 'Degraded',
  partial_outage: 'Partial outage',
  major_outage: 'Major outage',
};

export const COMPONENT_STATUS_LABELS = {
  operational: 'Operational',
  degraded: 'Slow',
  down: 'Down',
};

export const SOURCE_LABELS = {
  monitor: 'Uptime monitor',
  api: 'API alert',
  user_reports: 'User reports',
  manual: 'Declared manually',
};

export const ROLE_LABELS = {
  admin: 'Admin',
  lead: 'Team Lead',
  engineer: 'Engineer',
  stakeholder: 'Stakeholder',
};

export const CHECK_TYPE_LABELS = {
  http: 'HTTP',
  keyword: 'Keyword',
  tcp: 'TCP port',
  ssl: 'SSL certificate',
  heartbeat: 'Heartbeat',
};

export const CHECK_TYPE_HELP = {
  http: 'Calls a URL and expects a specific HTTP status code.',
  keyword: 'Calls a URL and checks that the page contains a word, catching error pages that still return 200.',
  tcp: 'Opens a TCP connection to a host and port, for databases, caches and other non-HTTP services.',
  ssl: 'Reads the HTTPS certificate and warns before it expires.',
  heartbeat: 'Your cron job or worker calls PulseOps on a schedule. If it stops calling, PulseOps raises an incident.',
};

export const BUDGET_LABELS = {
  healthy: 'Healthy',
  at_risk: 'At risk',
  exhausted: 'Exhausted',
  no_data: 'No data',
};

export const TARGET_LABELS = {
  on_call: 'On-call engineer',
  team_lead: 'Team lead',
  admin: 'Admin',
};

export function formatDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function timeAgo(date) {
  if (!date) return '—';
  const seconds = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatDateTime(date) {
  if (!date) return '—';
  return new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatTime(date) {
  if (!date) return '';
  return new Date(date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function incidentDuration(incident) {
  if (!incident || !incident.triggeredAt) return null;
  const end = incident.resolvedAt ? new Date(incident.resolvedAt).getTime() : Date.now();
  return end - new Date(incident.triggeredAt).getTime();
}

export const firstName = (name = '') => name.split(' ')[0];
