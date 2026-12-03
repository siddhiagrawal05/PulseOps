import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { put, errorMessage } from '../api/client.js';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function PageAlert() {
  const { page, clearPage } = useSocket();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (!page) return null;
  const { incident, reason } = page;

  const acknowledge = async () => {
    setBusy(true);
    try {
      await put(`/incidents/${incident._id}/acknowledge`);
      toast.success('Acknowledged', `${incident.code}: escalation stopped`);
      clearPage();
      navigate(`/incidents/${incident._id}`);
    } catch (err) {
      toast.error('Could not acknowledge', errorMessage(err));
      clearPage();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-alert" role="alert">
      <div className="page-alert-icon">🚨</div>
      <div className="page-alert-text">
        <strong>{reason === 'escalated' ? 'Escalated to you' : 'You are being paged'}</strong>
        <span>
          {incident.code} · {incident.severity} · {incident.title}
        </span>
      </div>
      <div className="page-alert-actions">
        <button className="btn btn-light" onClick={acknowledge} disabled={busy}>
          {busy ? 'Acknowledging…' : 'Acknowledge'}
        </button>
        <button
          className="btn btn-ghost-light"
          onClick={() => {
            clearPage();
            navigate(`/incidents/${incident._id}`);
          }}
        >
          View
        </button>
        <button className="btn btn-ghost-light" onClick={clearPage} aria-label="Dismiss">
          ✕
        </button>
      </div>
    </div>
  );
}
