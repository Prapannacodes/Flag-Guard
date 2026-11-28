import { apiRequest } from './apiClient.js';

export async function listPromotions({ status, page = 1, limit = 20 } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) params.set('status', status);
  const res = await apiRequest(`/api/promotions?${params.toString()}`);
  return { items: res.data || [], meta: res.meta };
}

export async function previewPromotion({ sourceEnvId, targetEnvId, flagNames }) {
  const body = {
    sourceEnvId: String(sourceEnvId),
    targetEnvId: String(targetEnvId)
  };
  if (Array.isArray(flagNames) && flagNames.length > 0) {
    body.flagNames = flagNames;
  }
  const res = await apiRequest('/api/promotions/preview', {
    method: 'POST',
    body
  });
  return res.data;
}

export async function applyPromotion({
  promotionId,
  approved,
  planHash,
  targetStateHash,
  flagNames,
  confirmTargetName,
  notes
}) {
  const body = {
    promotionId,
    approved,
    planHash,
    targetStateHash,
    notes: notes || ''
  };
  if (Array.isArray(flagNames) && flagNames.length > 0) {
    body.flagNames = flagNames;
  }
  if (confirmTargetName) {
    body.confirmTargetName = confirmTargetName;
  }

  const res = await apiRequest('/api/promotions/apply', {
    method: 'POST',
    body
  });
  return res.data;
}
