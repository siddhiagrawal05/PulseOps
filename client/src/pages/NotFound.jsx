import { Link } from 'react-router-dom';
import { Logo } from '../components/States.jsx';

export default function NotFound() {
  return (
    <div className="center-page">
      <Logo size={40} />
      <h1>404</h1>
      <p className="muted">This page is having its own outage. It does not exist.</p>
      <Link to="/" className="btn btn-primary">
        Back to PulseOps
      </Link>
    </div>
  );
}
