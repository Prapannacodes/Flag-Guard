import { apiRequest } from './apiClient.js';

export async function getHistory({ page = 1, limit = 20, actionType, status, environmentId } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (actionType) params.set('actionType', actionType);
  if (status) params.set('status', status);
  if (environmentId) params.set('environmentId', String(environmentId));

  const res = await apiRequest(`/api/history?${params.toString()}`);
  return { items: res.data || [], meta: res.meta };
}
