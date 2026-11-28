import { useCallback, useEffect, useState } from 'react';
import { Logo } from './components/common/Logo.jsx';
import { AppShell } from './components/layout/AppShell.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { WorkspaceProvider } from './context/WorkspaceContext.jsx';
import { ComparePage } from './pages/ComparePage.jsx';
import { EnvironmentsPage } from './pages/EnvironmentsPage.jsx';
import { HistoryPage } from './pages/HistoryPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OverviewPage } from './pages/OverviewPage.jsx';
import { PromotePage } from './pages/PromotePage.jsx';
import { RollbackPage } from './pages/RollbackPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';

const VALID_PAGES = new Set([
  'overview',
  'environments',
  'compare',
  'promote',
  'rollback',
  'history',
  'settings'
]);

function readPageFromHash() {
  const cleaned = window.location.hash.replace(/^#\/?/, '').trim();
  return VALID_PAGES.has(cleaned) ? cleaned : 'overview';
}

function FlagGuardApp() {
  const { isAuthenticated, loading } = useAuth();
  const [currentPage, setCurrentPage] = useState(readPageFromHash);
  const [envInspectId, setEnvInspectId] = useState(null);
  const [comparePair, setComparePair] = useState(null);
  const [promotePrefill, setPromotePrefill] = useState(null);

  useEffect(() => {
    const onHashChange = () => {
      setCurrentPage(readPageFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((page, options = {}) => {
    const target = VALID_PAGES.has(page) ? page : 'overview';
    if (options.selectedEnvId !== undefined) {
      setEnvInspectId(options.selectedEnvId);
    }
    window.location.hash = `#/${target}`;
    setCurrentPage(target);
  }, []);

  const handleOpenCompare = useCallback(
    (sourceId, targetId) => {
      setComparePair({ sourceId, targetId });
      navigate('compare');
    },
    [navigate]
  );

  const handlePromoteSelected = useCallback(
    (payload) => {
      setPromotePrefill(payload);
      navigate('promote');
    },
    [navigate]
  );

  if (loading) {
    return (
      <div className="login-shell">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
          <Logo showTagline />
          <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
            Verifying operator session...
          </span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  return (
    <AppShell currentPage={currentPage} onNavigate={navigate}>
      {currentPage === 'overview' && (
        <OverviewPage onNavigate={navigate} onOpenCompare={handleOpenCompare} />
      )}
      {currentPage === 'environments' && (
        <EnvironmentsPage initialEnvId={envInspectId} onOpenCompare={handleOpenCompare} />
      )}
      {currentPage === 'compare' && (
        <ComparePage initialPair={comparePair} onPromoteSelected={handlePromoteSelected} />
      )}
      {currentPage === 'promote' && (
        <PromotePage
          prefill={promotePrefill}
          onClearPrefill={() => setPromotePrefill(null)}
          onNavigate={navigate}
        />
      )}
      {currentPage === 'rollback' && <RollbackPage />}
      {currentPage === 'history' && <HistoryPage />}
      {currentPage === 'settings' && <SettingsPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceProvider>
        <FlagGuardApp />
      </WorkspaceProvider>
    </AuthProvider>
  );
}
