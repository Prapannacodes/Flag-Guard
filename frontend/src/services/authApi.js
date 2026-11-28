import { apiRequest, setInMemoryCsrfToken } from './apiClient.js';

export async function login(email, password) {
  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
  setInMemoryCsrfToken(res.data?.csrfToken);
  return res.data;
}

export async function logout() {
  const res = await apiRequest('/api/auth/logout', { method: 'POST' });
  setInMemoryCsrfToken(null);
  return res.data;
}

export async function getCurrentUser() {
  const res = await apiRequest('/api/auth/me');
  setInMemoryCsrfToken(res.data?.csrfToken);
  return res.data;
}
