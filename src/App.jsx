import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { GuestOnly, ProtectedRoute } from './components/layout/RouteGuards';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import DashboardPage from './pages/DashboardPage';
import ProjectsPage from './pages/ProjectsPage';
import TasksPage from './pages/TasksPage';
import TeamPage from './pages/TeamPage';
import ResourcesPage from './pages/ResourcesPage';
import CalendarPage from './pages/CalendarPage';
import SettingsPage from './pages/SettingsPage';
import HelpPage from './pages/HelpPage';
import NotFoundPage from './pages/NotFoundPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import StatusScreen from './components/common/StatusScreen';
import { isSupabaseConfigured } from './lib/supabase';

/** Scroll to the top when the route changes (but not for in-page #anchors). */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Shown until real Supabase keys are pasted into .env. */
function MissingConfig() {
  return (
    <StatusScreen tone="error" title="Connect BuildSphere to Supabase">
      <p>The Supabase keys are missing from your <code>.env</code> file.</p>
      <ol>
        <li>Open your project at <strong>supabase.com/dashboard</strong> → <em>Project Settings</em> → <em>API</em> (or the <em>Connect</em> button).</li>
        <li>Copy the <em>Project URL</em> into <code>VITE_SUPABASE_URL</code>.</li>
        <li>Copy the <em>anon public</em> key (or the <em>publishable</em> key) into <code>VITE_SUPABASE_ANON_KEY</code>.</li>
        <li>Save <code>.env</code>, stop the dev server (Ctrl + C) and run <code>npm run dev</code> again.</li>
      </ol>
    </StatusScreen>
  );
}

export default function App() {
  if (!isSupabaseConfigured) return <MissingConfig />;
  return (
    <AuthProvider>
      <ToastProvider>
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/signup" element={<GuestOnly><SignupPage /></GuestOnly>} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/app" element={<ProtectedRoute />}>
            <Route index element={<DashboardPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="resources" element={<ResourcesPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="help" element={<HelpPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
