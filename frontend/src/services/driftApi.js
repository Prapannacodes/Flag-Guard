import { apiRequest } from './apiClient.js';

export async function compareEnvironments({ sourceId, stagingId, targetId }) {
  const params = new URLSearchParams();
  if (stagingId) {
    params.set('environments', `${sourceId},${stagingId},${targetId}`);
  } else {
    params.set('source', String(sourceId));
    params.set('target', String(targetId));
  }

  const res = await apiRequest(`/api/compare?${params.toString()}`);
  return res.data;
}
