import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { WorkspaceProvider } from '../../context/WorkspaceContext';
import StatusScreen from '../common/StatusScreen';
import DashboardLayout from './DashboardLayout';

/** Only signed-in users can see /app. Others are sent to login and brought back afterwards. */
export function ProtectedRoute() {
  const { user, loading, recovering } = useAuth();
  const location = useLocation();
  if (loading) return <StatusScreen loading title="Signing you in…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (recovering) return <Navigate to="/reset-password" replace />;
  return (
    <WorkspaceProvider key={user.id}>
      <DashboardLayout />
    </WorkspaceProvider>
  );
}

/** Login and signup redirect to the workspace when a session already exists. */
export function GuestOnly({ children }) {
  const { user, loading, recovering } = useAuth();
  const location = useLocation();
  if (loading) return <StatusScreen loading title="Loading…" />;
  if (recovering) return <Navigate to="/reset-password" replace />;
  if (user) return <Navigate to={location.state?.from?.pathname || '/app'} replace />;
  return children;
}
