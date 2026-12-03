import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Loader } from './States.jsx';

export default function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <Loader full label="Loading PulseOps" />;
  if (!user && location.pathname === '/') return <Navigate to="/welcome" replace />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="card empty">
        <h3>Not allowed</h3>
        <p>Your role ({user.role}) does not have access to this page.</p>
      </div>
    );
  }
  return children;
}
