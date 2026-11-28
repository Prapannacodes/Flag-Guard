import { apiRequest } from './apiClient.js';

export async function listSnapshots({ page = 1, limit = 20, environmentId } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (environmentId) params.set('environmentId', String(environmentId));
  const res = await apiRequest(`/api/snapshots?${params.toString()}`);
  return { items: res.data || [], meta: res.meta };
}

export async function getSnapshot(snapshotId) {
  const res = await apiRequest(`/api/snapshots/${encodeURIComponent(snapshotId)}`);
  return res.data;
}

export async function previewRollback(snapshotId) {
  const res = await apiRequest(`/api/rollback/${encodeURIComponent(snapshotId)}`, {
    method: 'POST',
    body: { confirm: false }
  });
  return res.data;
}

export async function executeRollback(
  snapshotId,
  { expectedTargetStateHash, confirmTargetName, acknowledgeConflicts = false, notes = '' }
) {
  const body = {
    confirm: true,
    expectedTargetStateHash,
    acknowledgeConflicts,
    notes
  };
  if (confirmTargetName) {
    body.confirmTargetName = confirmTargetName;
  }
  const res = await apiRequest(`/api/rollback/${encodeURIComponent(snapshotId)}`, {
    method: 'POST',
    body
  });
  return res.data;
}
