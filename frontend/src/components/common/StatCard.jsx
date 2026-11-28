import { Icon } from './Icon.jsx';

export function StatCard({ label, value, hint, icon, toneColor }) {
  return (
    <div className="stat-card">
      <div className="stat-label">
        <span>{label}</span>
        {icon && (
          <span style={{ color: toneColor || 'var(--text-muted)' }}>
            <Icon name={icon} size={15} />
          </span>
        )}
      </div>
      <div className="stat-value" style={toneColor ? { color: toneColor } : undefined}>
        {value}
      </div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}
