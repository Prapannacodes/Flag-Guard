const TONE_MAP = {
  MATCH: 'badge-success',
  ON: 'badge-success',
  CONNECTED: 'badge-success',
  OK: 'badge-success',
  SUCCEEDED: 'badge-success',
  VERIFIED: 'badge-success',
  VALID: 'badge-success',
  LOW: 'badge-info',

  MISMATCH: 'badge-danger',
  FAILED: 'badge-danger',
  HIGH: 'badge-danger',
  BLOCKED: 'badge-danger',
  ERROR: 'badge-danger',
  PRODUCTION: 'badge-danger',

  PARTIALLY_FAILED: 'badge-warning',
  MEDIUM: 'badge-warning',
  DEGRADED: 'badge-warning',
  STAGING: 'badge-warning',
  PREVIEWED: 'badge-warning',
  CANCELLED: 'badge-warning',

  MISSING: 'badge-missing',
  MISSING_IN_ENVIRONMENT: 'badge-missing',
  MULTIVARIATE: 'badge-info',
  DEVELOPMENT: 'badge-info',
  ADMIN: 'badge-info',
  PROMOTER: 'badge-success',
  VIEWER: ''
};

export function StatusBadge({ value, label, withDot = false }) {
  const key = String(value || '').toUpperCase();
  const toneClass = TONE_MAP[key] || '';
  const display = label || String(value || 'Unknown');

  return (
    <span className={`badge ${toneClass}`}>
      {withDot && <span className="dot" />}
      {display}
    </span>
  );
}
