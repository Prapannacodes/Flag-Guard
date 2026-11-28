import Joi from 'joi';

const objectIdPattern = /^[0-9a-fA-F]{24}$/;
const environmentIdPattern = /^[a-zA-Z0-9._-]+$/;

export const loginSchema = Joi.object({
  email: Joi.string().trim().email({ tlds: { allow: false } }).required(),
  password: Joi.string().min(1).max(200).required()
});

export const createUserSchema = Joi.object({
  email: Joi.string().trim().email({ tlds: { allow: false } }).required(),
  displayName: Joi.string().trim().min(2).max(80).required(),
  password: Joi.string().min(8).max(200).required(),
  role: Joi.string().valid('admin', 'promoter', 'viewer').required()
});

export const updateUserSchema = Joi.object({
  role: Joi.string().valid('admin', 'promoter', 'viewer'),
  isActive: Joi.boolean(),
  displayName: Joi.string().trim().min(2).max(80)
}).min(1);

export const userIdParamSchema = Joi.object({
  id: Joi.string().pattern(objectIdPattern).required().messages({
    'string.pattern.base': 'User ID must be a valid 24-character hex identifier.'
  })
});

export const environmentIdParamSchema = Joi.object({
  environmentId: Joi.string().trim().pattern(environmentIdPattern).max(128).required()
});

export const updateEnvironmentSettingSchema = Joi.object({
  stage: Joi.string().valid('development', 'staging', 'production', 'other'),
  isProtected: Joi.boolean()
}).min(1);

export const compareQuerySchema = Joi.object({
  source: Joi.string().trim().pattern(environmentIdPattern).max(128),
  staging: Joi.string().trim().pattern(environmentIdPattern).max(128),
  target: Joi.string().trim().pattern(environmentIdPattern).max(128),
  sourceEnvId: Joi.string().trim().pattern(environmentIdPattern).max(128),
  targetEnvId: Joi.string().trim().pattern(environmentIdPattern).max(128),
  environments: Joi.string()
    .trim()
    .pattern(/^[a-zA-Z0-9._-]+(,[a-zA-Z0-9._-]+){1,2}$/)
    .messages({
      'string.pattern.base': 'environments must be 2 or 3 comma-separated environment IDs.'
    })
}).custom((value, helpers) => {
  if (value.environments) {
    const ids = value.environments.split(',').map((id) => id.trim());
    if (new Set(ids).size !== ids.length) {
      return helpers.message('environments must contain unique environment IDs.');
    }
    return value;
  }

  const src = value.source || value.sourceEnvId;
  const tgt = value.target || value.targetEnvId;
  const mid = value.staging;

  if (!src || !tgt) {
    return helpers.message('Provide either source & target query params or environments=id1,id2[,id3].');
  }

  const list = mid ? [src, mid, tgt] : [src, tgt];
  if (new Set(list).size !== list.length) {
    return helpers.message('Compared environment IDs must be distinct.');
  }

  return value;
});

export const promotionPreviewSchema = Joi.object({
  sourceEnvId: Joi.string().trim().pattern(environmentIdPattern).max(128),
  targetEnvId: Joi.string().trim().pattern(environmentIdPattern).max(128),
  source: Joi.string().trim().pattern(environmentIdPattern).max(128),
  target: Joi.string().trim().pattern(environmentIdPattern).max(128),
  flagNames: Joi.array().items(Joi.string().trim().min(1).max(200)).unique().optional()
}).custom((value, helpers) => {
  const src = value.sourceEnvId || value.source;
  const tgt = value.targetEnvId || value.target;
  if (!src || !tgt) {
    return helpers.message('Both sourceEnvId and targetEnvId are required.');
  }
  if (src === tgt) {
    return helpers.message('Source and target environments must be different.');
  }
  return {
    ...value,
    sourceEnvId: src,
    targetEnvId: tgt
  };
});

export const promotionApplySchema = Joi.object({
  promotionId: Joi.string().pattern(objectIdPattern).required().messages({
    'string.pattern.base': 'promotionId must be a valid 24-character hex identifier.'
  }),
  approved: Joi.boolean().required(),
  planHash: Joi.string().trim().min(16).max(128).required(),
  targetStateHash: Joi.string().trim().min(16).max(128).required(),
  flagNames: Joi.array().items(Joi.string().trim().min(1).max(200)).min(1).unique().optional(),
  confirmTargetName: Joi.string().trim().min(1).max(120).optional(),
  notes: Joi.string().trim().max(500).allow('').optional()
});

export const snapshotIdParamSchema = Joi.object({
  snapshotId: Joi.string().pattern(objectIdPattern).required().messages({
    'string.pattern.base': 'Snapshot ID must be a valid 24-character hex identifier.'
  })
});

export const rollbackBodySchema = Joi.object({
  confirm: Joi.boolean().default(false),
  expectedTargetStateHash: Joi.string().trim().min(16).max(128).optional(),
  confirmTargetName: Joi.string().trim().min(1).max(120).optional(),
  acknowledgeConflicts: Joi.boolean().default(false),
  notes: Joi.string().trim().max(500).allow('').optional()
});

export const historyQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  actionType: Joi.string()
    .valid(
      'promotion_preview',
      'promotion_approve',
      'promotion_reject',
      'promotion_apply',
      'rollback_preview',
      'rollback',
      'environment_sync',
      'settings_update',
      'user_create',
      'user_update',
      'auth_login',
      'auth_logout'
    )
    .optional(),
  status: Joi.string().valid('succeeded', 'partially_failed', 'failed', 'pending').optional(),
  environmentId: Joi.string().trim().pattern(environmentIdPattern).optional()
});

export const snapshotsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  environmentId: Joi.string().trim().pattern(environmentIdPattern).max(128).optional()
});

export const promotionsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string()
    .valid('previewed', 'applying', 'succeeded', 'partially_failed', 'failed', 'cancelled')
    .optional()
});

export function redactSecrets(input, secrets = []) {
  if (input === null || input === undefined) return '';
  let text = typeof input === 'string' ? input : String(input);

  for (const secret of secrets) {
    if (secret && typeof secret === 'string' && secret.length >= 4) {
      text = text.split(secret).join('[REDACTED]');
    }
  }
  return text;
}
