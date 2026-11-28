import { Icon } from './Icon.jsx';

export function EmptyState({ icon = 'layers', title, description, action }) {
  return (
    <div className="empty-state">
      <div
        style={{
          width: '40px',
          height: '40px',
          borderRadius: '8px',
          background: 'var(--bg-surface-elevated)',
          border: '1px solid var(--border-strong)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)'
        }}
      >
        <Icon name={icon} size={18} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div style={{ marginTop: '6px' }}>{action}</div>}
    </div>
  );
}
