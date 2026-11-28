import { useCallback, useEffect, useState } from 'react';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { executeRollback, getSnapshot, listSnapshots, previewRollback } from '../services/rollbackApi.js';
import {
  formatConfigValue,
  formatMultivariateList,
  formatShortHash,
  formatStageLabel,
  formatTimestamp
} from '../utils/formatters.js';

function formatStateSummary(stateObj) {
  if (!stateObj) return '—';
  const base = `${stateObj.enabled ? 'ON' : 'OFF'} · ${formatConfigValue(stateObj.featureStateValue)}`;
  if (stateObj.multivariateValues?.length > 0) {
    return `${base} (${formatMultivariateList(stateObj.multivariateValues)})`;
  }
  return base;
}

export function RollbackPage() {
  const { environments, refreshWorkspace } = useWorkspace();
  const { canPromote } = useAuth();

  const [snapshots, setSnapshots] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [envFilter, setEnvFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [inspectedSnapshot, setInspectedSnapshot] = useState(null);
  const [rollbackPreview, setRollbackPreview] = useState(null);
  const [ackConflicts, setAckConflicts] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [rollbackResult, setRollbackResult] = useState(null);

  const loadSnapshots = useCallback(async (page = 1) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listSnapshots({
        page,
        limit: 15,
        environmentId: envFilter || undefined
      });
      setSnapshots(res.items || []);
      setPagination(res.meta || { page: 1, totalPages: 1, total: res.items?.length || 0 });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [envFilter]);

  useEffect(() => {
    loadSnapshots(1);
  }, [loadSnapshots]);

  const handleInspect = async (snapshotId) => {
    setError(null);
    setRollbackPreview(null);
    setRollbackResult(null);
    try {
      const snap = await getSnapshot(snapshotId);
      setInspectedSnapshot(snap);
    } catch (err) {
      setError(err);
    }
  };

  const handlePreviewRollback = async (snapshotId) => {
    setActionLoading(true);
    setError(null);
    setInspectedSnapshot(null);
    setRollbackResult(null);
    setAckConflicts(false);

    try {
      const data = await previewRollback(snapshotId);
      setRollbackPreview(data);
    } catch (err) {
      setError(err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleExecuteRollback = async ({ typedValue, notes }) => {
    if (!rollbackPreview) return;
    setActionLoading(true);
    setError(null);

    try {
      const res = await executeRollback(rollbackPreview.snapshotId, {
        expectedTargetStateHash: rollbackPreview.currentTargetStateHash,
        confirmTargetName: rollbackPreview.requiresProtectedConfirmation ? typedValue : undefined,
        acknowledgeConflicts: ackConflicts,
        notes
      });
      setConfirmOpen(false);
      setRollbackResult(res);
      setRollbackPreview(null);
      await Promise.all([loadSnapshots(pagination.page), refreshWorkspace()]);
    } catch (err) {
      setConfirmOpen(false);
      setError(err);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Rollback History &amp; Snapshots</h1>
          <p className="page-subtitle">
            Restore Flagsmith environments safely using immutable pre-change snapshots with conflict detection.
          </p>
        </div>

        <div className="toolbar-group">
          <select
            className="select select-inline"
            value={envFilter}
            onChange={(e) => setEnvFilter(e.target.value)}
            aria-label="Filter snapshots by environment"
          >
            <option value="">All Target Environments</option>
            {environments.map((env) => (
              <option key={env.environmentId} value={String(env.environmentId)}>
                {env.name} ({env.projectName})
              </option>
            ))}
          </select>
          <button type="button" className="btn" onClick={() => loadSnapshots(pagination.page)} disabled={loading}>
            <Icon name="refresh" size={14} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && <ErrorBanner title="Rollback Error" error={error} onDismiss={() => setError(null)} />}

      {rollbackResult && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Rollback Result — {rollbackResult.targetEnvironment?.name}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Source Snapshot: <span className="mono">{rollbackResult.snapshotId}</span> (preserved) ·
                Safety Pre-Rollback Snapshot:{' '}
                <span className="mono">{rollbackResult.preRollbackSnapshotId || '—'}</span>
              </p>
            </div>
            <div className="toolbar-group">
              <StatusBadge value={rollbackResult.status} withDot />
              <StatusBadge
                value={rollbackResult.verified ? 'VERIFIED' : 'FAILED'}
                label={rollbackResult.verified ? 'Restored & Verified' : 'Verification Failed'}
              />
            </div>
          </div>

          {rollbackResult.alreadyRestored ? (
            <div className="banner banner-info">
              Target environment already matched this snapshot; no Flagsmith updates were needed.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th>Status</th>
                    <th>Previous Value</th>
                    <th>Restored Value</th>
                  </tr>
                </thead>
                <tbody>
                  {(rollbackResult.results || []).map((item) => (
                    <tr key={item.featureName}>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {item.featureName}
                      </td>
                      <td>
                        <StatusBadge value={item.status} withDot />
                      </td>
                      <td className="mono" style={{ fontSize: '12px' }}>
                        {formatStateSummary(item.previousValue)}
                      </td>
                      <td className="mono" style={{ fontSize: '12px' }}>
                        {formatStateSummary(item.restoredValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {rollbackPreview && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Rollback Preview — {rollbackPreview.targetEnvironment.name}
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Snapshot: <span className="mono">{rollbackPreview.snapshotId}</span> · Captured:{' '}
                <span className="mono">{formatTimestamp(rollbackPreview.snapshotTimestamp)}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setRollbackPreview(null)}
            >
              Close Preview
            </button>
          </div>

          {(rollbackPreview.useV2Versioning || rollbackPreview.v2BlockedReason) && (
            <div className="banner banner-error">
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <Icon name="alert" size={16} />
                <span>
                  {rollbackPreview.v2BlockedReason ||
                    `Target environment '${rollbackPreview.targetEnvironment?.name}' uses Flagsmith Feature Versioning v2. Direct v1 rollbacks are blocked.`}
                </span>
              </div>
            </div>
          )}

          {rollbackPreview.conflicts?.length > 0 && (
            <div className="banner banner-warning" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 600 }}>
                <Icon name="alert" size={16} />
                <span>
                  Post-Snapshot Conflict Detected ({rollbackPreview.conflicts.length} feature(s))
                </span>
              </div>
              <p style={{ margin: '4px 0', fontSize: '12.5px' }}>
                One or more features changed externally after this snapshot was captured. Review the diff below
                and acknowledge conflicts before restoring.
              </p>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginTop: '4px' }}>
                <input
                  type="checkbox"
                  checked={ackConflicts}
                  onChange={(e) => setAckConflicts(e.target.checked)}
                />
                <span>I have reviewed these conflicts and confirm overwriting post-snapshot modifications.</span>
              </label>
            </div>
          )}

          {rollbackPreview.untrackedNewFeatures?.length > 0 && (
            <div className="banner banner-info">
              <span>
                Note: Features created after this snapshot (
                <span className="mono">{rollbackPreview.untrackedNewFeatures.join(', ')}</span>) will remain
                untouched.
              </span>
            </div>
          )}

          {rollbackPreview.changesRequired.length === 0 ? (
            <EmptyState
              icon="check"
              title="Environment Matches Snapshot"
              description="Live Flagsmith values already match the saved snapshot."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th>Current Live State</th>
                    <th>Snapshot Restore State</th>
                    <th>Conflict Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rollbackPreview.changesRequired.map((change) => (
                    <tr key={change.featureName}>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {change.featureName}
                      </td>
                      <td className="mono" style={{ fontSize: '12px' }}>
                        {formatStateSummary(change.currentValue)}
                      </td>
                      <td className="mono" style={{ fontSize: '12px' }}>
                        {formatStateSummary(change.restoreValue)}
                      </td>
                      <td>
                        {change.isConflict ? (
                          <div>
                            <StatusBadge value="HIGH" label="CONFLICT" />
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '3px' }}>
                              {change.conflictReason}
                            </div>
                          </div>
                        ) : (
                          <StatusBadge value="VALID" label="Clean Restore" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rollbackPreview.changesRequired.length > 0 && (
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-danger"
                disabled={
                  !canPromote ||
                  actionLoading ||
                  !rollbackPreview.canApply ||
                  (rollbackPreview.requiresConflictAcknowledgement && !ackConflicts)
                }
                onClick={() => setConfirmOpen(true)}
              >
                <Icon name="rollback" size={14} />
                <span>Confirm &amp; Restore Snapshot</span>
              </button>
            </div>
          )}
        </div>
      )}

      {inspectedSnapshot && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Snapshot Contents — {inspectedSnapshot.targetEnvironment?.name}
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                ID: <span className="mono">{inspectedSnapshot._id}</span> · State Hash:{' '}
                <span className="mono">{formatShortHash(inspectedSnapshot.stateHash)}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setInspectedSnapshot(null)}
            >
              Close
            </button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Type</th>
                  <th>Captured State</th>
                </tr>
              </thead>
              <tbody>
                {(inspectedSnapshot.capturedFeatures || []).map((f) => (
                  <tr key={f.featureName}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {f.featureName}
                    </td>
                    <td>
                      <StatusBadge value={f.featureType} />
                    </td>
                    <td className="mono" style={{ fontSize: '12px' }}>
                      {formatStateSummary(f)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {snapshots.length === 0 && !loading ? (
        <EmptyState
          icon="rollback"
          title="No Saved Snapshots Yet"
          description="FlagGuard automatically creates an immutable pre-change snapshot whenever a promotion or rollback executes."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Environment</th>
                <th>Reason</th>
                <th>Flags Captured</th>
                <th>Related Promotion</th>
                <th>State Hash</th>
                <th>Captured At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((snap) => (
                <tr key={snap._id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{snap.targetEnvironment?.name}</div>
                    <div style={{ marginTop: '2px' }}>
                      <StatusBadge
                        value={snap.targetEnvironment?.stage}
                        label={formatStageLabel(snap.targetEnvironment?.stage)}
                      />
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: '12px' }}>
                    {snap.operationType}
                  </td>
                  <td className="mono">{snap.flagCount}</td>
                  <td className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {snap.operationRef ? formatShortHash(String(snap.operationRef)) : '—'}
                  </td>
                  <td className="mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {formatShortHash(snap.stateHash)}
                  </td>
                  <td className="mono" style={{ fontSize: '12px' }}>
                    {formatTimestamp(snap.snapshotTimestamp)}
                  </td>
                  <td>
                    <div className="toolbar-group">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleInspect(snap._id)}
                      >
                        View Changes
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={!canPromote || actionLoading}
                        onClick={() => handlePreviewRollback(snap._id)}
                      >
                        <Icon name="rollback" size={13} />
                        <span>Restore</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="toolbar">
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} snapshots)
          </span>
          <div className="toolbar-group">
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page <= 1}
              onClick={() => loadSnapshots(pagination.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => loadSnapshots(pagination.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmOpen}
        title="Confirm Snapshot Rollback"
        description={`Restore ${rollbackPreview?.changesRequired?.length || 0} feature flag(s) in ${rollbackPreview?.targetEnvironment?.name} back to snapshot ${formatShortHash(rollbackPreview?.snapshotId)}.`}
        warningText="FlagGuard will save a pre-rollback safety snapshot, apply restorations, and re-fetch Flagsmith to verify restored values. The original snapshot will remain preserved."
        requireTypedValue={
          rollbackPreview?.requiresProtectedConfirmation
            ? rollbackPreview.targetEnvironment.name
            : ''
        }
        showNotes
        confirmVariant="danger"
        confirmLabel="Execute Rollback"
        loading={actionLoading}
        onConfirm={handleExecuteRollback}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
