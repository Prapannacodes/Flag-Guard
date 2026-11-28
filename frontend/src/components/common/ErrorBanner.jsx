import { Icon } from './Icon.jsx';

export function ErrorBanner({ error, title = 'Request Error', onDismiss }) {
  if (!error) return null;

  const message = typeof error === 'string' ? error : error.message || 'An unexpected error occurred.';
  const code = typeof error === 'object' && error.code ? error.code : null;

  return (
    <div className="banner banner-error" role="alert">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
        <Icon name="alert" size={16} />
        <div>
          <div style={{ fontWeight: 600 }}>
            {title}
            {code && (
              <span className="mono" style={{ marginLeft: '8px', fontSize: '11px', opacity: 0.85 }}>
                [{code}]
              </span>
            )}
          </div>
          <div style={{ marginTop: '2px', opacity: 0.92 }}>{message}</div>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onDismiss}
          aria-label="Dismiss error"
        >
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}
