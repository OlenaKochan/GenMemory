import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { AppLayout } from './components/layout/AppLayout.jsx';
import { PageLoader } from './components/ui/index.js';
import { useAuth } from './context/AuthContext.jsx';
import { useI18n } from './i18n/index.jsx';
import AuthPage from './pages/AuthPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';

// Heavier pages are loaded on demand to keep the first load small.
const TreePage = lazy(() => import('./pages/TreePage.jsx'));
const PersonProfilePage = lazy(() => import('./pages/PersonProfilePage.jsx'));
const PhotosPage = lazy(() => import('./pages/PhotosPage.jsx'));
const RestorationPage = lazy(() => import('./pages/RestorationPage.jsx'));
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));
const JoinTreePage = lazy(() => import('./pages/JoinTreePage.jsx'));

/** Applies the user's theme preference (light / dark / system) to <html>. */
function useTheme(theme = 'light') {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

/** Uses the language saved in the user's account once they are logged in. */
function useSavedLanguage(saved) {
  const { language, setLanguage } = useI18n();
  useEffect(() => {
    if (saved && saved !== language) setLanguage(saved);
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Redirects to /auth when there is no valid session, remembering where the user wanted to go. */
function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  if (loading) return <PageLoader label={t('common.loading')} />;
  if (!user) return <Navigate to="/auth" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

export default function App() {
  const { user } = useAuth();
  const { language } = useI18n();
  useTheme(user?.preferences?.theme);
  useSavedLanguage(user?.preferences?.language);

  return (
    <ErrorBoundary>
      {/* key: switching language re-renders every page so all texts and dates update */}
      <Suspense key={language} fallback={<PageLoader />}>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/login" element={<Navigate to="/auth" replace />} />
          <Route path="/register" element={<Navigate to="/auth?mode=register" replace />} />
          <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route index element={<DashboardPage />} />
            <Route path="/tree" element={<TreePage />} />
            <Route path="/profile/person/:id" element={<PersonProfilePage />} />
            <Route path="/photos" element={<PhotosPage />} />
            <Route path="/restoration" element={<RestorationPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/join/:token" element={<JoinTreePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
