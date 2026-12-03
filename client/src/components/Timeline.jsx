import { formatTime } from '../utils/format.js';

const toneFor = (action) => {
  if (/auto_healed|resolved|recovered|accepted/.test(action)) return 'green';
  if (/escalated|failed|error|no_recovery|severity/.test(action)) return 'red';
  if (/heal/.test(action)) return 'purple';
  if (/acknowledged|investigating|assigned/.test(action)) return 'amber';
  if (/paged|created|component_added|spike/.test(action)) return 'orange';
  if (/public_update|subscribers|postmortem/.test(action)) return 'blue';
  return 'gray';
};

export default function Timeline({ entries }) {
  if (!entries.length) return <p className="muted">No events yet.</p>;
  return (
    <ol className="timeline">
      {entries.map((entry) => (
        <li key={entry._id} className={`tl-item tl-${toneFor(entry.action)}`}>
          <span className="tl-dot" />
          <div className="tl-content">
            <div className="tl-meta">
              <span className="tl-time">{formatTime(entry.createdAt)}</span>
              <span className="tl-actor">{entry.actorLabel}</span>
            </div>
            <p>{entry.message}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
