import { Fragment, useCallback, useEffect, useState } from 'react';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ErrorBanner } from '../components/common/ErrorBanner.jsx';
import { Icon } from '../components/common/Icon.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { getHistory } from '../services/historyApi.js';
import { formatActionLabel, formatTimestamp } from '../utils/formatters.js';

export function HistoryPage() {
  const { environments } = useWorkspace();

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [actionType, setActionType] = useState('');
  const [status, setStatus] = useState('');
  const [environmentId, setEnvironmentId] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadHistory = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getHistory({
          page,
          limit: 20,
          actionType: actionType || undefined,
          status: status || undefined,
          environmentId: environmentId || undefined
        });
        setItems(res.items || []);
        setPagination(res.meta || { page: 1, totalPages: 1, total: res.items?.length || 0 });
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [actionType, status, environmentId]
  );

  useEffect(() => {
    loadHistory(1);
  }, [loadHistory]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Activity History</h1>
          <p className="page-subtitle">
            Chronological audit timeline of previews, approvals, promotions, rollbacks, and RBAC actions.
          </p>
        </div>

        <button type="button" className="btn" onClick={() => loadHistory(pagination.page)} disabled={loading}>
          <Icon name="refresh" size={14} className={loading ? 'spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="toolbar-group">
            <select
              className="select select-inline"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              aria-label="Filter by action type"
            >
              <option value="">All Actions</option>
              <option value="promotion_preview">Promotion Preview</option>
              <option value="promotion_approve">Promotion Approved</option>
              <option value="promotion_reject">Promotion Rejected</option>
              <option value="promotion_apply">Promotion Applied</option>
              <option value="rollback_preview">Rollback Preview</option>
              <option value="rollback">Rollback Executed</option>
              <option value="settings_update">Settings Updated</option>
              <option value="user_create">User Created</option>
              <option value="user_update">User Updated</option>
            </select>

            <select
              className="select select-inline"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              <option value="succeeded">Succeeded</option>
              <option value="partially_failed">Partially Failed</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
            </select>

            <select
              className="select select-inline"
              value={environmentId}
              onChange={(e) => setEnvironmentId(e.target.value)}
              aria-label="Filter by environment"
            >
              <option value="">All Environments</option>
              {environments.map((env) => (
                <option key={env.environmentId} value={String(env.environmentId)}>
                  {env.name}
                </option>
              ))}
            </select>
          </div>

          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Total events: <strong className="mono">{pagination.total}</strong>
          </span>
        </div>
      </div>

      {error && <ErrorBanner title="Failed to Load Activity History" error={error} />}

      {items.length === 0 && !loading ? (
        <EmptyState
          icon="history"
          title="No Activity Records Match Filters"
          description="Try clearing filters or perform a promotion preview or rollback."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Environment</th>
                <th>Feature</th>
                <th>Actor</th>
                <th>Result</th>
                <th>Timestamp</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isExpanded = expandedId === item._id;
                const hasDetails = Boolean(
                  item.previousValue || item.newValue || item.details || item.promotionRef || item.snapshotRef
                );

                return (
                  <Fragment key={item._id}>
                    <tr>
                      <td style={{ fontWeight: 500 }}>{formatActionLabel(item.actionType)}</td>
                      <td>{item.affectedEnvironment?.name || '—'}</td>
                      <td className="mono">{item.changedFeature || '—'}</td>
                      <td>
                        <div>{item.actorEmail || item.actor?.email || '—'}</div>
                        {item.actorRole && (
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {item.actorRole.toUpperCase()}
                          </div>
                        )}
                      </td>
                      <td>
                        <StatusBadge value={item.status} withDot />
                      </td>
                      <td className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {formatTimestamp(item.timestamp)}
                      </td>
                      <td>
                        {hasDetails ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setExpandedId(isExpanded ? null : item._id)}
                          >
                            {isExpanded ? 'Hide' : 'Inspect'}
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr>
                        <td colSpan={7}>
                          <pre className="code-block">
                            {JSON.stringify(
                              {
                                promotionRef: item.promotionRef,
                                snapshotRef: item.snapshotRef,
                                previousValue: item.previousValue,
                                newValue: item.newValue,
                                details: item.details
                              },
                              null,
                              2
                            )}
                          </pre>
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

      {pagination.totalPages > 1 && (
        <div className="toolbar">
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="toolbar-group">
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page <= 1}
              onClick={() => loadHistory(pagination.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => loadHistory(pagination.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
