import { apiRequest } from './apiClient.js';

export async function listEnvironmentSettings() {
  const res = await apiRequest('/api/settings/environments');
  return res.data?.settings || [];
}

export async function updateEnvironmentSetting(environmentId, updates) {
  const res = await apiRequest(`/api/settings/environments/${encodeURIComponent(environmentId)}`, {
    method: 'PATCH',
    body: updates
  });
  return res.data?.setting;
}

export async function listUsers() {
  const res = await apiRequest('/api/users');
  return res.data?.users || [];
}

export async function createUser(payload) {
  const res = await apiRequest('/api/users', {
    method: 'POST',
    body: payload
  });
  return res.data?.user;
}

export async function updateUser(userId, updates) {
  const res = await apiRequest(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: updates
  });
  return res.data?.user;
}
