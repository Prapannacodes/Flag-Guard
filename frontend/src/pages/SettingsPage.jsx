import { useCallback, useEffect, useState } from 'react';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import {
  createUser,
  listEnvironmentSettings,
  listUsers,
  updateEnvironmentSetting,
  updateUser
} from '../services/settingsApi.js';
import { formatTimestamp } from '../utils/formatters.js';

export function SettingsPage() {
  const { user, isAdmin } = useAuth();
  const { health, refreshWorkspace } = useWorkspace();

  const [envSettings, setEnvSettings] = useState([]);
  const [users, setUsers] = useState([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('promoter');
  const [creatingUser, setCreatingUser] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAdmin(true);
    setError(null);
    try {
      const [settingsData, usersData] = await Promise.all([
        listEnvironmentSettings(),
        listUsers()
      ]);
      setEnvSettings(settingsData);
      setUsers(usersData);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingAdmin(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleUpdateEnvSetting = async (envId, patch) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateEnvironmentSetting(envId, patch);
      setEnvSettings((prev) =>
        prev.map((s) => (s.flagsmithEnvId === envId ? updated : s))
      );
      setSuccessMsg(`Updated guardrails for ${updated.flagsmithEnvName}.`);
      await refreshWorkspace();
    } catch (err) {
      setError(err);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setCreatingUser(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const created = await createUser({
        email: newEmail.trim(),
        displayName: newDisplayName.trim(),
        password: newPassword,
        role: newRole
      });
      setUsers((prev) => [...prev, created]);
      setNewEmail('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('promoter');
      setSuccessMsg(`Created ${created.role} account for ${created.email}.`);
    } catch (err) {
      setError(err);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateUser = async (targetUser, patch) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateUser(targetUser._id, patch);
      setUsers((prev) => prev.map((u) => (u._id === targetUser._id ? updated : u)));
      setSuccessMsg(`Updated account settings for ${updated.email}.`);
    } catch (err) {
      setError(err);
    }
  };

  const dbStatus = health?.dependencies?.database;
  const flagsmithStatus = health?.dependencies?.flagsmith;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings &amp; Security</h1>
          <p className="page-subtitle">
            Integration diagnostics, credential isolation rules, environment guardrails, and RBAC administration.
          </p>
        </div>
      </div>

      {error && <ErrorBanner title="Settings Error" error={error} onDismiss={() => setError(null)} />}
      {successMsg && <div className="banner banner-success">{successMsg}</div>}

      <div className="grid-2">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h2 className="section-title">Integration Health &amp; Secret Isolation</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
            <div className="toolbar">
              <span style={{ color: 'var(--text-secondary)' }}>MongoDB Persistence</span>
              <StatusBadge
                value={dbStatus?.connected ? 'OK' : 'ERROR'}
                label={dbStatus?.connected ? 'Connected' : dbStatus?.state || 'Disconnected'}
                withDot
              />
            </div>
            <div className="toolbar">
              <span style={{ color: 'var(--text-secondary)' }}>Self-Hosted Flagsmith API</span>
              <StatusBadge
                value={flagsmithStatus?.reachable ? 'CONNECTED' : 'DEGRADED'}
                label={flagsmithStatus?.reachable ? 'Reachable' : flagsmithStatus?.status || 'Offline'}
                withDot
              />
            </div>
            <div className="toolbar">
              <span style={{ color: 'var(--text-secondary)' }}>Management API Key Status</span>
              <StatusBadge
                value={flagsmithStatus?.configured ? 'OK' : 'ERROR'}
                label={
                  flagsmithStatus?.configured
                    ? 'Configured on Server (.env only)'
                    : 'Not Configured'
                }
              />
            </div>
            <div className="toolbar">
              <span style={{ color: 'var(--text-secondary)' }}>Active Session Operator</span>
              <span>
                <span className="mono">{user?.email}</span> <StatusBadge value={user?.role} />
              </span>
            </div>
          </div>

          <div className="banner banner-info" style={{ fontSize: '12.5px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <Icon name="lock" size={15} />
              <span>
                Flagsmith Management API keys and JWT signing secrets are stored strictly in backend environment
                variables and are never serialized to the browser or stored in LocalStorage.
              </span>
            </div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h2 className="section-title">Self-Hosted Flagsmith Integration Guide</h2>
          <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            Run open-source Flagsmith locally with Docker Compose, generate an Organisation API Key under{' '}
            <strong>Organisation Settings → API Access</strong>, and configure <span className="mono">FLAGSMITH_API_KEY</span> in backend <span className="mono">.env</span>.
          </p>
          <pre className="code-block">
{`docker compose --env-file .env -f docker/flagsmith.docker-compose.yml up -d
docker compose --env-file .env -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith bootstrap
# Flagsmith UI & API: http://127.0.0.1:8000`}
          </pre>
        </div>
      </div>

      {!isAdmin ? (
        <div className="banner banner-warning">
          <span>
            Environment protection policies and RBAC user management require the <strong>Admin</strong> role.
          </span>
        </div>
      ) : (
        <>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="section-title">Environment Stages &amp; Protection Rules</h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                  Protected environments require typing the exact environment name before applying promotions or rollbacks.
                </p>
              </div>
              <button type="button" className="btn btn-sm" onClick={loadAdminData} disabled={loadingAdmin}>
                Reload
              </button>
            </div>

            {envSettings.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No environments synced yet. Refresh the workspace to discover Flagsmith environments.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Environment</th>
                      <th>Project</th>
                      <th>Stage</th>
                      <th>Protected Lock</th>
                      <th>Last Synced</th>
                    </tr>
                  </thead>
                  <tbody>
                    {envSettings.map((setting) => (
                      <tr key={setting.flagsmithEnvId}>
                        <td style={{ fontWeight: 600 }}>
                          {setting.flagsmithEnvName}{' '}
                          <span className="mono" style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                            #{setting.flagsmithEnvId}
                          </span>
                        </td>
                        <td>{setting.flagsmithProjectName}</td>
                        <td>
                          <select
                            className="select select-inline"
                            value={setting.stage}
                            onChange={(e) =>
                              handleUpdateEnvSetting(setting.flagsmithEnvId, {
                                stage: e.target.value
                              })
                            }
                          >
                            <option value="development">Development</option>
                            <option value="staging">Staging</option>
                            <option value="production">Production</option>
                            <option value="other">Other</option>
                          </select>
                        </td>
                        <td>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(setting.isProtected)}
                              onChange={(e) =>
                                handleUpdateEnvSetting(setting.flagsmithEnvId, {
                                  isProtected: e.target.checked
                                })
                              }
                            />
                            <span>{setting.isProtected ? 'Protected' : 'Standard'}</span>
                          </label>
                        </td>
                        <td className="mono" style={{ fontSize: '12px' }}>
                          {formatTimestamp(setting.lastSyncedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h2 className="section-title">RBAC User Management</h2>

            <form
              onSubmit={handleCreateUser}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '10px',
                alignItems: 'end',
                padding: '14px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)'
              }}
            >
              <div className="field-group">
                <label htmlFor="new-user-email" className="field-label">
                  Email
                </label>
                <input
                  id="new-user-email"
                  type="email"
                  className="input"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="engineer@flagguard.local"
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="new-user-name" className="field-label">
                  Display Name
                </label>
                <input
                  id="new-user-name"
                  type="text"
                  className="input"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="Release Engineer"
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="new-user-password" className="field-label">
                  Password (min 8 chars)
                </label>
                <input
                  id="new-user-password"
                  type="password"
                  className="input"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="new-user-role" className="field-label">
                  Role
                </label>
                <select
                  id="new-user-role"
                  className="select"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                >
                  <option value="viewer">Viewer</option>
                  <option value="promoter">Promoter</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button type="submit" className="btn btn-primary" disabled={creatingUser}>
                {creatingUser ? 'Creating...' : 'Add Operator'}
              </button>
            </form>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Operator</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last Login</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u._id}>
                      <td style={{ fontWeight: 500 }}>{u.displayName}</td>
                      <td className="mono">{u.email}</td>
                      <td>
                        <select
                          className="select select-inline"
                          value={u.role}
                          onChange={(e) => handleUpdateUser(u, { role: e.target.value })}
                        >
                          <option value="viewer">Viewer</option>
                          <option value="promoter">Promoter</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`btn btn-sm ${u.isActive ? '' : 'btn-danger'}`}
                          onClick={() => handleUpdateUser(u, { isActive: !u.isActive })}
                        >
                          {u.isActive ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                      <td className="mono" style={{ fontSize: '12px' }}>
                        {formatTimestamp(u.lastLoginAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
