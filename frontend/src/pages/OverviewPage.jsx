import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatCard } from '../components/common/StatCard.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { compareEnvironments } from '../services/driftApi.js';
import { getHistory } from '../services/historyApi.js';
import { listPromotions } from '../services/promotionApi.js';
import { formatActionLabel, formatStageLabel, formatTimestamp } from '../utils/formatters.js';

const STAGE_ORDER = { development: 0, staging: 1, production: 2, other: 3 };

export function OverviewPage({ onNavigate, onOpenCompare }) {
  const { filteredEnvironments, loading: workspaceLoading, error: workspaceError, lastSyncedAt, refreshWorkspace } =
    useWorkspace();

  const [comparison, setComparison] = useState(null);
  const [compareError, setCompareError] = useState(null);
  const [pendingCount, setPendingCount] = useState(null);
  const [recentHistory, setRecentHistory] = useState([]);
  const [opsError, setOpsError] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const orderedEnvs = useMemo(() => {
    return [...filteredEnvironments].sort((a, b) => {
      const orderDiff = (STAGE_ORDER[a.stage] ?? 9) - (STAGE_ORDER[b.stage] ?? 9);
      if (orderDiff !== 0) return orderDiff;
      return a.name.localeCompare(b.name);
    });
  }, [filteredEnvironments]);

  const baselinePair = useMemo(() => {
    if (orderedEnvs.length < 2) return null;
    const dev = orderedEnvs.find((e) => e.stage === 'development');
    const prod = orderedEnvs.find((e) => e.stage === 'production');
    if (dev && prod && dev.environmentId !== prod.environmentId) {
      return { source: dev, target: prod };
    }
    return { source: orderedEnvs[0], target: orderedEnvs[orderedEnvs.length - 1] };
  }, [orderedEnvs]);

  const loadDashboardDetails = useCallback(async () => {
    setLoadingDetails(true);
    setCompareError(null);
    setOpsError(null);

    const tasks = [
      listPromotions({ status: 'previewed', limit: 1 }),
      getHistory({ limit: 6 })
    ];

    if (baselinePair) {
      tasks.push(
        compareEnvironments({
          sourceId: baselinePair.source.environmentId,
          targetId: baselinePair.target.environmentId
        })
      );
    }

    const results = await Promise.allSettled(tasks);

    let firstOpsError = null;
    if (results[0].status === 'fulfilled') {
      setPendingCount(results[0].value.meta?.total ?? results[0].value.items.length);
    } else {
      firstOpsError = results[0].reason;
    }

    if (results[1].status === 'fulfilled') {
      setRecentHistory(results[1].value.items || []);
    } else if (!firstOpsError) {
      firstOpsError = results[1].reason;
    }
    setOpsError(firstOpsError);

    if (baselinePair) {
      if (results[2]?.status === 'fulfilled') {
        setComparison(results[2].value);
      } else {
        setComparison(null);
        setCompareError(results[2]?.reason || null);
      }
    } else {
      setComparison(null);
    }

    setLoadingDetails(false);
  }, [baselinePair]);

  useEffect(() => {
    loadDashboardDetails();
  }, [loadDashboardDetails]);

  const totalUniqueFlags = comparison?.summary?.totalFlags ?? (
    orderedEnvs.reduce((max, env) => Math.max(max, env.flagCount ?? 0), 0)
  );
  const mismatchTotal = comparison?.summary?.driftedCount ?? '—';

  const matchPct =
    comparison?.summary?.totalFlags > 0
      ? (comparison.summary.matchingCount / comparison.summary.totalFlags) * 100
      : 0;
  const mismatchPct =
    comparison?.summary?.totalFlags > 0
      ? (comparison.summary.mismatchCount / comparison.summary.totalFlags) * 100
      : 0;
  const missingPct =
    comparison?.summary?.totalFlags > 0
      ? (comparison.summary.missingCount / comparison.summary.totalFlags) * 100
      : 0;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Environment Overview</h1>
          <p className="page-subtitle">
            Live configuration posture across connected self-hosted Flagsmith environments.
          </p>
        </div>
        <div className="toolbar-group">
          <button type="button" className="btn" onClick={() => onNavigate('compare')}>
            <Icon name="compare" size={14} />
            <span>Compare Configurations</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('promote')}>
            <Icon name="promote" size={14} />
            <span>Safe Promotion</span>
          </button>
        </div>
      </div>

      {workspaceError && (
        <ErrorBanner title="Flagsmith Connection Error" error={workspaceError} />
      )}
      {compareError && (
        <ErrorBanner title="Baseline Drift Check Failed" error={compareError} />
      )}
      {opsError && <ErrorBanner title="Operations Data Unavailable" error={opsError} />}

      <div className="grid-4">
        <StatCard
          label="Connected Environments"
          value={orderedEnvs.length}
          hint={`${orderedEnvs.filter((e) => e.syncStatus === 'ok').length} healthy upstream`}
          icon="layers"
        />
        <StatCard
          label="Feature Flags"
          value={totalUniqueFlags}
          hint={
            comparison
              ? `Across ${baselinePair.source.name} & ${baselinePair.target.name}`
              : 'Max flags across discovered envs'
          }
          icon="shield"
        />
        <StatCard
          label="Detected Drift"
          value={mismatchTotal}
          hint={
            comparison
              ? `${comparison.summary.mismatchCount} mismatched · ${comparison.summary.missingCount} missing`
              : 'Select or connect >= 2 environments'
          }
          icon="alert"
          toneColor={
            typeof mismatchTotal === 'number' && mismatchTotal > 0
              ? 'var(--danger)'
              : typeof mismatchTotal === 'number'
              ? 'var(--success)'
              : undefined
          }
        />
        <StatCard
          label="Pending Promotions"
          value={pendingCount ?? '—'}
          hint="Awaiting explicit approval"
          icon="promote"
          toneColor={pendingCount > 0 ? 'var(--warning)' : undefined}
        />
      </div>

      {!workspaceLoading && orderedEnvs.length === 0 ? (
        <EmptyState
          icon="layers"
          title="No Connected Flagsmith Environments"
          description="Verify your self-hosted Flagsmith stack is running on port 8000 and FLAGSMITH_API_KEY is configured in the backend environment."
          action={
            <div className="toolbar-group">
              <button type="button" className="btn btn-primary" onClick={refreshWorkspace}>
                Retry Sync
              </button>
              <button type="button" className="btn" onClick={() => onNavigate('settings')}>
                Open Settings &amp; Setup Guide
              </button>
            </div>
          }
        />
      ) : (
        <div className="grid-3">
          {orderedEnvs.map((env) => {
            const disabledCount =
              typeof env.flagCount === 'number' && typeof env.enabledCount === 'number'
                ? Math.max(0, env.flagCount - env.enabledCount)
                : null;

            return (
              <div key={env.environmentId} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 600, fontSize: '15px' }}>{env.name}</span>
                      <StatusBadge value={env.stage} label={formatStageLabel(env.stage)} />
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
                      {env.projectName} · ID <span className="mono">#{env.environmentId}</span>
                    </div>
                  </div>
                  <StatusBadge
                    value={env.syncStatus === 'ok' ? 'OK' : 'ERROR'}
                    label={env.syncStatus === 'ok' ? 'Synced' : 'Sync Error'}
                    withDot
                  />
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '8px',
                    padding: '10px',
                    background: 'var(--bg-input)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Total Flags</div>
                    <div className="mono" style={{ fontSize: '16px', fontWeight: 600 }}>
                      {env.flagCount ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Enabled</div>
                    <div className="mono" style={{ fontSize: '16px', fontWeight: 600, color: 'var(--success)' }}>
                      {env.enabledCount ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Disabled</div>
                    <div className="mono" style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {disabledCount ?? '—'}
                    </div>
                  </div>
                </div>

                {env.syncError && (
                  <div className="banner banner-error" style={{ padding: '8px 10px', fontSize: '12px' }}>
                    {env.syncError.message}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    color: 'var(--text-muted)',
                    paddingTop: '4px'
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    {env.isProtected && (
                      <>
                        <Icon name="lock" size={12} />
                        <span>Protected</span>
                      </>
                    )}
                    {!env.isProtected && <span>Standard guard</span>}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onNavigate('environments', { selectedEnvId: env.environmentId })}
                  >
                    <span>Inspect</span>
                    <Icon name="chevronRight" size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {comparison && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="section-title">
                Baseline Alignment: {baselinePair.source.name} → {baselinePair.target.name}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Evaluated live at <span className="mono">{formatTimestamp(comparison.comparedAt)}</span>
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                onOpenCompare(baselinePair.source.environmentId, baselinePair.target.environmentId)
              }
            >
              View Full Diff
            </button>
          </div>

          <div className="ratio-bar" aria-label="Configuration drift ratio">
            <div className="ratio-segment-match" style={{ width: `${matchPct}%` }} />
            <div className="ratio-segment-mismatch" style={{ width: `${mismatchPct}%` }} />
            <div className="ratio-segment-missing" style={{ width: `${missingPct}%` }} />
          </div>

          <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', fontSize: '12.5px' }}>
            <span>
              <StatusBadge value="MATCH" label={`Matching: ${comparison.summary.matchingCount}`} withDot />
            </span>
            <span>
              <StatusBadge value="MISMATCH" label={`Mismatched: ${comparison.summary.mismatchCount}`} withDot />
            </span>
            <span>
              <StatusBadge value="MISSING" label={`Missing: ${comparison.summary.missingCount}`} withDot />
            </span>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="section-title">Recent Operations</h2>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Latest audit events recorded in MongoDB · Last workspace sync:{' '}
              <span className="mono">{formatTimestamp(lastSyncedAt)}</span>
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => onNavigate('history')}>
            View All Activity
          </button>
        </div>

        {loadingDetails && recentHistory.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Loading recent activity...</p>
        ) : recentHistory.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            No operations recorded yet. Compare environments or preview a promotion to begin.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Environment</th>
                  <th>Feature</th>
                  <th>Actor</th>
                  <th>Status</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {recentHistory.map((item) => (
                  <tr key={item._id}>
                    <td style={{ fontWeight: 500 }}>{formatActionLabel(item.actionType)}</td>
                    <td>{item.affectedEnvironment?.name || '—'}</td>
                    <td className="mono">{item.changedFeature || '—'}</td>
                    <td>{item.actorEmail || item.actor?.email || '—'}</td>
                    <td>
                      <StatusBadge value={item.status} />
                    </td>
                    <td className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {formatTimestamp(item.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
