import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { compareEnvironments } from '../services/driftApi.js';
import {
  formatConfigValue,
  formatMultivariateList,
  formatTimestamp
} from '../utils/formatters.js';

export function ComparePage({ initialPair, onPromoteSelected }) {
  const { filteredEnvironments } = useWorkspace();
  const { canPromote } = useAuth();

  const [mode, setMode] = useState('two_way');
  const [sourceId, setSourceId] = useState(initialPair?.sourceId ? String(initialPair.sourceId) : '');
  const [stagingId, setStagingId] = useState('');
  const [targetId, setTargetId] = useState(initialPair?.targetId ? String(initialPair.targetId) : '');

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [diffFilter, setDiffFilter] = useState('ALL');
  const [expandedFeature, setExpandedFeature] = useState(null);
  const [selectedForPromote, setSelectedForPromote] = useState([]);

  // Initialize sensible defaults when environments load
  useEffect(() => {
    if (filteredEnvironments.length < 2) return;

    const ids = new Set(filteredEnvironments.map((e) => String(e.environmentId)));
    const dev = filteredEnvironments.find((e) => e.stage === 'development') || filteredEnvironments[0];
    const staging = filteredEnvironments.find((e) => e.stage === 'staging');
    const prod =
      filteredEnvironments.find((e) => e.stage === 'production') ||
      filteredEnvironments[filteredEnvironments.length - 1];

    if (!sourceId || !ids.has(sourceId)) {
      setSourceId(String(dev.environmentId));
    }
    if (!targetId || !ids.has(targetId)) {
      const fallbackTarget =
        String(prod.environmentId) !== String(dev.environmentId)
          ? prod
          : filteredEnvironments[1];
      setTargetId(String(fallbackTarget.environmentId));
    }
    if (staging && (!stagingId || !ids.has(stagingId))) {
      setStagingId(String(staging.environmentId));
    }
  }, [filteredEnvironments, sourceId, stagingId, targetId]);

  useEffect(() => {
    if (initialPair?.sourceId && initialPair?.targetId) {
      setMode('two_way');
      setSourceId(String(initialPair.sourceId));
      setTargetId(String(initialPair.targetId));
    }
  }, [initialPair]);

  const runComparison = useCallback(async () => {
    if (!sourceId || !targetId) return;
    if (sourceId === targetId) {
      setError('Source and target environments must be distinct.');
      return;
    }
    if (mode === 'three_way') {
      if (!stagingId || new Set([sourceId, stagingId, targetId]).size < 3) {
        setError('Three-way comparison requires 3 distinct environments.');
        return;
      }
    }

    setLoading(true);
    setError(null);
    setSelectedForPromote([]);
    try {
      const data = await compareEnvironments({
        sourceId,
        stagingId: mode === 'three_way' ? stagingId : undefined,
        targetId
      });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [mode, sourceId, stagingId, targetId]);

  useEffect(() => {
    if (sourceId && targetId && sourceId !== targetId) {
      if (mode === 'two_way' || (stagingId && new Set([sourceId, stagingId, targetId]).size === 3)) {
        runComparison();
      }
    }
  }, [mode, sourceId, stagingId, targetId, runComparison]);

  const handleSwap = () => {
    setSourceId(targetId);
    setTargetId(sourceId);
  };

  const filteredFeatures = useMemo(() => {
    if (!result?.features) return [];
    const q = searchQuery.trim().toLowerCase();

    return result.features.filter((feature) => {
      if (q && !feature.featureName.toLowerCase().includes(q)) return false;

      if (statusFilter === 'DRIFTED' && !feature.isDrifted) return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'DRIFTED' && feature.status !== statusFilter) {
        return false;
      }

      if (
        diffFilter !== 'ALL' &&
        !feature.differences.some((d) => d.code === diffFilter)
      ) {
        return false;
      }

      return true;
    });
  }, [result, searchQuery, statusFilter, diffFilter]);

  const toggleSelectFlag = (featureName) => {
    setSelectedForPromote((prev) =>
      prev.includes(featureName)
        ? prev.filter((name) => name !== featureName)
        : [...prev, featureName]
    );
  };

  const promotableVisible = filteredFeatures
    .filter((f) => f.isDrifted)
    .map((f) => f.featureName);

  const toggleSelectAllDrifted = () => {
    if (selectedForPromote.length === promotableVisible.length && promotableVisible.length > 0) {
      setSelectedForPromote([]);
    } else {
      setSelectedForPromote(promotableVisible);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Configuration Comparison</h1>
          <p className="page-subtitle">
            Deterministic live diffing across Flagsmith environments by stable feature name.
          </p>
        </div>

        <div className="pill-tabs" role="tablist" aria-label="Comparison Mode">
          <button
            type="button"
            className={`pill-tab ${mode === 'two_way' ? 'active' : ''}`}
            onClick={() => setMode('two_way')}
          >
            2-Environment Diff
          </button>
          <button
            type="button"
            className={`pill-tab ${mode === 'three_way' ? 'active' : ''}`}
            onClick={() => setMode('three_way')}
            disabled={filteredEnvironments.length < 3}
          >
            3-Environment Matrix
          </button>
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="toolbar">
          <div className="toolbar-group" style={{ flex: 1 }}>
            <div className="field-group" style={{ minWidth: '175px' }}>
              <label htmlFor="compare-source" className="field-label">
                Source Environment
              </label>
              <select
                id="compare-source"
                className="select"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              >
                {filteredEnvironments.map((env) => (
                  <option key={env.environmentId} value={String(env.environmentId)}>
                    {env.name} ({env.projectName})
                  </option>
                ))}
              </select>
            </div>

            {mode === 'two_way' && (
              <button
                type="button"
                className="btn"
                onClick={handleSwap}
                title="Swap source and target"
                style={{ marginTop: '18px' }}
              >
                <Icon name="swap" size={14} />
              </button>
            )}

            {mode === 'three_way' && (
              <div className="field-group" style={{ minWidth: '175px' }}>
                <label htmlFor="compare-staging" className="field-label">
                  Middle Environment (Staging)
                </label>
                <select
                  id="compare-staging"
                  className="select"
                  value={stagingId}
                  onChange={(e) => setStagingId(e.target.value)}
                >
                  {filteredEnvironments.map((env) => (
                    <option key={env.environmentId} value={String(env.environmentId)}>
                      {env.name} ({env.projectName})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-group" style={{ minWidth: '175px' }}>
              <label htmlFor="compare-target" className="field-label">
                Target Environment
              </label>
              <select
                id="compare-target"
                className="select"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                {filteredEnvironments.map((env) => (
                  <option key={env.environmentId} value={String(env.environmentId)}>
                    {env.name} ({env.projectName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="toolbar-group" style={{ marginTop: '18px' }}>
            <button type="button" className="btn" onClick={runComparison} disabled={loading}>
              <Icon name="refresh" size={14} className={loading ? 'spin' : ''} />
              <span>{loading ? 'Comparing...' : 'Compare Live'}</span>
            </button>

            {mode === 'two_way' && canPromote && selectedForPromote.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  onPromoteSelected({
                    sourceEnvId: sourceId,
                    targetEnvId: targetId,
                    flagNames: selectedForPromote
                  })
                }
              >
                <Icon name="promote" size={14} />
                <span>Promote Selected ({selectedForPromote.length})</span>
              </button>
            )}
          </div>
        </div>

        <div className="toolbar" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px' }}>
          <div className="toolbar-group" style={{ flex: 1 }}>
            <div style={{ position: 'relative', minWidth: '220px', flex: '0 1 280px' }}>
              <span
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)'
                }}
              >
                <Icon name="search" size={14} />
              </span>
              <input
                type="search"
                className="input"
                style={{ paddingLeft: '30px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search feature name..."
                aria-label="Search feature name"
              />
            </div>

            <div className="pill-tabs" role="group" aria-label="Filter by comparison status">
              {[
                ['ALL', 'All'],
                ['DRIFTED', 'Drifted Only'],
                ['MATCH', 'Matching'],
                ['MISMATCH', 'Mismatching'],
                ['MISSING', 'Missing']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`pill-tab ${statusFilter === key ? 'active' : ''}`}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <select
            className="select select-inline"
            value={diffFilter}
            onChange={(e) => setDiffFilter(e.target.value)}
            aria-label="Filter by difference type"
          >
            <option value="ALL">All Difference Types</option>
            <option value="ENABLED_STATE_DIFF">Enabled State Diff</option>
            <option value="VALUE_DIFF">Config Value Diff</option>
            <option value="MULTIVARIATE_DIFF">Multivariate Diff</option>
            <option value="MISSING_IN_ENVIRONMENT">Missing Flag</option>
            <option value="FEATURE_TYPE_DIFF">Type Diff</option>
          </select>
        </div>
      </div>

      {error && <ErrorBanner title="Comparison Failed" error={error} />}

      {filteredEnvironments.length < 2 ? (
        <EmptyState
          icon="compare"
          title="At Least Two Environments Required"
          description="Select a project with two or more Flagsmith environments (such as Development and Production) to compare configurations."
        />
      ) : null}

      {result && filteredEnvironments.length >= 2 && (
        <>
          <div className="toolbar" style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            <div className="toolbar-group">
              <span>
                Total: <strong className="mono">{result.summary.totalFlags}</strong>
              </span>
              <StatusBadge value="MATCH" label={`Matching: ${result.summary.matchingCount}`} />
              <StatusBadge value="MISMATCH" label={`Mismatching: ${result.summary.mismatchCount}`} />
              <StatusBadge value="MISSING" label={`Missing: ${result.summary.missingCount}`} />
            </div>
            <span className="mono">Compared: {formatTimestamp(result.comparedAt)}</span>
          </div>

          {filteredFeatures.length === 0 ? (
            <EmptyState
              icon="search"
              title="No Matching Features Found"
              description={
                result.summary.totalFlags === 0
                  ? 'Both environments currently have zero feature flags.'
                  : 'Try clearing your search text or status filters.'
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {mode === 'two_way' && canPromote && (
                      <th style={{ width: '36px' }}>
                        <input
                          type="checkbox"
                          checked={
                            promotableVisible.length > 0 &&
                            selectedForPromote.length === promotableVisible.length
                          }
                          onChange={toggleSelectAllDrifted}
                          aria-label="Select all drifted flags"
                        />
                      </th>
                    )}
                    <th>Feature</th>
                    <th>Status</th>
                    {result.environments.map((env) => (
                      <th key={env.environmentId}>
                        {env.name}
                        <span
                          style={{
                            display: 'block',
                            fontWeight: 400,
                            textTransform: 'none',
                            fontSize: '11px',
                            color: 'var(--text-muted)'
                          }}
                        >
                          {env.projectName}
                        </span>
                      </th>
                    ))}
                    <th>Differences</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFeatures.map((feature) => {
                    const isExpanded = expandedFeature === feature.featureName;

                    return (
                      <Fragment key={feature.featureName}>
                        <tr>
                          {mode === 'two_way' && canPromote && (
                            <td>
                              {feature.isDrifted ? (
                                <input
                                  type="checkbox"
                                  checked={selectedForPromote.includes(feature.featureName)}
                                  onChange={() => toggleSelectFlag(feature.featureName)}
                                  aria-label={`Select ${feature.featureName}`}
                                />
                              ) : null}
                            </td>
                          )}

                          <td>
                            <div className="mono" style={{ fontWeight: 600 }}>
                              {feature.featureName}
                            </div>
                            <div style={{ marginTop: '3px', display: 'flex', gap: '6px' }}>
                              <StatusBadge value={feature.featureType} />
                            </div>
                          </td>

                          <td>
                            <StatusBadge value={feature.status} withDot />
                          </td>

                          {feature.environments.map((envState) => (
                            <td key={envState.environmentId}>
                              {!envState.present ? (
                                <StatusBadge value="MISSING" label="Not Present" />
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <StatusBadge value={envState.enabled ? 'ON' : 'OFF'} withDot />
                                    <span className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                                      {formatConfigValue(envState.value)}
                                    </span>
                                  </div>
                                  {envState.multivariateValues?.length > 0 && (
                                    <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                      {formatMultivariateList(envState.multivariateValues)}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          ))}

                          <td>
                            {feature.differences.length === 0 ? (
                              <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                                Identical across environments
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {feature.differences.map((diff) => (
                                  <div key={diff.code} style={{ fontSize: '12px' }}>
                                    <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                      {diff.code}:
                                    </span>{' '}
                                    <span style={{ color: 'var(--text-secondary)' }}>{diff.summary}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>

                          <td>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() =>
                                setExpandedFeature(isExpanded ? null : feature.featureName)
                              }
                            >
                              {isExpanded ? 'Hide' : 'Inspect'}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr>
                            <td colSpan={result.environments.length + (mode === 'two_way' && canPromote ? 5 : 4)}>
                              <div className="grid-2" style={{ padding: '6px 0' }}>
                                {feature.environments.map((envState) => (
                                  <div key={envState.environmentId}>
                                    <div
                                      style={{
                                        fontSize: '12px',
                                        fontWeight: 600,
                                        marginBottom: '6px',
                                        color: 'var(--text-secondary)'
                                      }}
                                    >
                                      {envState.environmentName} Raw Normalized State
                                    </div>
                                    <pre className="code-block">
                                      {JSON.stringify(envState, null, 2)}
                                    </pre>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
