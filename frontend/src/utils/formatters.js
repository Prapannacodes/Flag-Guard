export function formatTimestamp(isoOrDate) {
  if (!isoOrDate) return '—';
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

export function formatShortHash(hash) {
  if (!hash || typeof hash !== 'string') return '—';
  return hash.slice(0, 12);
}

export function formatConfigValue(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return value === '' ? '""' : value;
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

export function formatMultivariateList(multivariateValues = []) {
  if (!Array.isArray(multivariateValues) || multivariateValues.length === 0) return 'None';
  return multivariateValues
    .map((mv) => `${formatConfigValue(mv.optionValue)}: ${mv.percentageAllocation}%`)
    .join(' · ');
}

export function formatActionLabel(actionType) {
  const labels = {
    promotion_preview: 'Promotion Preview',
    promotion_approve: 'Promotion Approved',
    promotion_reject: 'Promotion Rejected',
    promotion_apply: 'Promotion Applied',
    rollback_preview: 'Rollback Preview',
    rollback: 'Rollback Executed',
    environment_sync: 'Environment Sync',
    settings_update: 'Settings Updated',
    user_create: 'User Created',
    user_update: 'User Updated',
    auth_login: 'Operator Sign In',
    auth_logout: 'Operator Sign Out'
  };
  return labels[actionType] || actionType;
}

export function formatStageLabel(stage) {
  if (!stage) return 'Other';
  return stage.charAt(0).toUpperCase() + stage.slice(1);
}
