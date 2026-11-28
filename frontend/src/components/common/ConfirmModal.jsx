import { useEffect, useState } from 'react';
import { Icon } from './Icon.jsx';

export function ConfirmModal({
  isOpen,
  title,
  description,
  warningText,
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  requireTypedValue = '',
  showNotes = false,
  notesLabel = 'Operation Notes (Optional)',
  loading = false,
  children,
  onConfirm,
  onCancel
}) {
  const [typedValue, setTypedValue] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTypedValue('');
      setNotes('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, loading, onCancel]);

  if (!isOpen) return null;

  const typedMatch = !requireTypedValue || typedValue.trim() === requireTypedValue;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h3 id="confirm-modal-title" style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
            {title}
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close modal"
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="modal-body">
          {description && (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13px' }}>
              {description}
            </p>
          )}

          {warningText && (
            <div className="banner banner-warning">
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <Icon name="alert" size={16} />
                <span>{warningText}</span>
              </div>
            </div>
          )}

          {children}

          {requireTypedValue && (
            <div className="field-group">
              <label htmlFor="confirm-typed-input" className="field-label">
                Type <span className="mono" style={{ color: 'var(--text-primary)' }}>{requireTypedValue}</span> to confirm
              </label>
              <input
                id="confirm-typed-input"
                type="text"
                className="input mono"
                value={typedValue}
                onChange={(e) => setTypedValue(e.target.value)}
                placeholder={requireTypedValue}
                autoFocus
              />
            </div>
          )}

          {showNotes && (
            <div className="field-group">
              <label htmlFor="confirm-notes-input" className="field-label">
                {notesLabel}
              </label>
              <textarea
                id="confirm-notes-input"
                className="textarea"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for promotion or rollback..."
              />
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${confirmVariant === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            disabled={loading || !typedMatch}
            onClick={() => onConfirm({ typedValue: typedValue.trim(), notes: notes.trim() })}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
