import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { getEnvironmentFlags } from '../services/environmentApi.js';
import { formatConfigValue, formatMultivariateList, formatStageLabel, formatTimestamp } from '../utils/formatters.js';

export function EnvironmentsPage({ initialEnvId, onOpenCompare }) {
  const { filteredEnvironments, loading, error, refreshWorkspace } = useWorkspace();
  const [selectedEnvId, setSelectedEnvId] = useState(initialEnvId || null);
  const [flagData, setFlagData] = useState(null);
  const [flagsLoading, setFlagsLoading] = useState(false);
  const [flagsError, setFlagsError] = useState(null);

  const inspectEnvironment = useCallback(async (envId) => {
    setSelectedEnvId(envId);
    setFlagsLoading(true);
    setFlagsError(null);
    try {
      const data = await getEnvironmentFlags(envId);
      setFlagData(data);
    } catch (err) {
      setFlagData(null);
      setFlagsError(err);
    } finally {
      setFlagsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialEnvId) {
      inspectEnvironment(initialEnvId);
    }
  }, [initialEnvId, inspectEnvironment]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Environments</h1>
          <p className="page-subtitle">
            Inspect Flagsmith environments, flag counts, sync health, and live feature configurations.
          </p>
        </div>
        <button type="button" className="btn" onClick={refreshWorkspace} disabled={loading}>
          <Icon name="refresh" size={14} className={loading ? 'spin' : ''} />
          <span>{loading ? 'Syncing...' : 'Sync Environments'}</span>
        </button>
      </div>

      {error && <ErrorBanner title="Flagsmith Discovery Error" error={error} />}

      {filteredEnvironments.length === 0 && !loading ? (
        <EmptyState
          icon="layers"
          title="No Environments Discovered"
          description="No Flagsmith environments matched your current project selection or Flagsmith is unreachable."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Environment</th>
                <th>Project</th>
                <th>Stage</th>
                <th>Sync Status</th>
                <th>Total Flags</th>
                <th>Enabled</th>
                <th>Disabled</th>
                <th>Protection</th>
                <th>Last Sync</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEnvironments.map((env) => {
                const disabledCount =
                  typeof env.flagCount === 'number' && typeof env.enabledCount === 'number'
                    ? Math.max(0, env.flagCount - env.enabledCount)
                    : '—';
                const isSelected = String(selectedEnvId) === String(env.environmentId);

                return (
                  <tr
                    key={env.environmentId}
                    style={isSelected ? { background: 'rgba(56, 189, 248, 0.06)' } : undefined}
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{env.name}</div>
                      <div className="mono" style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        ID #{env.environmentId} · {env.useV2Versioning ? 'v2 Versioning' : 'v1 Standard'}
                      </div>
                    </td>
                    <td>{env.projectName}</td>
                    <td>
                      <StatusBadge value={env.stage} label={formatStageLabel(env.stage)} />
                    </td>
                    <td>
                      <StatusBadge
                        value={env.syncStatus === 'ok' ? 'OK' : 'ERROR'}
                        label={env.syncStatus === 'ok' ? 'Connected' : 'Error'}
                        withDot
                      />
                    </td>
                    <td className="mono">{env.flagCount ?? '—'}</td>
                    <td className="mono" style={{ color: 'var(--success)' }}>
                      {env.enabledCount ?? '—'}
                    </td>
                    <td className="mono">{disabledCount}</td>
                    <td>
                      {env.isProtected ? (
                        <StatusBadge value="HIGH" label="Protected" />
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Standard</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {formatTimestamp(env.lastSyncedAt)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${isSelected ? 'btn-primary' : ''}`}
                        onClick={() => inspectEnvironment(env.environmentId)}
                      >
                        <Icon name="eye" size={13} />
                        <span>View Details</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedEnvId && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Environment Flags {flagData?.environment ? `— ${flagData.environment.name}` : `#${selectedEnvId}`}
              </h2>
              {flagData?.environment && (
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                  Project: {flagData.environment.projectName} · Total Flags: {flagData.totalFlags} · Enabled:{' '}
                  {flagData.enabledCount} · Fetched:{' '}
                  <span className="mono">{formatTimestamp(flagData.environment.lastSyncedAt)}</span>
                </p>
              )}
            </div>
            <div className="toolbar-group">
              {filteredEnvironments.length >= 2 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const other = filteredEnvironments.find(
                      (e) => String(e.environmentId) !== String(selectedEnvId)
                    );
                    if (other) onOpenCompare(selectedEnvId, other.environmentId);
                  }}
                >
                  <Icon name="compare" size={13} />
                  <span>Compare Against Another Env</span>
                </button>
              )}
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedEnvId(null)}>
                Close
              </button>
            </div>
          </div>

          {flagsError && <ErrorBanner title="Failed to Load Environment Flags" error={flagsError} />}

          {flagsLoading ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Fetching live Flagsmith feature states...</p>
          ) : flagData?.flags?.length === 0 ? (
            <EmptyState
              icon="shield"
              title="No Feature Flags in Environment"
              description="This Flagsmith project does not contain any feature flags yet."
            />
          ) : (
            flagData && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Feature Name</th>
                      <th>Type</th>
                      <th>State</th>
                      <th>Remote Config Value</th>
                      <th>Multivariate Splits</th>
                      <th>Segment Overrides</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flagData.flags.map((flag) => (
                      <tr key={flag.featureId}>
                        <td>
                          <div className="mono" style={{ fontWeight: 600 }}>
                            {flag.featureName}
                          </div>
                          {flag.description && (
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {flag.description}
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusBadge value={flag.featureType} />
                        </td>
                        <td>
                          {flag.presentInEnvironment ? (
                            <StatusBadge value={flag.enabled ? 'ON' : 'OFF'} withDot />
                          ) : (
                            <StatusBadge value="MISSING" label="Missing State" />
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: '12.5px' }}>
                          {formatConfigValue(flag.featureStateValue)}
                        </td>
                        <td className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {formatMultivariateList(flag.multivariateValues)}
                        </td>
                        <td className="mono">{flag.segmentOverrideCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      )}
    </>
  );
}
