import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useWorkspace } from '../../context/WorkspaceContext.jsx';
import { formatTimestamp } from '../../utils/formatters.js';
import { Icon } from '../common/Icon.jsx';
import { Logo } from '../common/Logo.jsx';
import { StatusBadge } from '../common/StatusBadge.jsx';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'overview', section: 'Monitor' },
  { id: 'environments', label: 'Environments', icon: 'layers', section: 'Monitor' },
  { id: 'compare', label: 'Compare Configurations', icon: 'compare', section: 'Monitor' },
  { id: 'promote', label: 'Safe Promotion', icon: 'promote', section: 'Release Control' },
  { id: 'rollback', label: 'Rollback History', icon: 'rollback', section: 'Release Control' },
  { id: 'history', label: 'Activity History', icon: 'history', section: 'Audit & Admin' },
  { id: 'settings', label: 'Settings', icon: 'settings', section: 'Audit & Admin' }
];

export function AppShell({ currentPage, onNavigate, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, logout } = useAuth();
  const {
    health,
    projects,
    selectedProjectId,
    setSelectedProjectId,
    lastSyncedAt,
    loading,
    refreshWorkspace
  } = useWorkspace();

  const flagsmithState = health?.dependencies?.flagsmith;
  const flagsmithStatusLabel = flagsmithState?.reachable
    ? 'Flagsmith Connected'
    : flagsmithState?.configured === false
    ? 'Flagsmith Unconfigured'
    : 'Flagsmith Unreachable';

  const flagsmithBadgeValue = flagsmithState?.reachable ? 'CONNECTED' : 'DEGRADED';

  const sections = ['Monitor', 'Release Control', 'Audit & Admin'];

  const handleSelectNav = (id) => {
    onNavigate(id);
    setSidebarOpen(false);
  };

  return (
    <div className="app-layout">
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Main Navigation">
        <div className="sidebar-header">
          <Logo />
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {sections.map((section) => (
            <div key={section}>
              <div className="nav-section-label">{section}</div>
              {NAV_ITEMS.filter((item) => item.section === section).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${currentPage === item.id ? 'active' : ''}`}
                  onClick={() => handleSelectNav(item.id)}
                >
                  <Icon name={item.icon} size={16} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
            Track 3 · Open Source Flagsmith
          </div>
          <div style={{ marginTop: '2px' }}>
            Detect drift. Prevent unsafe releases.
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <Icon name="menu" size={18} />
            </button>

            <div className="project-select-wrap">
              <label htmlFor="global-project-select" className="project-select-label">
                Project
              </label>
              <select
                id="global-project-select"
                className="select select-inline"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
              >
                <option value="all">All Projects ({projects.length})</option>
                {projects.map((p) => (
                  <option key={p.projectId} value={String(p.projectId)}>
                    {p.projectName}
                  </option>
                ))}
              </select>
            </div>

            <StatusBadge value={flagsmithBadgeValue} label={flagsmithStatusLabel} withDot />
          </div>

          <div className="topbar-right">
            <span className="sync-meta">
              Synced: <span className="mono">{formatTimestamp(lastSyncedAt)}</span>
            </span>

            <button
              type="button"
              className="btn btn-sm"
              onClick={refreshWorkspace}
              disabled={loading}
              title="Refresh Flagsmith environments"
            >
              <Icon name="refresh" size={14} className={loading ? 'spin' : ''} />
              <span>{loading ? 'Syncing' : 'Refresh'}</span>
            </button>

            {user && (
              <div className="user-chip">
                <span className="user-email" title={user.email}>
                  {user.displayName || user.email}
                </span>
                <StatusBadge value={user.role} label={user.role.toUpperCase()} />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={logout}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <Icon name="logout" size={14} />
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
