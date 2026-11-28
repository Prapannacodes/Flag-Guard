import { useCallback, useEffect, useState } from 'react';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { applyPromotion, listPromotions, previewPromotion } from '../services/promotionApi.js';
import {
  formatConfigValue,
  formatMultivariateList,
  formatShortHash,
  formatStageLabel,
  formatTimestamp
} from '../utils/formatters.js';

function renderStateCell(stateObj) {
  if (!stateObj) {
    return <StatusBadge value="MISSING" label="Not Present" />;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <StatusBadge value={stateObj.enabled ? 'ON' : 'OFF'} withDot />
        <span className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          {formatConfigValue(stateObj.featureStateValue)}
        </span>
      </div>
      {stateObj.multivariateValues?.length > 0 && (
        <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          {formatMultivariateList(stateObj.multivariateValues)}
        </div>
      )}
    </div>
  );
}

export function PromotePage({ prefill, onClearPrefill, onNavigate }) {
  const { filteredEnvironments, refreshWorkspace } = useWorkspace();
  const { canPromote } = useAuth();

  const [sourceEnvId, setSourceEnvId] = useState(prefill?.sourceEnvId ? String(prefill.sourceEnvId) : '');
  const [targetEnvId, setTargetEnvId] = useState(prefill?.targetEnvId ? String(prefill.targetEnvId) : '');
  const [prefillFlags, setPrefillFlags] = useState(prefill?.flagNames || []);

  const [preview, setPreview] = useState(null);
  const [selectedValidFlags, setSelectedValidFlags] = useState([]);
  const [executionResult, setExecutionResult] = useState(null);
  const [pendingPromotions, setPendingPromotions] = useState([]);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [applyLoading, setApplyLoading] = useState(false);
  const [error, setError] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (prefill?.sourceEnvId && prefill?.targetEnvId) {
      setSourceEnvId(String(prefill.sourceEnvId));
      setTargetEnvId(String(prefill.targetEnvId));
      setPrefillFlags(prefill.flagNames || []);
      setPreview(null);
      setExecutionResult(null);
    }
  }, [prefill]);

  useEffect(() => {
    if (filteredEnvironments.length < 2) return;
    const ids = new Set(filteredEnvironments.map((e) => String(e.environmentId)));
    const dev = filteredEnvironments.find((e) => e.stage === 'development') || filteredEnvironments[0];
    const stagingOrProd =
      filteredEnvironments.find((e) => e.stage === 'staging') ||
      filteredEnvironments.find((e) => e.stage === 'production') ||
      filteredEnvironments[1];

    if (!sourceEnvId || !ids.has(sourceEnvId)) setSourceEnvId(String(dev.environmentId));
    if (!targetEnvId || !ids.has(targetEnvId)) {
      const target =
        String(stagingOrProd.environmentId) !== String(dev.environmentId)
          ? stagingOrProd
          : filteredEnvironments[1];
      setTargetEnvId(String(target.environmentId));
    }
  }, [filteredEnvironments, sourceEnvId, targetEnvId]);

  const loadPendingPromotions = useCallback(async () => {
    try {
      const res = await listPromotions({ status: 'previewed', limit: 10 });
      setPendingPromotions(res.items || []);
    } catch {
      // non-blocking secondary table
    }
  }, []);

  useEffect(() => {
    loadPendingPromotions();
  }, [loadPendingPromotions]);

  const handleGeneratePreview = async () => {
    if (!sourceEnvId || !targetEnvId) return;
    if (sourceEnvId === targetEnvId) {
      setError('Source and target environments must be different.');
      return;
    }

    setPreviewLoading(true);
    setError(null);
    setStatusMessage(null);
    setExecutionResult(null);

    try {
      const data = await previewPromotion({
        sourceEnvId,
        targetEnvId,
        flagNames: prefillFlags.length > 0 ? prefillFlags : undefined
      });
      setPreview(data);
      const validNames = (data.proposedChanges || [])
        .filter((c) => c.validationStatus === 'valid')
        .map((c) => c.featureName);
      setSelectedValidFlags(validNames);
      await loadPendingPromotions();
    } catch (err) {
      setPreview(null);
      setError(err);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleRejectPromotion = async (promo) => {
    setApplyLoading(true);
    setError(null);
    try {
      const res = await applyPromotion({
        promotionId: promo.promotionId || promo._id,
        approved: false,
        planHash: promo.planHash,
        targetStateHash: promo.targetStateHash,
        notes: 'Rejected in FlagGuard console'
      });
      setStatusMessage(`Promotion ${formatShortHash(res.promotionId)} was rejected and cancelled.`);
      if ((preview?.promotionId || '') === (promo.promotionId || promo._id)) {
        setPreview(null);
      }
      await loadPendingPromotions();
    } catch (err) {
      setError(err);
    } finally {
      setApplyLoading(false);
    }
  };

  const handleConfirmApply = async ({ typedValue, notes }) => {
    if (!preview) return;
    setApplyLoading(true);
    setError(null);
    setStatusMessage(null);

    try {
      const result = await applyPromotion({
        promotionId: preview.promotionId,
        approved: true,
        planHash: preview.planHash,
        targetStateHash: preview.targetStateHash,
        flagNames: selectedValidFlags,
        confirmTargetName: preview.requiresProtectedConfirmation ? typedValue : undefined,
        notes
      });
      setConfirmOpen(false);
      setExecutionResult(result);
      setPreview(null);
      await Promise.all([loadPendingPromotions(), refreshWorkspace()]);
    } catch (err) {
      setConfirmOpen(false);
      setError(err);
      await loadPendingPromotions();
    } finally {
      setApplyLoading(false);
    }
  };

  const toggleFlag = (name) => {
    setSelectedValidFlags((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Safe Promotion</h1>
          <p className="page-subtitle">
            Preview changes, capture an immutable pre-change MongoDB snapshot, and require explicit confirmation.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => onNavigate('rollback')}>
          <Icon name="rollback" size={14} />
          <span>View Snapshots &amp; Rollback</span>
        </button>
      </div>

      {!canPromote && (
        <div className="banner banner-warning">
          <span>
            Your account has the <strong>Viewer</strong> role. You can inspect pending previews, while promotion
            previews and approvals are restricted to <strong>Promoter</strong> and <strong>Admin</strong> roles.
          </span>
        </div>
      )}

      {error && <ErrorBanner title="Promotion Error" error={error} onDismiss={() => setError(null)} />}
      {statusMessage && <div className="banner banner-info">{statusMessage}</div>}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="toolbar">
          <div className="toolbar-group" style={{ flex: 1 }}>
            <div className="field-group" style={{ minWidth: '200px' }}>
              <label htmlFor="promote-source" className="field-label">
                Source Environment
              </label>
              <select
                id="promote-source"
                className="select"
                value={sourceEnvId}
                onChange={(e) => {
                  setSourceEnvId(e.target.value);
                  setPreview(null);
                }}
                disabled={!canPromote}
              >
                {filteredEnvironments.map((env) => (
                  <option key={env.environmentId} value={String(env.environmentId)}>
                    {env.name} ({env.projectName})
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group" style={{ minWidth: '200px' }}>
              <label htmlFor="promote-target" className="field-label">
                Target Environment
              </label>
              <select
                id="promote-target"
                className="select"
                value={targetEnvId}
                onChange={(e) => {
                  setTargetEnvId(e.target.value);
                  setPreview(null);
                }}
                disabled={!canPromote}
              >
                {filteredEnvironments.map((env) => (
                  <option key={env.environmentId} value={String(env.environmentId)}>
                    {env.name} {env.isProtected ? '(Protected)' : ''} {env.useV2Versioning ? '(v2 Blocked)' : ''} ({env.projectName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: '18px' }}
            disabled={!canPromote || previewLoading || filteredEnvironments.length < 2}
            onClick={handleGeneratePreview}
          >
            <Icon name="search" size={14} />
            <span>{previewLoading ? 'Generating Preview...' : 'Generate Promotion Preview'}</span>
          </button>
        </div>

        {prefillFlags.length > 0 && (
          <div className="toolbar" style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            <div className="toolbar-group">
              <span>Selected from Comparison:</span>
              {prefillFlags.map((name) => (
                <span key={name} className="badge badge-info mono">
                  {name}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setPrefillFlags([]);
                if (onClearPrefill) onClearPrefill();
              }}
            >
              Include All Drifted Flags
            </button>
          </div>
        )}
      </div>

      {preview && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Promotion Review: {preview.sourceEnvironment.name} → {preview.targetEnvironment.name}
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
                Promotion ID: <span className="mono">{preview.promotionId}</span> · Plan Hash:{' '}
                <span className="mono">{formatShortHash(preview.planHash)}</span> · Previewed:{' '}
                <span className="mono">{formatTimestamp(preview.previewedAt)}</span>
              </div>
            </div>

            <div className="toolbar-group">
              <StatusBadge value={preview.status} />
              {preview.requiresProtectedConfirmation && (
                <StatusBadge value="HIGH" label="Protected Target" />
              )}
            </div>
          </div>

          {(preview.targetEnvironment?.useV2Versioning || preview.v2BlockedReason) && (
            <div className="banner banner-error">
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <Icon name="alert" size={15} />
                <span>
                  {preview.v2BlockedReason ||
                    `Target environment '${preview.targetEnvironment?.name}' uses Flagsmith Feature Versioning v2. Direct v1 promotions are blocked.`}
                </span>
              </div>
            </div>
          )}

          <div className="banner banner-info">
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <Icon name="shield" size={15} />
              <span>
                Snapshot Guard Active: Target state hash{' '}
                <span className="mono">{formatShortHash(preview.targetStateHash)}</span> will be re-verified
                and saved as an immutable MongoDB snapshot before modifying Flagsmith.
              </span>
            </div>
          </div>

          {preview.proposedChanges.length === 0 ? (
            <EmptyState
              icon="check"
              title="No Differences to Promote"
              description="Source and target environments already match for the selected flags."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '36px' }}>Apply</th>
                    <th>Feature</th>
                    <th>Previous Value ({preview.targetEnvironment.name})</th>
                    <th>Proposed Value ({preview.sourceEnvironment.name})</th>
                    <th>Change Type</th>
                    <th>Risk</th>
                    <th>Validation</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.proposedChanges.map((change) => {
                    const isValid = change.validationStatus === 'valid';
                    return (
                      <tr key={change.featureName}>
                        <td>
                          {isValid ? (
                            <input
                              type="checkbox"
                              checked={selectedValidFlags.includes(change.featureName)}
                              onChange={() => toggleFlag(change.featureName)}
                              aria-label={`Include ${change.featureName} in approval`}
                            />
                          ) : null}
                        </td>
                        <td>
                          <div className="mono" style={{ fontWeight: 600 }}>
                            {change.featureName}
                          </div>
                          <div style={{ marginTop: '2px' }}>
                            <StatusBadge value={change.featureType} />
                          </div>
                        </td>
                        <td>{renderStateCell(change.beforeState)}</td>
                        <td>{renderStateCell(change.afterState)}</td>
                        <td className="mono" style={{ fontSize: '12px' }}>
                          {change.changeType}
                        </td>
                        <td>
                          <StatusBadge
                            value={change.riskClassification}
                            label={change.riskClassification.toUpperCase()}
                          />
                        </td>
                        <td>
                          <StatusBadge
                            value={change.validationStatus}
                            label={change.validationStatus.toUpperCase()}
                          />
                          {change.blockReason && (
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px', maxWidth: '240px' }}>
                              {change.blockReason}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="toolbar" style={{ paddingTop: '4px' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              Selected for execution: <strong className="mono">{selectedValidFlags.length}</strong> of{' '}
              <strong className="mono">{preview.summary.validCount}</strong> valid change(s)
            </span>
            <div className="toolbar-group">
              <button
                type="button"
                className="btn btn-danger"
                disabled={applyLoading}
                onClick={() => handleRejectPromotion(preview)}
              >
                Reject Preview
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={applyLoading || selectedValidFlags.length === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Icon name="check" size={14} />
                <span>Approve &amp; Apply ({selectedValidFlags.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {executionResult && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Promotion Outcome — {executionResult.sourceEnvironment.name} →{' '}
                {executionResult.targetEnvironment.name}
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Snapshot Saved: <span className="mono">{executionResult.snapshotId}</span> · Completed:{' '}
                <span className="mono">{formatTimestamp(executionResult.completedAt)}</span>
              </div>
            </div>
            <div className="toolbar-group">
              <StatusBadge value={executionResult.status} withDot />
              <StatusBadge
                value={executionResult.verification?.verified ? 'VERIFIED' : 'FAILED'}
                label={executionResult.verification?.verified ? 'Target Verified' : 'Verify Failed'}
              />
            </div>
          </div>

          {executionResult.compensation?.attempted && (
            <div
              className={`banner ${executionResult.compensation.allCompensated ? 'banner-warning' : 'banner-error'
                }`}
            >
              <div>
                <strong>Partial Failure Compensation:</strong>{' '}
                {executionResult.compensation.allCompensated
                  ? `Automatically restored ${executionResult.compensation.restoredFeatures.join(', ')} from snapshot ${executionResult.snapshotId}.`
                  : `Manual recovery required using snapshot ${executionResult.snapshotId}.`}
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Action</th>
                  <th>Status</th>
                  <th>Before</th>
                  <th>After</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {executionResult.executionResults.map((item) => (
                  <tr key={item.featureName}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {item.featureName}
                    </td>
                    <td className="mono">{item.action}</td>
                    <td>
                      <StatusBadge value={item.status} withDot />
                    </td>
                    <td>{renderStateCell(item.beforeState)}</td>
                    <td>{renderStateCell(item.afterState)}</td>
                    <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {item.errorMessage || 'Applied and verified'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="section-title">Pending Promotion Previews</h2>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Unapplied previews persisted in MongoDB awaiting approval or rejection.
            </p>
          </div>
        </div>

        {pendingPromotions.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>No pending promotions.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Promotion ID</th>
                  <th>Route</th>
                  <th>Proposed Flags</th>
                  <th>Requested By</th>
                  <th>Previewed</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pendingPromotions.map((promo) => (
                  <tr key={promo._id}>
                    <td className="mono" style={{ fontSize: '12px' }}>
                      {formatShortHash(promo._id)}
                    </td>
                    <td>
                      {promo.sourceEnvironment?.name} → {promo.targetEnvironment?.name}{' '}
                      <StatusBadge
                        value={promo.targetEnvironment?.stage}
                        label={formatStageLabel(promo.targetEnvironment?.stage)}
                      />
                    </td>
                    <td className="mono">{promo.proposedChanges?.length || 0}</td>
                    <td>{promo.requestedBy?.email || '—'}</td>
                    <td className="mono" style={{ fontSize: '12px' }}>
                      {formatTimestamp(promo.previewedAt || promo.createdAt)}
                    </td>
                    <td>
                      {canPromote ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={applyLoading}
                          onClick={() => handleRejectPromotion(promo)}
                        >
                          Cancel Preview
                        </button>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={confirmOpen}
        title="Confirm Feature Flag Promotion"
        description={`You are about to update ${selectedValidFlags.length} feature flag(s) in ${preview?.targetEnvironment?.name} from ${preview?.sourceEnvironment?.name}.`}
        warningText={
          preview?.requiresProtectedConfirmation
            ? `${preview.targetEnvironment.name} is a protected environment. FlagGuard will verify live state, persist a snapshot, apply the changes, and re-verify Flagsmith.`
            : undefined
        }
        requireTypedValue={
          preview?.requiresProtectedConfirmation ? preview.targetEnvironment.name : ''
        }
        showNotes
        confirmLabel={`Apply to ${preview?.targetEnvironment?.name || 'Target'}`}
        loading={applyLoading}
        onConfirm={handleConfirmApply}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
