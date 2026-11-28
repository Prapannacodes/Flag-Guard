import { apiRequest } from './apiClient.js';

export async function getHealth() {
  const res = await apiRequest('/api/health');
  return res.data;
}

export async function getEnvironments() {
  const res = await apiRequest('/api/environments');
  return res.data;
}

export async function getEnvironmentFlags(environmentId) {
  const res = await apiRequest(`/api/flags/${encodeURIComponent(environmentId)}`);
  return res.data;
}
