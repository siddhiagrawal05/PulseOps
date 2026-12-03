import { COMPONENT_STATUS_LABELS, ROLE_LABELS, SERVICE_STATUS_LABELS, SOURCE_LABELS, STATUS_LABELS } from '../utils/format.js';

const STATUS_TONES = {
  auto_healing: 'purple',
  triggered: 'red',
  acknowledged: 'amber',
  investigating: 'blue',
  resolved: 'green',
};

const SEVERITY_TONES = { SEV1: 'red', SEV2: 'orange', SEV3: 'amber' };

const SERVICE_TONES = {
  operational: 'green',
  degraded: 'amber',
  partial_outage: 'orange',
  major_outage: 'red',
};

const ROLE_TONES = { admin: 'purple', lead: 'blue', engineer: 'green', stakeholder: 'gray' };

export function StatusBadge({ status }) {
  return (
    <span className={`badge b-${STATUS_TONES[status] || 'gray'}`}>
      {status !== 'resolved' && <span className={`dot dot-${STATUS_TONES[status]} ${status === 'triggered' ? 'pulse' : ''}`} />}
      {STATUS_LABELS[status] || status}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  return <span className={`badge badge-solid b-${SEVERITY_TONES[severity] || 'gray'}`}>{severity}</span>;
}

export function ServiceStatusBadge({ status }) {
  return (
    <span className={`badge b-${SERVICE_TONES[status] || 'gray'}`}>
      <span className={`dot dot-${SERVICE_TONES[status]}`} />
      {SERVICE_STATUS_LABELS[status] || status}
    </span>
  );
}

export function ComponentDot({ status, withLabel = false }) {
  const tone = status === 'down' ? 'red' : status === 'degraded' ? 'amber' : 'green';
  return (
    <span className="component-dot" title={COMPONENT_STATUS_LABELS[status]}>
      <span className={`dot dot-${tone} ${status === 'down' ? 'pulse' : ''}`} />
      {withLabel && <span>{COMPONENT_STATUS_LABELS[status] || status}</span>}
    </span>
  );
}

export function RoleBadge({ role }) {
  return <span className={`badge b-${ROLE_TONES[role] || 'gray'}`}>{ROLE_LABELS[role] || role}</span>;
}

export function SourceBadge({ source }) {
  return <span className="badge b-gray">{SOURCE_LABELS[source] || source}</span>;
}
