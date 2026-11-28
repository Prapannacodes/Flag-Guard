import { useState } from 'react';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { Logo } from '../components/common/Logo.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';

export function LoginPage() {
  const { login, authMessage } = useAuth();
  const { health } = useWorkspace();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter both email and password.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const dbConnected = health?.dependencies?.database?.connected;
  const flagsmithReachable = health?.dependencies?.flagsmith?.reachable;

  return (
    <div className="login-shell">
      <div className="login-card">
        <Logo showTagline />

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
          <h1 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>Operator Sign In</h1>
          <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            Authenticate with your FlagGuard RBAC account (Admin, Promoter, or Viewer).
          </p>
        </div>

        {authMessage && <ErrorBanner title="Session Notice" error={authMessage} />}
        {error && <ErrorBanner title="Sign In Failed" error={error} onDismiss={() => setError(null)} />}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="field-group">
            <label htmlFor="login-email" className="field-label">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="promoter@flagguard.local"
              autoComplete="username"
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="login-password" className="field-label">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: '4px' }}>
            <Icon name="lock" size={15} />
            <span>{submitting ? 'Signing In...' : 'Sign In Securely'}</span>
          </button>
        </form>

        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '12px',
            color: 'var(--text-muted)'
          }}
        >
          <span>Backend Session (HttpOnly Cookie)</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <StatusBadge
              value={dbConnected ? 'OK' : 'DEGRADED'}
              label={dbConnected ? 'MongoDB OK' : 'MongoDB Check'}
            />
            <StatusBadge
              value={flagsmithReachable ? 'CONNECTED' : 'DEGRADED'}
              label={flagsmithReachable ? 'Flagsmith Live' : 'Flagsmith Offline'}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
